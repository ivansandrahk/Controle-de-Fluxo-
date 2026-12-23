(() => {
  const API_BASE = 'http://localhost:8080';
  const SENT_KEY = 'sf_created_tickets_v1';

  let lastDetectedKey = '';
  let autoCreate = false;
  let toastTimer = null;

  // Carrega preferência de criação automática ao abrir conversa
  chrome.storage.local.get(['sf_auto_create'], (res) => {
    autoCreate = Boolean(res.sf_auto_create);
    updateAutoToggleUI();
  });

  chrome.storage.onChanged.addListener((changes) => {
    if (changes.sf_auto_create) {
      autoCreate = Boolean(changes.sf_auto_create.newValue);
      updateAutoToggleUI();
    }
  });

  function sanitizePart(str) {
    return (str || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[<>:"/\\|?*]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\.+$/, '');
  }

  function cleanPhone(str) {
    const digits = (str || '').replace(/\D+/g, '');
    return digits || sanitizePart(str);
  }

  function extractTextByLabel(container, labelText) {
    const target = labelText.toLowerCase();
    const candidates = container.querySelectorAll('div.mb-2, div.flex, div');
    for (const row of candidates) {
      const labelEl = row.querySelector(':scope > span.text-muted, :scope > .text-muted');
      if (!labelEl) continue;
      const lbl = (labelEl.textContent || '').trim().toLowerCase();
      if (lbl === target) {
        // Pega o texto do irmão / valor sem repetir o rótulo
        const valueCandidates = row.querySelectorAll('span.el-tooltip, span.blur-text, div:not(:has(*))');
        for (const v of valueCandidates) {
          if (v === labelEl) continue;
          const txt = (v.textContent || '').trim();
          if (txt && txt.toLowerCase() !== target) return txt;
        }
        const clone = row.cloneNode(true);
        const cloneLabel = clone.querySelector('span.text-muted, .text-muted');
        if (cloneLabel) cloneLabel.remove();
        const fallback = (clone.textContent || '').trim();
        if (fallback) return fallback;
      }
    }
    return '';
  }

  function extractClientFromDOM() {
    // 1. Nome da conversa selecionada na lista esquerda
    const selectedNameEl = document.querySelector(
      '.room-item.room-selected .name-container .title-container .room-name, .room-selected .room-name, .room-selected .title-container span'
    );
    let roomName = selectedNameEl ? (selectedNameEl.textContent || '').trim() : '';

    // 2. Painel direito de detalhes do contato
    const detailContainer =
      document.querySelector('div.mb-2.font-small > div.font-small') ||
      document.querySelector('div.mb-2.font-small') ||
      document.body;

    // NS do Usuário (número do atendimento, ex: f280255u1033534659)
    let ticketId = extractTextByLabel(detailContainer, 'NS do Usuário');
    if (!ticketId) {
      const urlMatch = location.href.match(/\bf\d+u\d+\b/i);
      if (urlMatch) ticketId = urlMatch[0];
    }
    if (!ticketId) {
      const bodyMatch = (document.body.innerText || '').match(/\bf\d+u\d+\b/i);
      if (bodyMatch) ticketId = bodyMatch[0];
    }

    // WhatsApp (ex: 558491687110) ou fallback para Telefone
    let whatsapp = '';
    const waIcon = document.querySelector('i.svg-waapi-flow');
    if (waIcon) {
      const row = waIcon.closest('div.mb-2') || waIcon.parentElement;
      if (row) {
        const waVal = row.querySelector('span.el-tooltip, span.blur-text, span');
        if (waVal) whatsapp = (waVal.textContent || '').trim();
      }
    }
    if (!whatsapp) {
      const phoneIcon = document.querySelector('i.el-icon-phone');
      if (phoneIcon) {
        const row = phoneIcon.closest('div.mb-2, div.reveal') || phoneIcon.parentElement;
        if (row) {
          const phoneVal = row.querySelector('span.blur-text, span.el-tooltip, span');
          if (phoneVal) whatsapp = (phoneVal.textContent || '').trim();
        }
      }
    }
    if (!whatsapp) {
      const phoneMatch = (detailContainer.innerText || '').match(/\+?55\d{10,11}/);
      if (phoneMatch) whatsapp = phoneMatch[0];
    }

    // Nome: prioriza roomName; fallback para campos do painel direito
    let name = roomName;
    if (!name) {
      const firstName = extractTextByLabel(detailContainer, 'Nome');
      const lastName = extractTextByLabel(detailContainer, 'Sobrenome');
      name = [firstName, lastName].filter(Boolean).join(' ').trim();
    }
    if (!name) {
      name = extractTextByLabel(detailContainer, 'Usuário');
    }
    if (!name) {
      const altHeader = document.querySelector('.chat-header .room-name, .user-info .name, .contact-name');
      if (altHeader) name = (altHeader.textContent || '').trim();
    }

    const cleanName = sanitizePart(name);
    const cleanTicket = sanitizePart(ticketId);
    const cleanWa = cleanPhone(whatsapp);

    if (!cleanName && !cleanTicket) return null;

    const parts = [cleanName, cleanTicket, cleanWa].filter(Boolean);
    return {
      name: cleanName,
      ticketId: cleanTicket,
      whatsapp: cleanWa,
      folderName: parts.join(' - ')
    };
  }

  function showToast(msg, type = 'info') {
    let el = document.getElementById('sf-folder-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sf-folder-toast';
      Object.assign(el.style, {
        position: 'fixed',
        bottom: '76px',
        right: '18px',
        zIndex: '2147483647',
        padding: '10px 14px',
        borderRadius: '10px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        fontSize: '13px',
        fontWeight: '600',
        color: '#fff',
        boxShadow: '0 6px 20px rgba(0,0,0,0.2)',
        maxWidth: '340px',
        wordBreak: 'break-word',
        transition: 'opacity 0.2s ease'
      });
      document.body.appendChild(el);
    }
    el.style.background =
      type === 'ok' ? '#16a34a' : type === 'err' ? '#dc2626' : '#1f2937';
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (el) el.style.opacity = '0';
    }, 3400);
  }

  async function sendCreateFolder(data, silentIfExists = false) {
    if (!data || !data.folderName) {
      showToast('Abra uma conversa com cliente primeiro.', 'err');
      return { ok: false, error: 'Nenhum cliente detectado' };
    }

    try {
      const res = await fetch(`${API_BASE}/api/create-folder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        showToast(json.error || 'Erro ao criar pasta.', 'err');
        return { ok: false, error: json.error || 'Erro no servidor' };
      }

      if (json.created) {
        showToast(`Pasta criada: ${json.folderName}`, 'ok');
      } else if (!silentIfExists) {
        showToast(`Pasta já existe: ${json.folderName}`, 'info');
      }

      // Marca como já enviado localmente para não repetir no modo automático
      if (data.ticketId) {
        const sent = getSentSet();
        sent.add(data.ticketId);
        sessionStorage.setItem(SENT_KEY, JSON.stringify([...sent]));
      }
      return json;
    } catch {
      showToast('Servidor local offline. Abra o iniciar.bat no PC!', 'err');
      return { ok: false, error: 'Servidor offline (iniciar.bat não está rodando)' };
    }
  }

  function getSentSet() {
    try {
      return new Set(JSON.parse(sessionStorage.getItem(SENT_KEY) || '[]'));
    } catch {
      return new Set();
    }
  }

  function updateAutoToggleUI() {
    const chk = document.getElementById('sf-auto-chk');
    if (chk) chk.checked = autoCreate;
  }

  function extractMessagesFromDOM() {
    // Tenta localizar o container central das mensagens do chat
    const containers = [
      '.messages-container',
      '.chat-messages',
      '.message-list',
      '.vac-messages-container',
      '.room-messages'
    ];
    let root = null;
    for (const sel of containers) {
      const el = document.querySelector(sel);
      if (el && (el.innerText || '').trim().length > 0) {
        root = el;
        break;
      }
    }

    const messages = [];
    const seen = new Set();

    if (root) {
      const msgEls = root.querySelectorAll(
        '.message-box, .message-card, .vac-message-card, .msg-item, .message-content, p, div.text-break'
      );
      for (const el of msgEls) {
        if (el.closest('#sf-folder-widget')) continue;
        const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length < 2) continue;
        if (seen.has(txt)) continue;
        seen.add(txt);
        messages.push(txt);
      }
      if (messages.length === 0) {
        const lines = (root.innerText || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 2);
        for (const l of lines.slice(-60)) {
          if (!seen.has(l)) {
            seen.add(l);
            messages.push(l);
          }
        }
      }
    } else {
      // Fallback: pega o maior bloco rolável no centro da tela (evitando lista esquerda e painel direito)
      const candidates = Array.from(document.querySelectorAll('div')).filter((d) => {
        if (d.closest('#sf-folder-widget') || d.closest('.room-list')) return false;
        const r = d.getBoundingClientRect();
        return r.width > 280 && r.height > 200 && r.left > 180 && r.right < window.innerWidth - 180;
      });
      candidates.sort((a, b) => (b.innerText || '').length - (a.innerText || '').length);
      const best = candidates[0];
      if (best) {
        const lines = (best.innerText || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 2);
        for (const l of lines.slice(-60)) {
          if (!seen.has(l)) {
            seen.add(l);
            messages.push(l);
          }
        }
      }
    }

    // Captura URLs de imagens de referência (exclui avatares e ícones pequenos)
    const imageUrls = [];
    const imgScope = root || document;
    imgScope.querySelectorAll('img').forEach((img) => {
      if (img.closest('.avatar-container') || img.closest('.room-list') || img.closest('#sf-folder-widget')) return;
      const src = img.currentSrc || img.src || '';
      if (!src || src.startsWith('data:image/svg')) return;
      const rect = img.getBoundingClientRect();
      if (rect.width >= 60 || rect.height >= 60) {
        if (!imageUrls.includes(src)) imageUrls.push(src);
      }
    });

    return { messages: messages.slice(-60), imageUrls: imageUrls.slice(0, 20) };
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    }
  }

  async function sendAnalyzeOrder() {
    const client = extractClientFromDOM();
    if (!client || !client.folderName) {
      showToast('Abra uma conversa com cliente primeiro.', 'err');
      return { ok: false, error: 'Nenhum cliente detectado' };
    }

    showToast('Coletando mensagens e gerando briefing...', 'info');
    const { messages, imageUrls } = extractMessagesFromDOM();

    try {
      const res = await fetch(`${API_BASE}/api/analyze-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...client,
          messages,
          imageUrls,
          pageUrl: location.href
        })
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        showToast(json.error || 'Erro ao analisar pedido.', 'err');
        return { ok: false, error: json.error || 'Erro no servidor' };
      }

      if (json.conversationCreated) {
        showToast(`Nova conversa criada no Antigravity + briefing salvo!`, 'ok');
      } else {
        if (json.promptText) await copyToClipboard(json.promptText);
        showToast(`briefing.md salvo + prompt copiado! Cole no Antigravity.`, 'ok');
      }
      return json;
    } catch {
      showToast('Servidor local offline. Abra o iniciar.bat no PC!', 'err');
      return { ok: false, error: 'Servidor offline (iniciar.bat não está rodando)' };
    }
  }

  function ensureWidget() {
    if (document.getElementById('sf-folder-widget')) return;

    const wrap = document.createElement('div');
    wrap.id = 'sf-folder-widget';
    Object.assign(wrap.style, {
      position: 'fixed',
      bottom: '18px',
      right: '18px',
      zIndex: '2147483646',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      background: '#ffffff',
      border: '1px solid #d1d5db',
      borderRadius: '12px',
      padding: '6px 8px',
      boxShadow: '0 6px 20px rgba(0,0,0,0.14)',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    });

    const btn = document.createElement('button');
    btn.id = 'sf-create-btn';
    btn.textContent = '📁 Criar pasta';
    Object.assign(btn.style, {
      border: 'none',
      borderRadius: '8px',
      background: '#2563eb',
      color: '#fff',
      padding: '8px 12px',
      fontSize: '13px',
      fontWeight: '700',
      cursor: 'pointer',
      whiteSpace: 'nowrap'
    });
    btn.addEventListener('click', () => {
      const client = extractClientFromDOM();
      sendCreateFolder(client, false);
    });

    const btnAnalyze = document.createElement('button');
    btnAnalyze.id = 'sf-analyze-btn';
    btnAnalyze.textContent = '✨ Analisar pedido';
    Object.assign(btnAnalyze.style, {
      border: 'none',
      borderRadius: '8px',
      background: '#7c3aed',
      color: '#fff',
      padding: '8px 12px',
      fontSize: '13px',
      fontWeight: '700',
      cursor: 'pointer',
      whiteSpace: 'nowrap'
    });
    btnAnalyze.addEventListener('click', () => {
      sendAnalyzeOrder();
    });

    const autoLabel = document.createElement('label');
    Object.assign(autoLabel.style, {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px',
      fontSize: '12px',
      fontWeight: '600',
      color: '#374151',
      cursor: 'pointer',
      paddingRight: '4px',
      whiteSpace: 'nowrap'
    });
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.id = 'sf-auto-chk';
    chk.checked = autoCreate;
    chk.addEventListener('change', () => {
      autoCreate = chk.checked;
      chrome.storage.local.set({ sf_auto_create: autoCreate });
      showToast(autoCreate ? 'Criação automática LIGADA' : 'Criação automática desligada');
    });
    autoLabel.appendChild(chk);
    autoLabel.appendChild(document.createTextNode('Auto'));

    wrap.appendChild(btn);
    wrap.appendChild(btnAnalyze);
    wrap.appendChild(autoLabel);
    document.body.appendChild(wrap);
  }

  function tick() {
    ensureWidget();
    const client = extractClientFromDOM();
    const btn = document.getElementById('sf-create-btn');
    if (btn) {
      if (client && client.folderName) {
        btn.title = client.folderName;
        btn.style.opacity = '1';
      } else {
        btn.title = 'Abra uma conversa para capturar os dados';
        btn.style.opacity = '0.7';
      }
    }

    if (autoCreate && client && client.ticketId) {
      const key = client.ticketId + '|' + client.folderName;
      const sent = getSentSet();
      if (key !== lastDetectedKey && !sent.has(client.ticketId)) {
        lastDetectedKey = key;
        sendCreateFolder(client, true);
      }
    }
  }

  // Responde mensagens do popup da extensão
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'SF_GET_CLIENT') {
      sendResponse({ client: extractClientFromDOM() });
      return true;
    }
    if (msg?.type === 'SF_CREATE_FOLDER') {
      sendCreateFolder(extractClientFromDOM(), false).then(sendResponse);
      return true;
    }
    if (msg?.type === 'SF_ANALYZE_ORDER') {
      sendAnalyzeOrder().then(sendResponse);
      return true;
    }
  });

  setInterval(tick, 1800);
  setTimeout(tick, 800);
})();
