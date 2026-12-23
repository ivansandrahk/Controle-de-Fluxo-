const API_BASE = 'http://localhost:8080';

async function checkServer() {
  const el = document.getElementById('status');
  try {
    const res = await fetch(`${API_BASE}/api/health`, { cache: 'no-store' });
    if (res.ok) {
      el.textContent = 'PC Online';
      el.classList.add('ok');
      return true;
    }
  } catch {}
  el.textContent = 'Offline';
  el.classList.remove('ok');
  return false;
}

function getActiveTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      resolve(tabs[0] || null);
    });
  });
}

function loadClient() {
  const box = document.getElementById('clientInfo');
  const btn = document.getElementById('btnCreate');
  const btnAnalyze = document.getElementById('btnAnalyze');
  getActiveTab().then((tab) => {
    if (!tab || !tab.url || !tab.url.includes('chat.improveup.com.br')) {
      box.innerHTML = '<span class="muted">Abra a aba do Sling Flow primeiro.</span>';
      btn.disabled = true;
      btnAnalyze.disabled = true;
      return;
    }

    chrome.tabs.sendMessage(tab.id, { type: 'SF_GET_CLIENT' }, (res) => {
      if (chrome.runtime.lastError) {
        box.innerHTML = '<span class="muted"><strong>Quase lá!</strong> Recarregue a aba do Sling Flow (F5) para ativar a extensão nessa página.</span>';
        btn.disabled = true;
        btnAnalyze.disabled = true;
        return;
      }
      if (!res || !res.client) {
        box.innerHTML = '<span class="muted">Extensão ativa, mas ainda não achei os dados da conversa aberta. Tente clicar em outra conversa ou aguarde carregar o painel direito.</span>';
        btn.disabled = true;
        btnAnalyze.disabled = true;
        return;
      }
      const c = res.client;
      box.innerHTML = `
        <div><strong>Nome:</strong> ${c.name || '-'}</div>
        <div><strong>Atendimento:</strong> ${c.ticketId || '-'}</div>
        <div><strong>WhatsApp:</strong> ${c.whatsapp || '-'}</div>
        <div style="margin-top:6px;padding-top:6px;border-top:1px solid #f1f5f9;">
          <strong>Pasta:</strong> ${c.folderName}
        </div>
      `;
      btn.disabled = false;
      btnAnalyze.disabled = false;
    });
  });
}

document.getElementById('btnCreate').addEventListener('click', async () => {
  const msg = document.getElementById('msg');
  const tab = await getActiveTab();
  if (!tab) return;
  msg.textContent = 'Criando pasta...';
  chrome.tabs.sendMessage(tab.id, { type: 'SF_CREATE_FOLDER' }, (res) => {
    if (chrome.runtime.lastError) {
      msg.textContent = 'Recarregue a aba do Sling Flow.';
      return;
    }
    if (!res || !res.ok) {
      msg.textContent = res?.error || 'Erro ao criar pasta.';
      return;
    }
    msg.textContent = res.created
      ? `✅ Pasta criada: ${res.folderName}`
      : `ℹ️ Já existia: ${res.folderName}`;
  });
});

document.getElementById('btnAnalyze').addEventListener('click', async () => {
  const msg = document.getElementById('msg');
  const tab = await getActiveTab();
  if (!tab) return;
  msg.textContent = 'Analisando conversa e gerando briefing...';
  chrome.tabs.sendMessage(tab.id, { type: 'SF_ANALYZE_ORDER' }, (res) => {
    if (chrome.runtime.lastError) {
      msg.textContent = 'Recarregue a aba do Sling Flow (F5).';
      return;
    }
    if (!res || !res.ok) {
      msg.textContent = res?.error || 'Erro ao analisar pedido.';
      return;
    }
    if (res.conversationCreated) {
      msg.textContent = `✅ Briefing salvo e conversa criada no Antigravity!`;
    } else {
      msg.textContent = `✅ briefing.md salvo na pasta e prompt copiado! Cole no Antigravity.`;
    }
  });
});

chrome.storage.local.get(['sf_auto_create'], (res) => {
  document.getElementById('chkAuto').checked = Boolean(res.sf_auto_create);
});

document.getElementById('chkAuto').addEventListener('change', (e) => {
  chrome.storage.local.set({ sf_auto_create: e.target.checked });
});

checkServer();
loadClient();
