/* Gerenciador Glass — interações complementares */
(() => {
  const $ = (id) => document.getElementById(id);

  // Menu compacto de ações secundárias.
  const moreButton = $('btnMoreActions');
  const morePanel = $('moreActions');
  moreButton?.addEventListener('click', () => {
    const open = moreButton.getAttribute('aria-expanded') !== 'true';
    moreButton.setAttribute('aria-expanded', String(open));
    morePanel.hidden = !open;
  });
  document.addEventListener('click', (event) => {
    if (!morePanel || morePanel.hidden) return;
    if (!morePanel.contains(event.target) && !moreButton.contains(event.target)) {
      morePanel.hidden = true;
      moreButton.setAttribute('aria-expanded', 'false');
    }
  });

  // Busca abre apenas quando solicitada, mantendo foco e fechamento suave.
  const searchShell = $('searchShell');
  const searchToggle = $('btnSearchToggle');
  const searchInput = $('searchInput');
  searchToggle?.addEventListener('click', () => {
    searchShell.classList.add('open');
    searchToggle.setAttribute('aria-expanded', 'true');
    window.setTimeout(() => searchInput?.focus(), 120);
  });
  searchInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      searchInput.value = '';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      searchShell.classList.remove('open');
      searchToggle?.setAttribute('aria-expanded', 'false');
      searchToggle?.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!searchShell || !searchShell.classList.contains('open')) return;
    if (!searchShell.contains(event.target) && !searchInput.value.trim()) {
      searchShell.classList.remove('open');
      searchToggle?.setAttribute('aria-expanded', 'false');
    }
  });

  // A barra só aparece durante uma operação real. Como o servidor não informa
  // porcentagem de bytes, usamos estado indeterminado em vez de inventar percentual.
  const progress = $('syncProgress');
  const label = $('syncProgressLabel');
  const state = $('syncProgressState');
  let activeSyncs = 0;
  const showProgress = (kind) => {
    activeSyncs++;
    if (!progress) return;
    progress.hidden = false;
    progress.classList.remove('complete', 'error');
    label.textContent = kind === 'trello' ? 'Atualizando Trello…' : 'Sincronizando atendimentos…';
    state.textContent = 'Em andamento';
  };
  const finishProgress = (ok) => {
    activeSyncs = Math.max(0, activeSyncs - 1);
    if (activeSyncs > 0 || !progress) return;
    progress.classList.toggle('complete', Boolean(ok));
    progress.classList.toggle('error', !ok);
    label.textContent = ok ? 'Sincronização concluída' : 'Não foi possível sincronizar';
    state.textContent = ok ? 'Concluído' : 'Verifique a conexão';
    window.setTimeout(() => { if (activeSyncs === 0) progress.hidden = true; }, 1800);
  };
  const wrapAsync = (name, kind) => {
    const original = window[name];
    if (typeof original !== 'function' || original.__glassWrapped) return;
    const wrapped = async function(...args) {
      showProgress(kind);
      let ok = false;
      try { ok = Boolean(await original.apply(this, args)); return ok; }
      catch (error) { throw error; }
      finally { finishProgress(ok); }
    };
    wrapped.__glassWrapped = true;
    window[name] = wrapped;
  };
  wrapAsync('syncFromSupabase', 'cloud');
  wrapAsync('syncFromServer', 'cloud');
  wrapAsync('fetchTrelloBoard', 'trello');

  // Atualiza a aparência do painel quando a preferência do sistema muda.
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  if (reduceMotion?.matches) document.documentElement.classList.add('reduce-motion');
})();
