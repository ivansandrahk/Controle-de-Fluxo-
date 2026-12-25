
    const STORAGE_KEY = 'atendimentos_clientes_v1';
    const SETTINGS_KEY = 'atendimentos_settings_v1';
    const SUPA_CONFIG_KEY = 'atendimentos_supabase_v1';
    const SUPA_TABLE = 'atendimentos';
    const TRELLO_CONFIG_KEY = 'atendimentos_trello_v1';
    const TRELLO_TARGET_LISTS = ['SETOR INICIAL - FICHA / BASE - TESTE'];
    const TRELLO_TARGET_LABEL = 'BASE';
    const TRELLO_KNOWN_LISTS_BY_BOARD = {
      '8mai2J5O': [
        { id: '667df0a4e1a0d71e0d26f05a', name: 'SETOR INICIAL - FICHA / BASE - TESTE' }
      ]
    };
    const DEFAULT_SUPABASE_URL = 'https://rlijyeaqzsiqaurfqcnj.supabase.co';
    const DEFAULT_SUPABASE_KEY = 'sb_publishable_sMxGQN7_8-ANPbHoQEsAiQ_fs3P6p7G';

    // Pastas atuais em C:\Users\ivans\Desktop\TRABALHOS DO DIA (usadas no 1º acesso offline)
    const INITIAL_FOLDERS = [
      'Alexandre - f280255u1033534659 - 558491687110',
      'Robson Costa - f280255u1083163339 - 558496034006',
      'Ariadny Moreira - f280255u1095337055 - 558488069400',
      'Erivan Justino - f280255u1039750527 - 558498066106',
      'Turma do mar',
      'Kyko Sena - f280255u788530369 - 558499016564'
    ];

    const DEFAULT_SETTINGS = {
      template: '{servico} - {pasta}',
      labels: {
        art: 'Arte nova',
        alt: 'Alteração',
        base: 'Base'
      }
    };

    let currentView = 'atendimentos';
    let trelloConfig = loadTrelloConfig();
    let trelloMode = Boolean(trelloConfig.key && trelloConfig.token && trelloConfig.boardId);
    let trelloLists = [];
    let trelloCards = [];
    let trelloLoading = false;
    let trelloError = '';

    function extractBoardId(raw) {
      const text = (raw || '').trim();
      const match = text.match(/trello\.com\/b\/([a-zA-Z0-9]+)/i);
      return match ? match[1] : text;
    }

    function loadTrelloConfig() {
      try {
        const raw = localStorage.getItem(TRELLO_CONFIG_KEY);
        if (!raw) return { key: '', token: '', boardRaw: '', boardId: '', autoCreate: false };
        const p = JSON.parse(raw);
        return {
          key: (p.key || '').trim(),
          token: (p.token || '').trim(),
          boardRaw: (p.boardRaw || '').trim(),
          boardId: extractBoardId(p.boardRaw || p.boardId || ''),
          autoCreate: Boolean(p.autoCreate)
        };
      } catch {
        return { key: '', token: '', boardRaw: '', boardId: '', autoCreate: false };
      }
    }

    function saveTrelloConfig(cfg) {
      const boardRaw = (cfg.boardRaw || '').trim();
      trelloConfig = {
        key: (cfg.key || '').trim(),
        token: (cfg.token || '').trim(),
        boardRaw,
        boardId: extractBoardId(boardRaw),
        autoCreate: Boolean(cfg.autoCreate)
      };
      trelloMode = Boolean(trelloConfig.key && trelloConfig.token && trelloConfig.boardId);
      localStorage.setItem(TRELLO_CONFIG_KEY, JSON.stringify(trelloConfig));
    }

    function normalizeListName(str) {
      return (str || '')
        .toUpperCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function switchView(view) {
      currentView = view;
      document.getElementById('viewAtendimentos').classList.toggle('active', view === 'atendimentos');
      document.getElementById('viewTrello').classList.toggle('active', view === 'trello');
      document.getElementById('viewAtendimentos').setAttribute('aria-selected', String(view === 'atendimentos'));
      document.getElementById('viewTrello').setAttribute('aria-selected', String(view === 'trello'));
      document.getElementById('atendimentosControls').style.display = view === 'atendimentos' ? '' : 'none';
      document.getElementById('list').style.display = view === 'atendimentos' ? '' : 'none';
      document.getElementById('trelloView').style.display = view === 'trello' ? '' : 'none';
      if (view === 'trello') {
        renderTrello();
        if (trelloMode && trelloLists.length === 0 && !trelloLoading) {
          fetchTrelloBoard(false);
        }
      }
    }

    function trelloAuthParams() {
      return `key=${encodeURIComponent(trelloConfig.key)}&token=${encodeURIComponent(trelloConfig.token)}`;
    }

    async function fetchTrelloBoard(showFeedback = false) {
      if (!trelloMode) return false;
      trelloLoading = true;
      trelloError = '';
      renderTrello();
      try {
        const knownLists = TRELLO_KNOWN_LISTS_BY_BOARD[trelloConfig.boardId];
        if (knownLists && knownLists.length > 0) {
          // Vai direto na lista pelo ID — evita erro 403 "Too many checklists" em quadros grandes
          trelloLists = knownLists.slice();
        } else {
          const listsRes = await fetch(
            `https://api.trello.com/1/boards/${encodeURIComponent(trelloConfig.boardId)}/lists?filter=open&fields=id,name&${trelloAuthParams()}`
          );
          if (!listsRes.ok) {
            const errText = (await listsRes.text().catch(() => '')).trim().slice(0, 120);
            if (listsRes.status === 401) {
              trelloError = `Erro 401 (não autorizado): ${errText || 'verifique se colou a API Key (não o Segredo/Secret) e o Token válido.'}`;
            } else if (listsRes.status === 404) {
              trelloError = `Erro 404 (quadro não encontrado): verifique o link ou ID do quadro ("${trelloConfig.boardId}").`;
            } else {
              trelloError = `Erro ${listsRes.status} no Trello: ${errText || 'verifique API Key, Token e ID/link do quadro.'}`;
            }
            if (showFeedback) showToast(trelloError);
            return false;
          }
          const allLists = await listsRes.json();
          const targetNorms = TRELLO_TARGET_LISTS.map(normalizeListName);
          const matched = allLists.filter(l => targetNorms.includes(normalizeListName(l.name)));
          trelloLists = matched.length > 0 ? matched : allLists.slice(0, 3);
        }

        // Busca cards APENAS das listas alvo (com campos leves, sem checklists)
        const cardFields = 'id,name,idList,labels,shortUrl,dateLastActivity,due,idMembers';
        const cardsResponses = await Promise.all(
          trelloLists.map(l =>
            fetch(`https://api.trello.com/1/lists/${encodeURIComponent(l.id)}/cards?fields=${cardFields}&${trelloAuthParams()}`)
          )
        );
        const failedCardRes = cardsResponses.find(r => !r.ok);
        if (failedCardRes) {
          const errText = (await failedCardRes.text().catch(() => '')).trim().slice(0, 120);
          trelloError = `Erro ${failedCardRes.status} ao carregar cards: ${errText || 'tente novamente.'}`;
          if (showFeedback) showToast(trelloError);
          return false;
        }
        const cardsArrays = await Promise.all(cardsResponses.map(r => r.json()));
        trelloCards = cardsArrays.flat();

        if (showFeedback) showToast(`Trello conectado! (${trelloCards.length} cards carregados)`);
        return true;
      } catch {
        trelloError = 'Erro de conexão com o Trello.';
        if (showFeedback) showToast(trelloError);
        return false;
      } finally {
        trelloLoading = false;
        renderTrello();
      }
    }

    async function moveTrelloCard(cardId, targetListId, targetName) {
      if (!trelloMode) return;
      try {
        const res = await fetch(
          `https://api.trello.com/1/cards/${encodeURIComponent(cardId)}?idList=${encodeURIComponent(targetListId)}&${trelloAuthParams()}`,
          { method: 'PUT' }
        );
        if (!res.ok) {
          showToast('Erro ao mover card no Trello.');
          return;
        }
        const card = trelloCards.find(c => c.id === cardId);
        if (card) card.idList = targetListId;
        showToast(`Card movido para ${targetName}!`);
        renderTrello();
      } catch {
        showToast('Sem conexão com o Trello.');
      }
    }

    async function createTrelloCard(name, desc = '', targetListName = 'SETOR INICIAL') {
      if (!trelloMode) {
        showToast('Configure o Trello em ⚙️ primeiro.');
        return null;
      }
      try {
        if (trelloLists.length === 0) {
          await fetchTrelloBoard(false);
        }
        const norm = normalizeListName(targetListName);
        const targetList =
          trelloLists.find(l => normalizeListName(l.name) === norm) ||
          trelloLists[0];
        if (!targetList) {
          showToast('Nenhuma lista encontrada no quadro Trello.');
          return null;
        }
        const params = new URLSearchParams({
          idList: targetList.id,
          name: name.trim(),
          desc: desc.trim(),
          key: trelloConfig.key,
          token: trelloConfig.token
        });
        const res = await fetch(`https://api.trello.com/1/cards?${params.toString()}`, {
          method: 'POST'
        });
        if (!res.ok) {
          showToast('Erro ao criar card no Trello.');
          return null;
        }
        const card = await res.json();
        trelloCards.unshift(card);
        showToast(`Card enviado para ${targetList.name}!`);
        if (currentView === 'trello') renderTrello();
        return card;
      } catch {
        showToast('Sem conexão com o Trello.');
        return null;
      }
    }

    function importTrelloCardToAtendimento(cardId) {
      const card = trelloCards.find(c => c.id === cardId);
      if (!card) return;
      const name = (card.name || '').trim();
      if (!name) return;
      if (addFolderName(name)) {
        persistState();
        showToast('Atendimento criado a partir do Trello!');
        render();
        renderTrello();
      } else {
        showToast('Esse atendimento já existe na lista.');
      }
    }

    function sendItemToTrello(id) {
      const item = items.find(i => i.id === id);
      if (!item) return;
      if (!trelloMode) {
        openSettingsModal();
        showToast('Configure API Key, Token e Quadro do Trello em ⚙️.');
        return;
      }
      const svcText = item.service ? (settings.labels[item.service] || '') : '';
      const desc = [
        svcText ? `Serviço: ${svcText}` : '',
        item.closed ? 'Status: Pedido fechado' : '',
        item.done ? 'Atendimento: Concluído' : 'Atendimento: Pendente'
      ].filter(Boolean).join('\n');
      createTrelloCard(item.name, desc, 'SETOR INICIAL');
    }

    async function promptNewTrelloCard(listId, listName) {
      const title = prompt(`Novo card em "${listName}":`);
      if (!title || !title.trim()) return;
      try {
        const params = new URLSearchParams({
          idList: listId,
          name: title.trim(),
          key: trelloConfig.key,
          token: trelloConfig.token
        });
        const res = await fetch(`https://api.trello.com/1/cards?${params.toString()}`, {
          method: 'POST'
        });
        if (!res.ok) {
          showToast('Erro ao criar card.');
          return;
        }
        const card = await res.json();
        trelloCards.unshift(card);
        showToast(`Card criado em ${listName}!`);
        renderTrello();
      } catch {
        showToast('Sem conexão com o Trello.');
      }
    }

    function renderTrello() {
      const el = document.getElementById('trelloView');
      if (!el) return;

      if (!trelloMode) {
        el.innerHTML = `
          <div class="empty">
            <strong>Conecte seu quadro do Trello</strong>
            <p>Configure sua API Key, Token e o link do quadro para gerenciar as listas <b>SETOR INICIAL</b>, <b>FICHA / BASE</b> e <b>TESTE</b> direto aqui.</p>
            <button class="btn btn-primary" style="margin-top:14px;" onclick="openSettingsModal()">⚙️ Conectar Trello</button>
          </div>
        `;
        return;
      }

      const toolbar = `
        <div class="trello-toolbar">
          <div style="font-size:0.86rem;font-weight:700;color:#374151;">
            Quadro Trello • ${trelloCards.length} card${trelloCards.length === 1 ? '' : 's'}
          </div>
          <div style="display:flex;gap:6px;">
            <button class="btn btn-primary" onclick="fetchTrelloBoard(true)">↻ Atualizar</button>
            <button class="btn btn-ghost" onclick="openSettingsModal()">⚙️</button>
          </div>
        </div>
      `;

      if (trelloLoading && trelloLists.length === 0) {
        el.innerHTML = toolbar + `<div class="empty"><strong>Carregando listas e cards...</strong></div>`;
        return;
      }

      if (trelloError) {
        el.innerHTML = toolbar + `<div class="empty"><strong>${escapeHtml(trelloError)}</strong></div>`;
        return;
      }

      const targetListIds = new Set(trelloLists.map(l => l.id));
      const baseLabelNorm = normalizeListName(TRELLO_TARGET_LABEL);
      const colsHtml = trelloLists.map(listObj => {
        const cards = trelloCards
          .filter(c => c.idList === listObj.id)
          .sort((a, b) => new Date(b.dateLastActivity || 0) - new Date(a.dateLastActivity || 0));
        return `
          <div class="trello-col" style="grid-column: 1 / -1;">
            <div class="trello-col-header">
              <span class="trello-col-title">${escapeHtml(listObj.name)}</span>
              <span class="trello-count">${cards.length}</span>
            </div>
            ${cards.length === 0 ? `<div class="hint" style="text-align:center;padding:12px 4px;">Sem cards</div>` : cards.map(card => {
              const hasBaseLabel = (card.labels || []).some(lb => normalizeListName(lb.name) === baseLabelNorm);
              const alreadyAdded = items.some(i => i.name.toLowerCase() === (card.name || '').trim().toLowerCase());
              return `
                <div class="trello-card" style="${hasBaseLabel ? 'border-color:#0ea5e9;background:#f0f9ff;' : ''}">
                  <div class="trello-card-title">${escapeHtml(card.name)}</div>
                  <div class="trello-labels">
                    ${hasBaseLabel ? `<span class="trello-label" style="background:#0ea5e9;color:#fff;">BASE</span>` : ''}
                    ${(card.labels || []).filter(lb => normalizeListName(lb.name) !== baseLabelNorm).map(lb => `<span class="trello-label">${escapeHtml(lb.name || lb.color || '')}</span>`).join('')}
                  </div>
                  ${card.dateLastActivity ? `<div class="hint" style="margin-bottom:4px;">↻ Movimentado: ${new Date(card.dateLastActivity).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>` : ''}
                  <div class="trello-card-actions">
                    ${alreadyAdded
                      ? `<span class="trello-label" style="background:#dcfce7;color:#15803d;">✓ Já em Atendimentos</span>`
                      : `<button class="trello-move-btn" onclick="importTrelloCardToAtendimento('${card.id}')">+ Criar atendimento</button>`
                    }
                    ${card.shortUrl ? `<a class="trello-link" href="${escapeHtml(card.shortUrl)}" target="_blank" rel="noopener">↗ Abrir no Trello</a>` : ''}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }).join('');

      el.innerHTML = toolbar + `<div class="trello-grid">${colsHtml}</div>`;
    }

    function openSettingsModal() {
      document.getElementById('templateInput').value = settings.template;
      document.getElementById('labelArt').value = settings.labels.art;
      document.getElementById('labelAlt').value = settings.labels.alt;
      document.getElementById('labelBase').value = settings.labels.base;
      document.getElementById('supaUrl').value = supabaseConfig.url;
      document.getElementById('supaKey').value = supabaseConfig.key;
      document.getElementById('trelloKey').value = trelloConfig.key;
      document.getElementById('trelloToken').value = trelloConfig.token;
      document.getElementById('trelloBoard').value = trelloConfig.boardRaw || trelloConfig.boardId;
      document.getElementById('trelloAutoCreate').checked = Boolean(trelloConfig.autoCreate);
      openModal('modalSettings');
    }

    let serverMode = false;
    let supabaseConfig = loadSupaConfig();
    let supabaseMode = Boolean(supabaseConfig.url && supabaseConfig.key);
    let items = loadItemsLocal();
    let settings = loadSettingsLocal();
    let currentFilter = 'pending';
    let currentReportPeriod = 'daily';

    function loadSupaConfig() {
      try {
        const raw = localStorage.getItem(SUPA_CONFIG_KEY);
        if (!raw) {
          return {
            url: DEFAULT_SUPABASE_URL,
            key: DEFAULT_SUPABASE_KEY
          };
        }
        const parsed = JSON.parse(raw);
        if (parsed.disabled) return { url: '', key: '' };
        return {
          url: (parsed.url || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, ''),
          key: (parsed.key || DEFAULT_SUPABASE_KEY).trim()
        };
      } catch {
        return {
          url: DEFAULT_SUPABASE_URL,
          key: DEFAULT_SUPABASE_KEY
        };
      }
    }

    function saveSupaConfig(cfg) {
      const url = (cfg.url || '').trim().replace(/\/+$/, '');
      const key = (cfg.key || '').trim();
      supabaseConfig = { url, key };
      supabaseMode = Boolean(url && key);
      localStorage.setItem(
        SUPA_CONFIG_KEY,
        JSON.stringify({ url, key, disabled: !supabaseMode })
      );
      updateSyncBadge();
    }

    function updateSyncBadge() {
      const badge = document.getElementById('syncBadge');
      const btnSync = document.getElementById('btnSync');
      if (supabaseMode) {
        badge.textContent = '☁️ Online (Supabase)';
        badge.className = 'sync-pill cloud';
        btnSync.style.display = 'inline-flex';
        btnSync.textContent = '↻ Sincronizar';
      } else if (serverMode) {
        badge.textContent = 'Sincronizado com PC';
        badge.className = 'sync-pill';
        btnSync.style.display = 'inline-flex';
        btnSync.textContent = '↻ Atualizar pastas';
      } else {
        badge.textContent = 'Modo local';
        badge.className = 'sync-pill offline';
        btnSync.style.display = 'none';
      }
    }

    function supaHeaders(extra = {}) {
      const headers = {
        'apikey': supabaseConfig.key,
        'Content-Type': 'application/json',
        ...extra
      };
      if (supabaseConfig.key.startsWith('eyJ')) {
        headers['Authorization'] = `Bearer ${supabaseConfig.key}`;
      }
      return headers;
    }

    function itemToRow(item) {
      return {
        id: item.id,
        name: item.name,
        service: item.service || null,
        done: Boolean(item.done),
        done_at: item.doneAt || null,
        closed: Boolean(item.closed),
        closed_at: item.closedAt || null,
        extended: Boolean(item.extended),
        extended_at: item.extendedAt || null,
        created_at: item.createdAt || Date.now(),
        updated_at: item.updatedAt || Date.now()
      };
    }

    function rowToItem(row) {
      return {
        id: row.id,
        name: row.name,
        service: row.service || null,
        done: Boolean(row.done),
        doneAt: row.done_at || null,
        closed: Boolean(row.closed),
        closedAt: row.closed_at || null,
        extended: Boolean(row.extended),
        extendedAt: row.extended_at || null,
        createdAt: row.created_at || Date.now(),
        updatedAt: row.updated_at || Date.now()
      };
    }

    async function supaUpsertItem(item) {
      if (!supabaseMode || !item) return;
      item.updatedAt = Date.now();
      try {
        await fetch(`${supabaseConfig.url}/rest/v1/${SUPA_TABLE}`, {
          method: 'POST',
          headers: supaHeaders({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
          body: JSON.stringify([itemToRow(item)])
        });
      } catch {}
    }

    async function supaDeleteItem(id) {
      if (!supabaseMode || !id) return;
      try {
        await fetch(`${supabaseConfig.url}/rest/v1/${SUPA_TABLE}?id=eq.${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: supaHeaders({ 'Prefer': 'return=minimal' })
        });
      } catch {}
    }

    async function supaPushAll() {
      if (!supabaseMode || items.length === 0) return;
      try {
        await fetch(`${supabaseConfig.url}/rest/v1/${SUPA_TABLE}`, {
          method: 'POST',
          headers: supaHeaders({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
          body: JSON.stringify(items.map(itemToRow))
        });
      } catch {}
    }

    async function syncFromSupabase(showFeedback = false) {
      if (!supabaseMode) return false;
      try {
        const res = await fetch(`${supabaseConfig.url}/rest/v1/${SUPA_TABLE}?select=*&order=created_at.desc`, {
          headers: supaHeaders(),
          cache: 'no-store'
        });
        if (!res.ok) {
          if (showFeedback) showToast('Erro no Supabase. Verifique URL/Chave e o SQL.');
          return false;
        }
        const rows = await res.json();
        const remoteItems = Array.isArray(rows) ? rows.map(rowToItem) : [];

        // Se o banco ainda estiver vazio e houver itens locais, envia os locais
        if (remoteItems.length === 0 && items.length > 0) {
          await supaPushAll();
          updateSyncBadge();
          if (showFeedback) showToast('Conectado! Dados locais enviados para a nuvem.');
          render();
          return true;
        }

        // Mescla: remoto vence quando mais recente (updated_at)
        const mergedMap = new Map();
        for (const it of items) mergedMap.set(it.id, it);
        for (const rem of remoteItems) {
          const loc = mergedMap.get(rem.id);
          if (!loc || (rem.updatedAt || 0) >= (loc.updatedAt || 0)) {
            mergedMap.set(rem.id, rem);
          }
        }
        items = Array.from(mergedMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
        updateSyncBadge();
        if (showFeedback) showToast('Sincronizado com Supabase!');
        render();
        return true;
      } catch {
        if (showFeedback) showToast('Sem conexão com o Supabase.');
        return false;
      }
    }

    function loadItemsLocal() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      } catch {}
      return INITIAL_FOLDERS.map((name, idx) => ({
        id: 'init_' + idx,
        name,
        service: null,
        done: false,
        createdAt: Date.now() - idx * 1000
      }));
    }

    function loadSettingsLocal() {
      try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (!raw) return structuredClone(DEFAULT_SETTINGS);
        const parsed = JSON.parse(raw);
        const labels = { ...DEFAULT_SETTINGS.labels, ...(parsed.labels || {}) };
        if (labels.base === 'Base já feita') labels.base = 'Base';
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          labels
        };
      } catch {
        return structuredClone(DEFAULT_SETTINGS);
      }
    }

    async function persistState() {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      if (serverMode) {
        try {
          await fetch('/api/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items, settings })
          });
        } catch {
          showToast('Falha ao salvar no servidor.');
        }
      }
    }

    async function syncFromServer(showFeedback = false) {
      if (location.protocol === 'file:') return false;
      try {
        const res = await fetch('/api/state', { cache: 'no-store' });
        if (!res.ok) return false;
        const data = await res.json();
        if (!data.ok) return false;

        serverMode = true;
        items = Array.isArray(data.items) ? data.items : [];
        if (data.settings) {
          settings = {
            ...DEFAULT_SETTINGS,
            ...data.settings,
            labels: { ...DEFAULT_SETTINGS.labels, ...(data.settings.labels || {}) }
          };
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        updateSyncBadge();

        if (showFeedback) {
          showToast(data.added > 0 ? `${data.added} nova(s) pasta(s) encontrada(s)!` : 'Tudo atualizado!');
        }
        render();
        return true;
      } catch {
        return false;
      }
    }

    function showToast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => el.classList.remove('show'), 2200);
    }

    function openModal(id) {
      document.getElementById(id).classList.add('open');
    }

    function closeModal(id) {
      document.getElementById(id).classList.remove('open');
    }

    function formatMessage(item) {
      if (!item.service) return '';
      const svcLabel = settings.labels[item.service] || '';
      return settings.template
        .replaceAll('{servico}', svcLabel)
        .replaceAll('{pasta}', item.name);
    }

    function splitDisplayName(folderName) {
      const parts = folderName.split(' - ');
      if (parts.length >= 2) {
        return {
          title: parts[0].trim(),
          subtitle: folderName
        };
      }
      return {
        title: folderName,
        subtitle: ''
      };
    }

    function addFolderName(name) {
      const clean = name.trim();
      if (!clean) return false;
      const exists = items.some(i => i.name.toLowerCase() === clean.toLowerCase());
      if (exists) return false;
      const newItem = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: clean,
        service: null,
        done: false,
        closed: false,
        extended: false,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      items.unshift(newItem);
      supaUpsertItem(newItem);
      if (trelloMode && trelloConfig.autoCreate) {
        createTrelloCard(newItem.name, 'Criado automaticamente pelo Gerenciador de Atendimentos.', 'SETOR INICIAL');
      }
      return true;
    }

    function selectService(id, serviceKey) {
      const item = items.find(i => i.id === id);
      if (!item) return;
      item.service = serviceKey;
      if (serviceKey === 'base') {
        item.closed = true;
        item.closedAt = item.closedAt || Date.now();
      }
      item.updatedAt = Date.now();
      persistState();
      supaUpsertItem(item);
      const text = formatMessage(item);
      copyText(text, false);
      showToast(serviceKey === 'base' ? 'Texto "Base" copiado e pedido marcado como Fechado!' : 'Texto gerado e copiado!');
      render();
      if (document.getElementById('modalReports').classList.contains('open')) {
        renderReports();
      }
    }

    function toggleDone(id) {
      const item = items.find(i => i.id === id);
      if (!item) return;
      item.done = !item.done;
      item.doneAt = item.done ? Date.now() : null;
      item.updatedAt = Date.now();
      persistState();
      supaUpsertItem(item);
      showToast(item.done ? 'Marcado como concluído!' : 'Voltou para pendentes');
      render();
    }

    const HOUR_MS = 3600 * 1000;
    const BASE_DEADLINE_HOURS = 48;
    const MAX_EXTEND_HOURS = 24;

    function getDeadlineMs(item) {
      const start = item.createdAt || Date.now();
      const totalHours = BASE_DEADLINE_HOURS + (item.extended ? MAX_EXTEND_HOURS : 0);
      return start + totalHours * HOUR_MS;
    }

    function formatDurationCompact(ms) {
      const totalMinutes = Math.max(0, Math.round(Math.abs(ms) / 60000));
      const hours = Math.floor(totalMinutes / 60);
      const mins = totalMinutes % 60;
      if (hours >= 24) {
        const d = Math.floor(hours / 24);
        const h = hours % 24;
        return h > 0 ? `${d}d ${h}h` : `${d}d`;
      }
      if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
      return `${mins}m`;
    }

    function getDeadlineBadgeInfo(item) {
      if (item.done) {
        return { text: '⏱ Encerrado', cls: 'done' };
      }
      const remaining = getDeadlineMs(item) - Date.now();
      if (remaining < 0) {
        return { text: `⏱ Atrasado ${formatDurationCompact(remaining)}`, cls: 'late' };
      }
      if (remaining <= 12 * HOUR_MS) {
        return { text: `⏱ ${formatDurationCompact(remaining)} restantes`, cls: 'warn' };
      }
      return { text: `⏱ ${formatDurationCompact(remaining)} restantes`, cls: '' };
    }

    function extendDeadline(id) {
      const item = items.find(i => i.id === id);
      if (!item || item.done) return;
      if (item.extended) {
        showToast('Extensão máxima (+24h) já foi utilizada.');
        return;
      }
      item.extended = true;
      item.extendedAt = Date.now();
      item.updatedAt = Date.now();
      persistState();
      supaUpsertItem(item);
      showToast('Prazo estendido em +24h (máximo atingido).');
      render();
    }

    function toggleClosed(id) {
      const item = items.find(i => i.id === id);
      if (!item) return;
      item.closed = !item.closed;
      item.closedAt = item.closed ? Date.now() : null;
      item.updatedAt = Date.now();
      persistState();
      supaUpsertItem(item);
      showToast(item.closed ? 'Pedido marcado como fechado!' : 'Tag de fechado removida');
      render();
      if (document.getElementById('modalReports').classList.contains('open')) {
        renderReports();
      }
    }

    function getItemRefDate(item) {
      const ts = item.closedAt || item.doneAt || item.createdAt || Date.now();
      return new Date(ts);
    }

    function isInPeriod(item, period) {
      const d = getItemRefDate(item);
      const now = new Date();
      if (period === 'daily') {
        return (
          d.getFullYear() === now.getFullYear() &&
          d.getMonth() === now.getMonth() &&
          d.getDate() === now.getDate()
        );
      }
      if (period === 'weekly') {
        const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        start.setHours(0, 0, 0, 0);
        return d >= start;
      }
      // monthly
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
    }

    function formatShortDate(item) {
      const d = getItemRefDate(item);
      return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    }

    function renderReports() {
      const filtered = items.filter(i => isInPeriod(i, currentReportPeriod));
      const total = filtered.length;
      const done = filtered.filter(i => i.done).length;
      const closed = filtered.filter(i => i.closed).length;
      const rate = total > 0 ? Math.round((closed / total) * 100) : 0;

      const art = filtered.filter(i => i.service === 'art').length;
      const alt = filtered.filter(i => i.service === 'alt').length;
      const base = filtered.filter(i => i.service === 'base').length;

      document.getElementById('kpiTotal').textContent = total;
      document.getElementById('kpiDone').textContent = done;
      document.getElementById('kpiClosed').textContent = closed;
      document.getElementById('kpiRate').textContent = rate + '%';
      document.getElementById('kpiArt').textContent = art;
      document.getElementById('kpiAlt').textContent = alt;
      document.getElementById('kpiBase').textContent = base;

      const listEl = document.getElementById('reportList');
      if (total === 0) {
        listEl.innerHTML = `<div class="empty" style="padding:20px;"><strong>Nenhum atendimento neste período</strong></div>`;
        return;
      }

      listEl.innerHTML = filtered.map(item => {
        const disp = splitDisplayName(item.name);
        const svcText = item.service ? (settings.labels[item.service] || '') : 'Sem tipo';
        return `
          <div class="report-row">
            <div class="report-row-info">
              <div class="report-row-name">${escapeHtml(disp.title)}</div>
              <div class="report-row-meta">${formatShortDate(item)} • ${escapeHtml(svcText)}${item.done ? ' • Concluído' : ''}</div>
            </div>
            <button class="tag-closed ${item.closed ? 'active' : ''}" onclick="toggleClosed('${item.id}')">
              ${item.closed ? '● Fechado' : '○ Fechado'}
            </button>
          </div>
        `;
      }).join('');
    }

    let deleteHoldTimer = null;
    let deleteHoldButton = null;
    let deleteHoldTriggered = false;

    function startDeleteHold(event, id) {
      if (event.button !== undefined && event.button !== 0) return;
      cancelDeleteHold();
      deleteHoldTriggered = false;
      deleteHoldButton = event.currentTarget;
      deleteHoldButton.classList.add('holding');
      deleteHoldButton.setAttribute('aria-label', 'Continue segurando para excluir');
      deleteHoldTimer = setTimeout(() => {
        const item = items.find(i => i.id === id);
        if (!item) return;
        deleteHoldTriggered = true;
        deleteHoldButton?.classList.remove('holding');
        deleteHoldButton = null;
        deleteHoldTimer = null;
        deleteItemConfirmed(id);
      }, 720);
    }

    function cancelDeleteHold(event) {
      if (event && deleteHoldButton && event.currentTarget !== deleteHoldButton) return;
      if (deleteHoldTimer) clearTimeout(deleteHoldTimer);
      deleteHoldTimer = null;
      if (deleteHoldButton) {
        deleteHoldButton.classList.remove('holding');
        deleteHoldButton.setAttribute('aria-label', 'Segure para excluir');
      }
      deleteHoldButton = null;
    }

    function handleDeleteClick(event) {
      event.preventDefault();
      if (deleteHoldTriggered) {
        deleteHoldTriggered = false;
        return;
      }
      showToast('Segure o botão 🗑 por um instante para excluir.');
    }

    function deleteItemConfirmed(id) {
      const item = items.find(i => i.id === id);
      if (!item) return;
      items = items.filter(i => i.id !== id);
      persistState();
      supaDeleteItem(id);
      render();
      showToast('Atendimento excluído.');
    }

    async function copyText(text, toast = true) {
      try {
        await navigator.clipboard.writeText(text);
        if (toast) showToast('Copiado!');
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        if (toast) showToast('Copiado!');
      }
    }

    async function shareText(text) {
      if (navigator.share) {
        try {
          await navigator.share({ text });
          return;
        } catch {}
      }
      const url = 'https://wa.me/?text=' + encodeURIComponent(text);
      window.open(url, '_blank');
    }

    function copyItem(id) {
      const item = items.find(i => i.id === id);
      if (!item) return;
      copyText(formatMessage(item));
    }

    function shareItem(id) {
      const item = items.find(i => i.id === id);
      if (!item) return;
      shareText(formatMessage(item));
    }

    function render() {
      const list = document.getElementById('list');
      const query = document.getElementById('searchInput').value.trim().toLowerCase();

      const pendingCount = items.filter(i => !i.done).length;
      const doneCount = items.filter(i => i.done).length;
      document.getElementById('stats').textContent = `${pendingCount} pendente${pendingCount === 1 ? '' : 's'} • ${doneCount} concluído${doneCount === 1 ? '' : 's'}`;

      const filtered = items.filter(i => {
        if (currentFilter === 'pending' && i.done) return false;
        if (currentFilter === 'done' && !i.done) return false;
        if (query && !i.name.toLowerCase().includes(query)) return false;
        return true;
      });

      if (filtered.length === 0) {
        list.innerHTML = `
          <div class="empty">
            <strong>Nenhum cliente aqui</strong>
            <p>${items.length === 0 ? 'Clique em <b>+ Adicionar</b>, <b>Importar pasta</b> ou <b>Colar lista</b> para começar.' : 'Tente mudar o filtro ou a busca.'}</p>
          </div>
        `;
        return;
      }

      list.innerHTML = filtered.map(item => {
        const msg = formatMessage(item);
        const disp = splitDisplayName(item.name);
        const dl = getDeadlineBadgeInfo(item);
        return `
          <article class="card ${item.done ? 'done' : ''}">
            <div class="card-header">
              <div>
                <div class="client-title">${escapeHtml(disp.title)}</div>
                ${disp.subtitle ? `<div class="folder-sub">${escapeHtml(disp.subtitle)}</div>` : ''}
              </div>
              <div class="card-badges">
                <button class="tag-closed ${item.closed ? 'active' : ''}" onclick="toggleClosed('${item.id}')" title="Marcar pedido como fechado">
                  ${item.closed ? '● Fechado' : '○ Fechado'}
                </button>
                ${item.done ? '<span class="badge-done">✓ Concluído</span>' : ''}
              </div>
            </div>

            <div class="deadline-row">
              <span class="deadline-pill ${dl.cls}">${dl.text}</span>
              ${!item.done ? (
                item.extended
                  ? `<span class="btn-extend used" title="Limite máximo de +24h já utilizado">+24h usado</span>`
                  : `<button class="btn-extend" onclick="extendDeadline('${item.id}')" title="Estender prazo em +24 horas (máximo)">+24h</button>`
              ) : ''}
            </div>

            <div class="service-grid">
              <button class="svc-btn svc-art ${item.service === 'art' ? 'selected' : ''}" onclick="selectService('${item.id}', 'art')">
                Arte nova
              </button>
              <button class="svc-btn svc-alt ${item.service === 'alt' ? 'selected' : ''}" onclick="selectService('${item.id}', 'alt')">
                Alteração
              </button>
              <button class="svc-btn svc-base ${item.service === 'base' ? 'selected' : ''}" onclick="selectService('${item.id}', 'base')">
                Base
              </button>
            </div>

            ${msg ? `
              <div class="output-box">
                <div class="output-text">${escapeHtml(msg)}</div>
                <div class="output-actions">
                  <button class="btn" onclick="copyItem('${item.id}')">📋 Copiar</button>
                  <button class="btn btn-primary" onclick="shareItem('${item.id}')">📤 Enviar</button>
                </div>
              </div>
            ` : ''}

            <div class="card-footer">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn ${item.done ? '' : 'btn-success'}" onclick="toggleDone('${item.id}')">
                  ${item.done ? '↩ Reabrir' : '✓ Concluir'}
                </button>
                <button class="btn" onclick="sendItemToTrello('${item.id}')" title="Enviar card para SETOR INICIAL no Trello">
                  → Trello
                </button>
              </div>
              <button class="btn btn-danger-outline delete-hold-btn"
                onpointerdown="startDeleteHold(event, '${item.id}')"
                onpointerup="cancelDeleteHold(event)"
                onpointerleave="cancelDeleteHold(event)"
                onpointercancel="cancelDeleteHold(event)"
                oncontextmenu="return false"
                onclick="handleDeleteClick(event)"
                title="Toque e segure para excluir"
                aria-label="Segure para excluir ${escapeHtml(item.name)}">🗑</button>
            </div>
          </article>
        `;
      }).join('');
    }

    function escapeHtml(str) {
      return str
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
    }

    // Event listeners
    document.getElementById('btnSync').addEventListener('click', () => {
      if (supabaseMode) {
        syncFromSupabase(true);
      } else {
        syncFromServer(true);
      }
    });

    document.getElementById('btnAdd').addEventListener('click', () => {
      document.getElementById('newFolderName').value = '';
      openModal('modalAdd');
      setTimeout(() => document.getElementById('newFolderName').focus(), 50);
    });

    document.getElementById('confirmAdd').addEventListener('click', () => {
      const val = document.getElementById('newFolderName').value;
      if (addFolderName(val)) {
        persistState();
        closeModal('modalAdd');
        showToast('Cliente adicionado!');
        render();
      } else {
        showToast('Digite um nome novo válido.');
      }
    });

    document.getElementById('newFolderName').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('confirmAdd').click();
    });

    document.getElementById('btnPaste').addEventListener('click', () => {
      document.getElementById('pasteArea').value = '';
      openModal('modalPaste');
      setTimeout(() => document.getElementById('pasteArea').focus(), 50);
    });

    document.getElementById('confirmPaste').addEventListener('click', () => {
      const lines = document.getElementById('pasteArea').value.split(/\r?\n/);
      let added = 0;
      for (const line of lines) {
        if (addFolderName(line)) added++;
      }
      if (added > 0) persistState();
      closeModal('modalPaste');
      showToast(`${added} pasta(s) adicionada(s)!`);
      render();
    });

    document.getElementById('folderInput').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      const folderNames = new Set();
      for (const file of files) {
        const parts = (file.webkitRelativePath || '').split('/');
        if (parts.length >= 2 && parts[1]) {
          folderNames.add(parts[1]);
        }
      }
      let added = 0;
      const sorted = Array.from(folderNames).sort((a, b) => a.localeCompare(b));
      for (const name of sorted.reverse()) {
        if (addFolderName(name)) added++;
      }
      if (added > 0) {
        persistState();
        showToast(`${added} pasta(s) importada(s)!`);
      } else {
        showToast('Nenhuma subpasta nova encontrada.');
      }
      e.target.value = '';
      render();
    });

    document.getElementById('searchInput').addEventListener('input', render);

    document.querySelectorAll('header .tabs .tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('header .tabs .tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        currentFilter = tab.dataset.filter;
        render();
      });
    });

    document.getElementById('btnReports').addEventListener('click', () => {
      renderReports();
      openModal('modalReports');
    });

    document.querySelectorAll('#reportTabs .tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('#reportTabs .tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        currentReportPeriod = tab.dataset.period;
        renderReports();
      });
    });

    document.getElementById('btnSettings').addEventListener('click', openSettingsModal);

    document.getElementById('btnTestTrello').addEventListener('click', async () => {
      const key = document.getElementById('trelloKey').value;
      const token = document.getElementById('trelloToken').value;
      const boardRaw = document.getElementById('trelloBoard').value;
      const autoCreate = document.getElementById('trelloAutoCreate').checked;
      if (!key.trim() || !token.trim() || !boardRaw.trim()) {
        showToast('Preencha API Key, Token e Link/ID do quadro.');
        return;
      }
      saveTrelloConfig({ key, token, boardRaw, autoCreate });
      const ok = await fetchTrelloBoard(true);
      if (ok) {
        closeModal('modalSettings');
        switchView('trello');
      }
    });

    document.getElementById('btnClearTrello').addEventListener('click', () => {
      saveTrelloConfig({ key: '', token: '', boardRaw: '', autoCreate: false });
      trelloLists = [];
      trelloCards = [];
      document.getElementById('trelloKey').value = '';
      document.getElementById('trelloToken').value = '';
      document.getElementById('trelloBoard').value = '';
      document.getElementById('trelloAutoCreate').checked = false;
      renderTrello();
      showToast('Trello desconectado.');
    });

    document.getElementById('btnTestSupa').addEventListener('click', async () => {
      const url = document.getElementById('supaUrl').value;
      const key = document.getElementById('supaKey').value;
      if (!url.trim() || !key.trim()) {
        showToast('Preencha a URL e a chave do Supabase.');
        return;
      }
      saveSupaConfig({ url, key });
      await syncFromSupabase(true);
    });

    document.getElementById('btnClearSupa').addEventListener('click', () => {
      saveSupaConfig({ url: '', key: '' });
      document.getElementById('supaUrl').value = '';
      document.getElementById('supaKey').value = '';
      showToast('Supabase desconectado.');
    });

    document.getElementById('saveSettingsBtn').addEventListener('click', () => {
      settings.template = document.getElementById('templateInput').value.trim() || DEFAULT_SETTINGS.template;
      settings.labels.art = document.getElementById('labelArt').value.trim() || DEFAULT_SETTINGS.labels.art;
      settings.labels.alt = document.getElementById('labelAlt').value.trim() || DEFAULT_SETTINGS.labels.alt;
      settings.labels.base = document.getElementById('labelBase').value.trim() || DEFAULT_SETTINGS.labels.base;
      persistState();
      closeModal('modalSettings');
      showToast('Formato salvo!');
      render();
    });

    document.getElementById('btnResetDefaults').addEventListener('click', () => {
      settings = structuredClone(DEFAULT_SETTINGS);
      persistState();
      closeModal('modalSettings');
      showToast('Padrão restaurado!');
      render();
    });

    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.remove('open');
      });
    });

    // Inicializa: tenta Supabase (online) e server.py (PC local)
    updateSyncBadge();
    render();

    // Esconde o cabeçalho ao rolar para baixo e mostra ao rolar para cima
    (function setupAutoHideHeader() {
      const hdr = document.querySelector('header');
      if (!hdr) return;
      let lastY = window.scrollY || 0;
      let ticking = false;
      window.addEventListener('scroll', () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          const currentY = window.scrollY || 0;
          const modalOpen = Boolean(document.querySelector('.modal-backdrop.open'));
          if (modalOpen || currentY <= 40) {
            hdr.classList.remove('header-hidden');
          } else if (currentY > lastY + 8) {
            hdr.classList.add('header-hidden');
          } else if (currentY < lastY - 8) {
            hdr.classList.remove('header-hidden');
          }
          lastY = currentY;
          ticking = false;
        });
      }, { passive: true });
    })();
    if (supabaseMode) {
      syncFromSupabase(false);
    }
    syncFromServer(false);
    // Atualiza os contadores de prazo a cada 1 minuto
    setInterval(() => {
      if (!document.querySelector('.modal-backdrop.open')) render();
    }, 60000);
    // Puxa atualizações da nuvem a cada 25 segundos quando a aba está visível
    setInterval(() => {
      if (supabaseMode && document.visibilityState === 'visible' && !document.querySelector('.modal-backdrop.open')) {
        syncFromSupabase(false);
      }
    }, 25000);
  