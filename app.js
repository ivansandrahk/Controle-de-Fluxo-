const STORAGE_KEY = 'atendimentos_clientes_v1';
const SETTINGS_KEY = 'atendimentos_settings_v1';
const SUPA_CONFIG_KEY = 'atendimentos_supabase_v1';
const SUPA_TABLE = 'atendimentos';
const TRELLO_CONFIG_KEY = 'atendimentos_trello_v1';

const DEFAULT_SUPABASE_URL = 'https://rlijyeaqzsiqaurfqcnj.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_sMxGQN7_8-ANPbHoQEsAiQ_fs3P6p7G';

const TRELLO_TARGET_LISTS = ['SETOR INICIAL - FICHA / BASE - TESTE'];
const TRELLO_TARGET_LABEL = 'BASE';
const TRELLO_KNOWN_LISTS_BY_BOARD = {
  '8mai2J5O': [
    { id: '667df0a4e1a0d71e0d26f05a', name: 'SETOR INICIAL - FICHA / BASE - TESTE' }
  ]
};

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
  labels: { art: 'Arte nova', alt: 'Alteração', base: 'Base' }
};

const HOUR_MS = 3600 * 1000;
const BASE_DEADLINE_HOURS = 48;
const MAX_EXTEND_HOURS = 24;
const FOCUS_DURATION_MS = 80 * 60 * 1000; // 1 hora e 20 minutos
const FOCUS_STORAGE_KEY = 'atendimentos_focus_timer_v1';

let focusState = loadFocusState();
let focusInterval = null;

function loadFocusState() {
  try {
    const raw = localStorage.getItem(FOCUS_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && p.itemId ? p : null;
  } catch {
    return null;
  }
}

function saveFocusState() {
  if (!focusState) localStorage.removeItem(FOCUS_STORAGE_KEY);
  else localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(focusState));
}

function getFocusRemainingMs() {
  if (!focusState) return FOCUS_DURATION_MS;
  if (focusState.paused) return Math.max(0, focusState.remainingMs);
  return Math.max(0, focusState.endAt - Date.now());
}

function formatTimerHMS(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
}

function updateFocusUI() {
  if (!focusState) return;
  const item = items.find(i => i.id === focusState.itemId);
  const disp = item ? splitDisplayName(item.name) : { title: focusState.title || 'Atendimento', subtitle: '' };
  document.getElementById('focusClientName').textContent = disp.title;
  document.getElementById('focusClientSub').textContent = disp.subtitle || '';
  const focusCard = document.querySelector('.focus-card');
  let focusThumb = document.getElementById('focusThumbImg');
  if (item && item.thumbnailUrl) {
    if (!focusThumb) {
      focusThumb = document.createElement('img');
      focusThumb.id = 'focusThumbImg';
      focusThumb.className = 'focus-thumb';
      focusCard.insertBefore(focusThumb, document.getElementById('focusClientName'));
    }
    focusThumb.src = item.thumbnailUrl;
    focusThumb.alt = disp.title;
    focusThumb.style.display = 'block';
  } else if (focusThumb) {
    focusThumb.style.display = 'none';
  }

  const rem = getFocusRemainingMs();
  const timerEl = document.getElementById('focusTimerDisplay');
  timerEl.textContent = formatTimerHMS(rem);
  timerEl.classList.toggle('done', rem === 0);

  const pct = Math.min(100, Math.max(0, ((FOCUS_DURATION_MS - rem) / FOCUS_DURATION_MS) * 100));
  document.getElementById('focusProgressFill').style.width = `${pct}%`;

  const toggleBtn = document.getElementById('btnFocusToggle');
  toggleBtn.textContent = focusState.paused ? '▶ Retomar' : '⏸ Pausar';
}

function startFocusLoop() {
  if (focusInterval) clearInterval(focusInterval);
  focusInterval = setInterval(() => {
    if (!focusState) {
      clearInterval(focusInterval);
      focusInterval = null;
      return;
    }
    updateFocusUI();
    if (!focusState.paused && getFocusRemainingMs() === 0 && !focusState.alerted) {
      focusState.alerted = true;
      saveFocusState();
      showToast('⏱ Tempo de 1h20 finalizado!');
    }
  }, 500);
}

function openFocusFor(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;
  const disp = splitDisplayName(item.name);
  if (!focusState || focusState.itemId !== id) {
    focusState = {
      itemId: id,
      title: disp.title,
      endAt: Date.now() + FOCUS_DURATION_MS,
      remainingMs: FOCUS_DURATION_MS,
      paused: false,
      alerted: false
    };
    saveFocusState();
  }
  setDrawerOpen(false);
  document.getElementById('focusOverlay').classList.add('open');
  document.getElementById('focusOverlay').setAttribute('aria-hidden', 'false');
  updateFocusUI();
  startFocusLoop();
}

function closeFocusOverlay() {
  document.getElementById('focusOverlay').classList.remove('open');
  document.getElementById('focusOverlay').setAttribute('aria-hidden', 'true');
  render();
}

function stopFocusTimer() {
  focusState = null;
  saveFocusState();
  if (focusInterval) { clearInterval(focusInterval); focusInterval = null; }
  document.getElementById('focusOverlay').classList.remove('open');
  document.getElementById('focusOverlay').setAttribute('aria-hidden', 'true');
  render();
}

let currentView = 'atendimentos';
let currentFilter = 'pending';
let currentServiceFilter = '';
let currentReportPeriod = 'daily';
let serverMode = false;
let supabaseConfig = loadSupaConfig();
let supabaseMode = Boolean(supabaseConfig.url && supabaseConfig.key);
let trelloConfig = loadTrelloConfig();
let trelloMode = Boolean(trelloConfig.key && trelloConfig.token && trelloConfig.boardId);
let trelloLists = [];
let trelloCards = [];
let trelloLoading = false;
let trelloError = '';
let items = loadItemsLocal();
let settings = loadSettingsLocal();

/* ── Storage & Config ── */
function loadSupaConfig() {
  try {
    const raw = localStorage.getItem(SUPA_CONFIG_KEY);
    if (!raw) return { url: DEFAULT_SUPABASE_URL, key: DEFAULT_SUPABASE_KEY };
    const p = JSON.parse(raw);
    if (p.disabled) return { url: '', key: '' };
    return {
      url: (p.url || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, ''),
      key: (p.key || DEFAULT_SUPABASE_KEY).trim()
    };
  } catch {
    return { url: DEFAULT_SUPABASE_URL, key: DEFAULT_SUPABASE_KEY };
  }
}

function saveSupaConfig(cfg) {
  const url = (cfg.url || '').trim().replace(/\/+$/, '');
  const key = (cfg.key || '').trim();
  supabaseConfig = { url, key };
  supabaseMode = Boolean(url && key);
  localStorage.setItem(SUPA_CONFIG_KEY, JSON.stringify({ url, key, disabled: !supabaseMode }));
  updateSyncBadge();
}

function extractBoardId(raw) {
  const text = (raw || '').trim();
  const m = text.match(/trello\.com\/b\/([a-zA-Z0-9]+)/i);
  return m ? m[1] : text;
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
    closed: false,
    extended: false,
    createdAt: Date.now() - idx * 1000,
    updatedAt: Date.now()
  }));
}

function loadSettingsLocal() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    const labels = { ...DEFAULT_SETTINGS.labels, ...(parsed.labels || {}) };
    if (labels.base === 'Base já feita') labels.base = 'Base';
    return { ...DEFAULT_SETTINGS, ...parsed, labels };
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
    } catch {}
  }
}

/* ── Drawer (Floating Menu) ── */
function setDrawerOpen(open) {
  const drawer = document.getElementById('menuDrawer');
  const backdrop = document.getElementById('drawerBackdrop');
  const btn = document.getElementById('btnDockMenu');
  drawer.classList.toggle('open', open);
  backdrop.classList.toggle('open', open);
  btn.setAttribute('aria-expanded', String(open));
  drawer.setAttribute('aria-hidden', String(!open));
}

function updateSyncBadge() {
  const badge = document.getElementById('syncBadge');
  const dot = document.getElementById('onlineDot');
  const btnSync = document.getElementById('btnSync');
  if (supabaseMode) {
    badge.textContent = '☁️ Online (Supabase)';
    badge.className = 'drawer-sync cloud';
    dot.className = 'online-dot online';
    btnSync.style.display = 'inline-flex';
  } else if (serverMode) {
    badge.textContent = 'Sincronizado com PC';
    badge.className = 'drawer-sync local';
    dot.className = 'online-dot local';
    btnSync.style.display = 'inline-flex';
  } else {
    badge.textContent = 'Modo local';
    badge.className = 'drawer-sync';
    dot.className = 'online-dot';
    btnSync.style.display = 'none';
  }
}

/* ── Supabase Sync ── */
function supaHeaders(extra = {}) {
  const h = { apikey: supabaseConfig.key, 'Content-Type': 'application/json', ...extra };
  if (supabaseConfig.key.startsWith('eyJ')) h.Authorization = `Bearer ${supabaseConfig.key}`;
  return h;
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
    thumbnail_url: item.thumbnailUrl || null,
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
    thumbnailUrl: row.thumbnail_url || null,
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
      headers: supaHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify([itemToRow(item)])
    });
  } catch {}
}

async function supaDeleteItem(id) {
  if (!supabaseMode || !id) return;
  try {
    await fetch(`${supabaseConfig.url}/rest/v1/${SUPA_TABLE}?id=eq.${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: supaHeaders({ Prefer: 'return=minimal' })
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
      if (showFeedback) showToast('Erro no Supabase. Verifique URL/Chave.');
      return false;
    }
    const rows = await res.json();
    const remoteItems = Array.isArray(rows) ? rows.map(rowToItem) : [];
    const merged = new Map();
    for (const it of items) merged.set(it.id, it);
    for (const rem of remoteItems) {
      const loc = merged.get(rem.id);
      if (!loc || (rem.updatedAt || 0) >= (loc.updatedAt || 0)) merged.set(rem.id, rem);
    }
    items = Array.from(merged.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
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

async function syncFromServer(showFeedback = false) {
  if (location.protocol === 'file:') return false;
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data.ok) return false;
    serverMode = true;
    if (!supabaseMode) items = Array.isArray(data.items) ? data.items : [];
    updateSyncBadge();
    if (showFeedback) showToast('Pastas locais atualizadas!');
    render();
    return true;
  } catch {
    return false;
  }
}

/* ── Helpers ── */
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 2300);
}

function openModal(id) {
  setDrawerOpen(false);
  document.getElementById(id).classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function normalizeText(str) {
  return String(str || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPhone(folderName) {
  const match = String(folderName || '').match(/(?:^|\D)(55\d{10,11})(?:\D|$)/);
  return match ? match[1] : '';
}

function splitDisplayName(folderName) {
  const parts = String(folderName || '').split(' - ');
  if (parts.length >= 2) {
    return { title: parts[0].trim(), subtitle: folderName };
  }
  return { title: folderName, subtitle: '' };
}

function formatMessage(item) {
  if (!item.service) return '';
  const svcLabel = settings.labels[item.service] || '';
  return settings.template.replaceAll('{servico}', svcLabel).replaceAll('{pasta}', item.name);
}

const _holidayCache = new Map();

function computeEasterDate(year) {
  // Algoritmo gregoriano anônimo para Páscoa
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 1-12
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function toYMD(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date, days) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function getBrazilianHolidays(year) {
  if (_holidayCache.has(year)) return _holidayCache.get(year);
  const set = new Set([
    `${year}-01-01`, // Confraternização Universal
    `${year}-04-21`, // Tiradentes
    `${year}-05-01`, // Dia do Trabalho
    `${year}-09-07`, // Independência do Brasil
    `${year}-10-12`, // Nossa Senhora Aparecida
    `${year}-11-02`, // Finados
    `${year}-11-15`, // Proclamação da República
    `${year}-11-20`, // Consciência Negra
    `${year}-12-25`  // Natal
  ]);
  const easter = computeEasterDate(year);
  set.add(toYMD(addDays(easter, -48))); // Segunda de Carnaval
  set.add(toYMD(addDays(easter, -47))); // Terça de Carnaval
  set.add(toYMD(addDays(easter, -2)));  // Sexta-feira Santa
  set.add(toYMD(addDays(easter, 60)));  // Corpus Christi
  _holidayCache.set(year, set);
  return set;
}

function isBusinessDay(date) {
  const dow = date.getDay();
  if (dow === 0 || dow === 6) return false; // domingo ou sábado
  return !getBrazilianHolidays(date.getFullYear()).has(toYMD(date));
}

function getBusinessMsBetween(fromMs, toMs) {
  if (fromMs === toMs) return 0;
  const sign = toMs > fromMs ? 1 : -1;
  let start = Math.min(fromMs, toMs);
  const end = Math.max(fromMs, toMs);
  let total = 0;
  let cursor = new Date(start);
  let safety = 0;

  while (start < end && safety < 4000) {
    safety++;
    const nextDay = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1).getTime();
    const segmentEnd = Math.min(end, nextDay);
    if (isBusinessDay(cursor)) {
      total += (segmentEnd - start);
    }
    start = segmentEnd;
    cursor = new Date(start);
  }
  return sign * total;
}

function getDeadlineMs(item) {
  const start = item.createdAt || Date.now();
  const targetMs = (BASE_DEADLINE_HOURS + (item.extended ? MAX_EXTEND_HOURS : 0)) * HOUR_MS;
  let remaining = targetMs;
  let cursor = start;
  let safety = 0;

  while (remaining > 0 && safety < 4000) {
    safety++;
    const d = new Date(cursor);
    const nextDay = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    if (isBusinessDay(d)) {
      const availableToday = nextDay - cursor;
      if (remaining <= availableToday) {
        return cursor + remaining;
      }
      remaining -= availableToday;
    }
    cursor = nextDay;
  }
  return cursor;
}

function getRemainingBusinessMs(item) {
  const start = item.createdAt || Date.now();
  const allowedMs = (BASE_DEADLINE_HOURS + (item.extended ? MAX_EXTEND_HOURS : 0)) * HOUR_MS;
  const elapsedBusinessMs = getBusinessMsBetween(start, Date.now());
  return allowedMs - elapsedBusinessMs;
}

function isLate(item) {
  return !item.done && getRemainingBusinessMs(item) < 0;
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
  if (item.done) return { text: '⏱ Encerrado', cls: 'done' };
  const remaining = getRemainingBusinessMs(item);
  const paused = !isBusinessDay(new Date());
  if (remaining < 0) {
    return { text: `⏱ Atrasado ${formatDurationCompact(remaining)}${paused ? ' (pausado)' : ''}`, cls: 'late' };
  }
  if (remaining <= 12 * HOUR_MS) {
    return { text: `⏱ ${formatDurationCompact(remaining)} úteis${paused ? ' • pausado' : ''}`, cls: 'warn' };
  }
  return { text: `⏱ ${formatDurationCompact(remaining)} úteis${paused ? ' • pausado' : ''}`, cls: '' };
}

/* ── Actions ── */
function addFolderName(name, thumbnailUrl = null) {
  const clean = name.trim();
  if (!clean) return false;
  if (items.some(i => i.name.toLowerCase() === clean.toLowerCase())) return false;
  const newItem = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: clean,
    service: null,
    done: false,
    closed: false,
    extended: false,
    thumbnailUrl: thumbnailUrl || null,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  items.unshift(newItem);
  supaUpsertItem(newItem);
  if (trelloMode && trelloConfig.autoCreate) {
    createTrelloCard(newItem.name, 'Criado automaticamente pelo Gerenciador.', 'SETOR INICIAL');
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
  copyText(formatMessage(item), false);
  showToast(serviceKey === 'base' ? 'Texto "Base" copiado e marcado como Fechado!' : 'Texto gerado e copiado!');
  render();
  if (document.getElementById('modalReports').classList.contains('open')) renderReports();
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
  if (document.getElementById('modalReports').classList.contains('open')) renderReports();
}

function extendDeadline(id) {
  const item = items.find(i => i.id === id);
  if (!item || item.done) return;
  if (item.extended) {
    showToast('Extensão máxima (+24h) já usada.');
    return;
  }
  item.extended = true;
  item.extendedAt = Date.now();
  item.updatedAt = Date.now();
  persistState();
  supaUpsertItem(item);
  showToast('Prazo estendido em +24h!');
  render();
}

function deleteItemDirect(id) {
  items = items.filter(i => i.id !== id);
  persistState();
  supaDeleteItem(id);
  showToast('Atendimento removido.');
  render();
}

/* Hold-to-delete bindings */
let holdTimer = null;
function startHoldDelete(btn, id) {
  cancelHoldDelete(btn);
  btn.classList.add('holding');
  holdTimer = setTimeout(() => {
    btn.classList.remove('holding');
    deleteItemDirect(id);
  }, 700);
}
function cancelHoldDelete(btn) {
  if (btn) btn.classList.remove('holding');
  if (holdTimer) {
    clearTimeout(holdTimer);
    holdTimer = null;
  }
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
    try { await navigator.share({ text }); return; } catch {}
  }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
}

function copyItem(id) {
  const item = items.find(i => i.id === id);
  if (item) copyText(formatMessage(item));
}

function shareItem(id) {
  const item = items.find(i => i.id === id);
  if (item) shareText(formatMessage(item));
}

/* ── Views & Render ── */
function setFilter(filterName) {
  currentFilter = filterName;
  document.querySelectorAll('[data-filter]').forEach(el => el.classList.toggle('active', el.dataset.filter === filterName));
  document.querySelectorAll('[data-qfilter]').forEach(el => el.classList.toggle('active', el.dataset.qfilter === filterName));
  render();
}

function toggleServiceFilter(svcKey) {
  currentServiceFilter = currentServiceFilter === svcKey ? '' : svcKey;
  document.querySelectorAll('[data-svcfilter]').forEach(el => {
    el.classList.toggle('active', el.dataset.svcfilter === currentServiceFilter);
  });
  render();
}

function switchView(view) {
  currentView = view;
  document.getElementById('viewAtendimentos').classList.toggle('active', view === 'atendimentos');
  document.getElementById('viewTrello').classList.toggle('active', view === 'trello');
  document.getElementById('quickBar').style.display = view === 'atendimentos' ? '' : 'none';
  document.getElementById('list').style.display = view === 'atendimentos' ? '' : 'none';
  document.getElementById('drawerSearchWrap').style.display = view === 'atendimentos' ? '' : 'none';
  document.getElementById('drawerFilterWrap').style.display = view === 'atendimentos' ? '' : 'none';
  document.getElementById('trelloView').style.display = view === 'trello' ? '' : 'none';
  setDrawerOpen(false);
  if (view === 'trello') {
    renderTrello();
    if (trelloMode && trelloLists.length === 0 && !trelloLoading) fetchTrelloBoard(false);
  }
}

function render() {
  const pendingCount = items.filter(i => !i.done).length;
  const doneCount = items.filter(i => i.done).length;
  const closedCount = items.filter(i => i.closed).length;
  const lateCount = items.filter(isLate).length;

  const statusFiltered = items
    .filter(i => {
      if (currentFilter === 'pending' && i.done) return false;
      if (currentFilter === 'done' && !i.done) return false;
      if (currentFilter === 'closed' && !i.closed) return false;
      if (currentFilter === 'late' && !isLate(i)) return false;
      return true;
    })
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  document.getElementById('dockPendingCount').textContent = pendingCount;
  document.getElementById('statPending').textContent = pendingCount;
  document.getElementById('statDone').textContent = doneCount;
  document.getElementById('statClosed').textContent = closedCount;
  document.getElementById('statLate').textContent = lateCount;
  document.getElementById('chipPending').textContent = pendingCount;
  document.getElementById('chipLate').textContent = lateCount;
  document.getElementById('chipClosed').textContent = closedCount;
  document.getElementById('chipArt').textContent = statusFiltered.filter(i => i.service === 'art').length;
  document.getElementById('chipAlt').textContent = statusFiltered.filter(i => i.service === 'alt').length;
  document.getElementById('chipBase').textContent = statusFiltered.filter(i => i.service === 'base').length;

  const list = document.getElementById('list');
  const query = (document.getElementById('searchInput').value || '').trim().toLowerCase();

  const filtered = statusFiltered.filter(i => {
    if (currentServiceFilter && i.service !== currentServiceFilter) return false;
    if (query && !i.name.toLowerCase().includes(query)) return false;
    return true;
  });

  if (filtered.length === 0) {
    list.innerHTML = `
      <div class="empty">
        <strong>Nenhum cliente neste filtro</strong>
        <p>Toque em <b>＋</b> ou em <b>☰ MENU</b> para adicionar ou mudar o filtro.</p>
      </div>
    `;
    return;
  }

  list.innerHTML = filtered.map(item => {
    const msg = formatMessage(item);
    const disp = splitDisplayName(item.name);
    const dl = getDeadlineBadgeInfo(item);
    const phone = extractPhone(item.name);
    return `
      <article class="card ${item.done ? 'done' : ''}">
        <div class="card-header">
          <div class="card-title-row">
            ${item.thumbnailUrl ? `
              <a class="client-thumb-link" href="${escapeHtml(item.thumbnailUrl)}" target="_blank" rel="noopener" title="Abrir imagem do cliente">
                <img class="client-thumb" src="${escapeHtml(item.thumbnailUrl)}" alt="${escapeHtml(disp.title)}" loading="lazy" />
              </a>
            ` : ''}
            <div style="min-width:0;">
              <div class="client-title">${escapeHtml(disp.title)}</div>
              ${disp.subtitle ? `<div class="folder-sub">${escapeHtml(disp.subtitle)}</div>` : ''}
            </div>
          </div>
          <div class="card-badges">
            <button class="tag-closed ${item.closed ? 'active' : ''}" type="button" onclick="toggleClosed('${item.id}')">
              ${item.closed ? '● Fechado' : '○ Fechado'}
            </button>
            ${item.done ? '<span class="badge-done">✓ Concluído</span>' : ''}
          </div>
        </div>

        <div class="deadline-row">
          <span class="deadline-pill ${dl.cls}">${dl.text}</span>
          ${!item.done ? (
            item.extended
              ? `<span class="btn-extend used">+24h usado</span>`
              : `<button class="btn-extend" type="button" onclick="extendDeadline('${item.id}')">+24h</button>`
          ) : ''}
          ${phone ? `<a class="wa-link" href="https://wa.me/${phone}" target="_blank" rel="noopener">WhatsApp ↗</a>` : ''}
        </div>

        <div class="service-grid">
          <button class="svc-btn svc-art ${item.service === 'art' ? 'selected' : ''}" type="button" onclick="selectService('${item.id}', 'art')">Arte nova</button>
          <button class="svc-btn svc-alt ${item.service === 'alt' ? 'selected' : ''}" type="button" onclick="selectService('${item.id}', 'alt')">Alteração</button>
          <button class="svc-btn svc-base ${item.service === 'base' ? 'selected' : ''}" type="button" onclick="selectService('${item.id}', 'base')">Base</button>
        </div>

        ${msg ? `
          <div class="output-box">
            <div class="output-text">${escapeHtml(msg)}</div>
            <div class="output-actions">
              <button class="btn btn-sm" type="button" onclick="copyItem('${item.id}')">📋 Copiar</button>
              <button class="btn btn-sm btn-dark" type="button" onclick="shareItem('${item.id}')">📤 Enviar</button>
            </div>
          </div>
        ` : ''}

        <div class="card-footer">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-sm ${item.done ? '' : 'btn-lime'}" type="button" onclick="toggleDone('${item.id}')">
              ${item.done ? '↩ Reabrir' : '✓ Concluir'}
            </button>
            <button class="btn btn-sm btn-butter" type="button" onclick="openFocusFor('${item.id}')" title="Iniciar cronômetro de 1h20 em tela cheia">
              ${focusState && focusState.itemId === item.id ? `⏱ ${formatTimerHMS(getFocusRemainingMs())}` : '⏱ 1h20'}
            </button>
            <button class="btn btn-sm btn-lilac" type="button" onclick="sendItemToTrello('${item.id}')">→ Trello</button>
          </div>
          <button class="btn btn-sm btn-danger delete-hold-btn" type="button"
            onpointerdown="startHoldDelete(this, '${item.id}')"
            onpointerup="cancelHoldDelete(this)"
            onpointerleave="cancelHoldDelete(this)"
            onpointercancel="cancelHoldDelete(this)"
            title="Segure para remover">
            🗑 Segure
          </button>
        </div>
      </article>
    `;
  }).join('');
}

/* ── Reports ── */
function getItemRefDate(item) {
  return new Date(item.closedAt || item.doneAt || item.createdAt || Date.now());
}

function isInPeriod(item, period) {
  const d = getItemRefDate(item);
  const now = new Date();
  if (period === 'daily') {
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  }
  if (period === 'weekly') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    return d >= start;
  }
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

function renderReports() {
  const filtered = items.filter(i => isInPeriod(i, currentReportPeriod));
  const total = filtered.length;
  const done = filtered.filter(i => i.done).length;
  const closed = filtered.filter(i => i.closed).length;
  const rate = total > 0 ? Math.round((closed / total) * 100) : 0;

  document.getElementById('kpiTotal').textContent = total;
  document.getElementById('kpiDone').textContent = done;
  document.getElementById('kpiClosed').textContent = closed;
  document.getElementById('kpiRate').textContent = rate + '%';
  document.getElementById('kpiArt').textContent = filtered.filter(i => i.service === 'art').length;
  document.getElementById('kpiAlt').textContent = filtered.filter(i => i.service === 'alt').length;
  document.getElementById('kpiBase').textContent = filtered.filter(i => i.service === 'base').length;

  const listEl = document.getElementById('reportList');
  if (total === 0) {
    listEl.innerHTML = `<div class="empty" style="padding:20px;"><strong>Nenhum atendimento neste período</strong></div>`;
    return;
  }
  listEl.innerHTML = filtered.map(item => {
    const disp = splitDisplayName(item.name);
    const svc = item.service ? (settings.labels[item.service] || '') : 'Sem tipo';
    const dt = getItemRefDate(item).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    return `
      <div class="report-row">
        <div class="report-row-info">
          <div class="report-row-name">${escapeHtml(disp.title)}</div>
          <div class="report-row-meta">${dt} • ${escapeHtml(svc)}${item.done ? ' • Concluído' : ''}</div>
        </div>
        <button class="tag-closed ${item.closed ? 'active' : ''}" type="button" onclick="toggleClosed('${item.id}')">
          ${item.closed ? '● Fechado' : '○ Fechado'}
        </button>
      </div>
    `;
  }).join('');
}

/* ── Trello Integration ── */
function trelloAuthParams() {
  return `key=${encodeURIComponent(trelloConfig.key)}&token=${encodeURIComponent(trelloConfig.token)}`;
}

function getTrelloCoverUrl(card) {
  const cover = card && card.cover;
  if (!cover || !Array.isArray(cover.scaled) || cover.scaled.length === 0) return null;
  const sorted = cover.scaled.slice().sort((a, b) => (a.width || 0) - (b.width || 0));
  const medium = sorted.find(img => (img.width || 0) >= 280) || sorted[sorted.length - 1];
  return (medium && medium.url) || null;
}

async function fetchTrelloBoard(showFeedback = false) {
  if (!trelloMode) return false;
  trelloLoading = true;
  trelloError = '';
  renderTrello();
  try {
    const knownLists = TRELLO_KNOWN_LISTS_BY_BOARD[trelloConfig.boardId];
    if (knownLists && knownLists.length > 0) {
      trelloLists = knownLists.slice();
    } else {
      const listsRes = await fetch(`https://api.trello.com/1/boards/${encodeURIComponent(trelloConfig.boardId)}/lists?filter=open&fields=id,name&${trelloAuthParams()}`);
      if (!listsRes.ok) {
        const errText = (await listsRes.text().catch(() => '')).trim().slice(0, 120);
        trelloError = `Erro ${listsRes.status} no Trello: ${errText || 'verifique API Key, Token e ID do quadro.'}`;
        if (showFeedback) showToast(trelloError);
        return false;
      }
      const allLists = await listsRes.json();
      const targetNorms = TRELLO_TARGET_LISTS.map(normalizeText);
      const matched = allLists.filter(l => targetNorms.includes(normalizeText(l.name)));
      trelloLists = matched.length > 0 ? matched : allLists.slice(0, 3);
    }

    const cardFields = 'id,name,idList,labels,shortUrl,dateLastActivity,due,idMembers,cover';
    const resps = await Promise.all(
      trelloLists.map(l => fetch(`https://api.trello.com/1/lists/${encodeURIComponent(l.id)}/cards?fields=${cardFields}&${trelloAuthParams()}`))
    );
    const bad = resps.find(r => !r.ok);
    if (bad) {
      const errText = (await bad.text().catch(() => '')).trim().slice(0, 120);
      trelloError = `Erro ${bad.status} ao carregar cards: ${errText}`;
      if (showFeedback) showToast(trelloError);
      return false;
    }
    trelloCards = (await Promise.all(resps.map(r => r.json()))).flat();
    if (showFeedback) showToast(`Trello atualizado! (${trelloCards.length} cards)`);
    return true;
  } catch {
    trelloError = 'Sem conexão com o Trello.';
    if (showFeedback) showToast(trelloError);
    return false;
  } finally {
    trelloLoading = false;
    renderTrello();
  }
}

async function createTrelloCard(name, desc = '', targetListName = 'SETOR INICIAL - FICHA / BASE - TESTE') {
  if (!trelloMode) return null;
  try {
    if (trelloLists.length === 0) await fetchTrelloBoard(false);
    const norm = normalizeText(targetListName);
    const targetList = trelloLists.find(l => normalizeText(l.name).includes(norm)) || trelloLists[0];
    if (!targetList) return null;
    const params = new URLSearchParams({
      idList: targetList.id,
      name: name.trim(),
      desc: desc.trim(),
      key: trelloConfig.key,
      token: trelloConfig.token
    });
    const res = await fetch(`https://api.trello.com/1/cards?${params.toString()}`, { method: 'POST' });
    if (!res.ok) { showToast('Erro ao criar card no Trello.'); return null; }
    const card = await res.json();
    trelloCards.unshift(card);
    showToast('Card criado no Trello!');
    if (currentView === 'trello') renderTrello();
    return card;
  } catch {
    showToast('Sem conexão com o Trello.');
    return null;
  }
}

function sendItemToTrello(id) {
  const item = items.find(i => i.id === id);
  if (!item) return;
  if (!trelloMode) {
    openSettingsModal();
    showToast('Configure o Trello em Ajustes primeiro.');
    return;
  }
  const svcText = item.service ? (settings.labels[item.service] || '') : '';
  const desc = [
    svcText ? `Serviço: ${svcText}` : '',
    item.closed ? 'Status: Fechado' : '',
    item.done ? 'Atendimento: Concluído' : 'Atendimento: Pendente'
  ].filter(Boolean).join('\n');
  createTrelloCard(item.name, desc);
}

function importTrelloCardToAtendimento(cardId) {
  const card = trelloCards.find(c => c.id === cardId);
  if (!card) return;
  const coverUrl = getTrelloCoverUrl(card);
  if (addFolderName(card.name, coverUrl)) {
    persistState();
    showToast(coverUrl ? 'Atendimento criado com a capa do Trello!' : 'Atendimento criado do Trello!');
    render();
    renderTrello();
  } else {
    showToast('Esse atendimento já existe.');
  }
}

function renderTrello() {
  const el = document.getElementById('trelloView');
  if (!trelloMode) {
    el.innerHTML = `
      <div class="empty">
        <strong>Conecte seu Trello</strong>
        <p>Use sua API Key, Token e o ID <b>8mai2J5O</b> para puxar a lista <b>SETOR INICIAL - FICHA / BASE - TESTE</b>.</p>
        <button class="btn btn-lilac" style="margin-top:14px;" type="button" onclick="openSettingsModal()">⚙️ Configurar Trello</button>
      </div>
    `;
    return;
  }
  const toolbar = `
    <div class="trello-toolbar">
      <strong>Trello • ${trelloCards.length} card${trelloCards.length === 1 ? '' : 's'}</strong>
      <div style="display:flex;gap:8px;">
        <button class="btn btn-sm btn-lime" type="button" onclick="fetchTrelloBoard(true)">↻ Atualizar</button>
        <button class="btn btn-sm" type="button" onclick="openSettingsModal()">⚙️</button>
      </div>
    </div>
  `;
  if (trelloLoading && trelloLists.length === 0) {
    el.innerHTML = toolbar + `<div class="empty"><strong>Carregando Trello...</strong></div>`;
    return;
  }
  if (trelloError) {
    el.innerHTML = toolbar + `<div class="empty"><strong>${escapeHtml(trelloError)}</strong></div>`;
    return;
  }
  const baseNorm = normalizeText(TRELLO_TARGET_LABEL);
  el.innerHTML = toolbar + trelloLists.map(listObj => {
    const cards = trelloCards
      .filter(c => c.idList === listObj.id)
      .sort((a, b) => new Date(b.dateLastActivity || 0) - new Date(a.dateLastActivity || 0));
    return `
      <div class="trello-col">
        <div class="trello-col-header">
          <span class="trello-col-title">${escapeHtml(listObj.name)}</span>
          <span class="pill active">${cards.length}</span>
        </div>
        ${cards.length === 0 ? `<div class="hint" style="text-align:center;padding:12px;">Sem cards</div>` : cards.map(card => {
          const isBase = (card.labels || []).some(lb => normalizeText(lb.name) === baseNorm);
          const exists = items.some(i => i.name.toLowerCase() === (card.name || '').trim().toLowerCase());
          const coverUrl = getTrelloCoverUrl(card);
          return `
            <div class="trello-card ${isBase ? 'is-base' : ''}">
              <div class="card-title-row" style="margin-bottom:6px;">
                ${coverUrl ? `
                  <a class="client-thumb-link" href="${escapeHtml(coverUrl)}" target="_blank" rel="noopener" title="Abrir capa do card">
                    <img class="client-thumb" src="${escapeHtml(coverUrl)}" alt="${escapeHtml(card.name)}" loading="lazy" />
                  </a>
                ` : ''}
                <div class="trello-card-title" style="margin-bottom:0;">${escapeHtml(card.name)}</div>
              </div>
              <div class="trello-labels">
                ${isBase ? `<span class="trello-label base">BASE</span>` : ''}
                ${(card.labels || []).filter(lb => normalizeText(lb.name) !== baseNorm).map(lb => `<span class="trello-label">${escapeHtml(lb.name || lb.color || '')}</span>`).join('')}
              </div>
              ${card.dateLastActivity ? `<div class="hint">↻ ${new Date(card.dateLastActivity).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>` : ''}
              <div class="trello-card-actions">
                ${exists
                  ? `<span class="trello-label base">✓ Já em Atendimentos</span>`
                  : `<button class="btn btn-sm btn-lime" type="button" onclick="importTrelloCardToAtendimento('${card.id}')">＋ Criar atendimento</button>`
                }
                ${card.shortUrl ? `<a class="btn btn-sm" href="${escapeHtml(card.shortUrl)}" target="_blank" rel="noopener">↗ Abrir</a>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }).join('');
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

/* ── Event Bindings ── */
document.getElementById('btnDockMenu').addEventListener('click', () => {
  const isOpen = document.getElementById('menuDrawer').classList.contains('open');
  setDrawerOpen(!isOpen);
});
document.getElementById('btnCloseDrawer').addEventListener('click', () => setDrawerOpen(false));
document.getElementById('drawerBackdrop').addEventListener('click', () => setDrawerOpen(false));
document.getElementById('btnQuickAdd').addEventListener('click', () => {
  document.getElementById('newFolderName').value = '';
  openModal('modalAdd');
  setTimeout(() => document.getElementById('newFolderName').focus(), 60);
});
document.getElementById('btnAdd').addEventListener('click', () => {
  document.getElementById('newFolderName').value = '';
  openModal('modalAdd');
  setTimeout(() => document.getElementById('newFolderName').focus(), 60);
});
document.getElementById('confirmAdd').addEventListener('click', () => {
  if (addFolderName(document.getElementById('newFolderName').value)) {
    persistState();
    closeModal('modalAdd');
    showToast('Atendimento adicionado!');
    render();
  } else {
    showToast('Digite um nome novo válido.');
  }
});
document.getElementById('newFolderName').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('confirmAdd').click();
});
document.getElementById('btnPaste').addEventListener('click', () => {
  document.getElementById('pasteArea').value = '';
  openModal('modalPaste');
  setTimeout(() => document.getElementById('pasteArea').focus(), 60);
});
document.getElementById('confirmPaste').addEventListener('click', () => {
  const lines = document.getElementById('pasteArea').value.split(/\r?\n/);
  let added = 0;
  for (const line of lines) if (addFolderName(line)) added++;
  if (added > 0) persistState();
  closeModal('modalPaste');
  showToast(`${added} atendimento(s) adicionado(s)!`);
  render();
});
document.getElementById('folderInput').addEventListener('change', e => {
  const files = Array.from(e.target.files || []);
  const folderNames = new Set();
  for (const file of files) {
    const parts = (file.webkitRelativePath || '').split('/');
    if (parts.length >= 2 && parts[1]) folderNames.add(parts[1]);
  }
  let added = 0;
  for (const name of Array.from(folderNames).sort((a, b) => a.localeCompare(b)).reverse()) {
    if (addFolderName(name)) added++;
  }
  if (added > 0) { persistState(); showToast(`${added} pasta(s) importada(s)!`); }
  else showToast('Nenhuma subpasta nova.');
  e.target.value = '';
  setDrawerOpen(false);
  render();
});
document.getElementById('btnSync').addEventListener('click', async () => {
  if (supabaseMode) await syncFromSupabase(true);
  else await syncFromServer(true);
});
document.getElementById('btnReports').addEventListener('click', () => {
  renderReports();
  openModal('modalReports');
});
document.getElementById('btnSettings').addEventListener('click', openSettingsModal);
document.getElementById('searchInput').addEventListener('input', render);

document.querySelectorAll('[data-filter]').forEach(el => {
  el.addEventListener('click', () => {
    setFilter(el.dataset.filter);
    setDrawerOpen(false);
  });
});
document.querySelectorAll('[data-qfilter]').forEach(el => {
  el.addEventListener('click', () => setFilter(el.dataset.qfilter));
});
document.querySelectorAll('[data-svcfilter]').forEach(el => {
  el.addEventListener('click', () => toggleServiceFilter(el.dataset.svcfilter));
});
document.querySelectorAll('#reportTabs .pill').forEach(el => {
  el.addEventListener('click', () => {
    document.querySelectorAll('#reportTabs .pill').forEach(p => p.classList.remove('active'));
    el.classList.add('active');
    currentReportPeriod = el.dataset.period;
    renderReports();
  });
});

document.getElementById('btnTestSupa').addEventListener('click', async () => {
  const url = document.getElementById('supaUrl').value;
  const key = document.getElementById('supaKey').value;
  if (!url.trim() || !key.trim()) { showToast('Preencha URL e chave.'); return; }
  saveSupaConfig({ url, key });
  await syncFromSupabase(true);
});
document.getElementById('btnClearSupa').addEventListener('click', () => {
  saveSupaConfig({ url: '', key: '' });
  document.getElementById('supaUrl').value = '';
  document.getElementById('supaKey').value = '';
  showToast('Supabase desconectado.');
});
document.getElementById('btnTestTrello').addEventListener('click', async () => {
  const key = document.getElementById('trelloKey').value;
  const token = document.getElementById('trelloToken').value;
  const boardRaw = document.getElementById('trelloBoard').value;
  const autoCreate = document.getElementById('trelloAutoCreate').checked;
  if (!key.trim() || !token.trim() || !boardRaw.trim()) { showToast('Preencha API Key, Token e Quadro.'); return; }
  saveTrelloConfig({ key, token, boardRaw, autoCreate });
  const ok = await fetchTrelloBoard(true);
  if (ok) { closeModal('modalSettings'); switchView('trello'); }
});
document.getElementById('btnClearTrello').addEventListener('click', () => {
  saveTrelloConfig({ key: '', token: '', boardRaw: '', autoCreate: false });
  trelloLists = []; trelloCards = [];
  document.getElementById('trelloKey').value = '';
  document.getElementById('trelloToken').value = '';
  document.getElementById('trelloBoard').value = '';
  document.getElementById('trelloAutoCreate').checked = false;
  renderTrello();
  showToast('Trello desconectado.');
});
document.getElementById('saveSettingsBtn').addEventListener('click', () => {
  settings.template = document.getElementById('templateInput').value.trim() || DEFAULT_SETTINGS.template;
  settings.labels.art = document.getElementById('labelArt').value.trim() || DEFAULT_SETTINGS.labels.art;
  settings.labels.alt = document.getElementById('labelAlt').value.trim() || DEFAULT_SETTINGS.labels.alt;
  settings.labels.base = document.getElementById('labelBase').value.trim() || DEFAULT_SETTINGS.labels.base;
  persistState();
  closeModal('modalSettings');
  showToast('Ajustes salvos!');
  render();
});
document.getElementById('btnResetDefaults').addEventListener('click', () => {
  settings = structuredClone(DEFAULT_SETTINGS);
  persistState();
  closeModal('modalSettings');
  showToast('Textos restaurados!');
  render();
});
document.querySelectorAll('.modal-backdrop').forEach(b => {
  b.addEventListener('click', e => { if (e.target === b) b.classList.remove('open'); });
});

document.getElementById('btnFocusExit').addEventListener('click', closeFocusOverlay);
document.getElementById('btnFocusStop').addEventListener('click', () => {
  stopFocusTimer();
  showToast('Cronômetro encerrado.');
});
document.getElementById('btnFocusToggle').addEventListener('click', () => {
  if (!focusState) return;
  if (focusState.paused) {
    focusState.paused = false;
    focusState.endAt = Date.now() + focusState.remainingMs;
  } else {
    focusState.remainingMs = getFocusRemainingMs();
    focusState.paused = true;
  }
  saveFocusState();
  updateFocusUI();
});
document.getElementById('btnFocusReset').addEventListener('click', () => {
  if (!focusState) return;
  focusState.paused = false;
  focusState.alerted = false;
  focusState.remainingMs = FOCUS_DURATION_MS;
  focusState.endAt = Date.now() + FOCUS_DURATION_MS;
  saveFocusState();
  updateFocusUI();
  showToast('Cronômetro resetado para 1h20!');
});
document.getElementById('btnFocusDone').addEventListener('click', () => {
  if (!focusState) return;
  const targetId = focusState.itemId;
  const item = items.find(i => i.id === targetId);
  if (item && !item.done) toggleDone(targetId);
  stopFocusTimer();
});

/* ── Init ── */
updateSyncBadge();
render();
if (focusState) startFocusLoop();
if (supabaseMode) syncFromSupabase(false);
syncFromServer(false);
setInterval(() => { if (!document.querySelector('.modal-backdrop.open')) render(); }, 60000);
setInterval(() => {
  if (supabaseMode && document.visibilityState === 'visible' && !document.querySelector('.modal-backdrop.open')) {
    syncFromSupabase(false);
  }
}, 25000);
