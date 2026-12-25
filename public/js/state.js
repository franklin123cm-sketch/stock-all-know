// Shared reactive state & localStorage persistence for Stock-All-Know v1.5.2

const STORAGE_KEYS = {
  WATCHLIST: 'sak_watchlist_v152',
  COMPARE_ETFS: 'sak_compare_etfs_v152',
  PORTFOLIO: 'sak_portfolio_v152',
  ALERTS: 'sak_alerts_v152',
  FINMIND_TOKEN: 'sak_finmind_token_v152'
};

export const AppState = {
  meta: {},
  thermometerSummary: null,
  securities: [],
  secMap: new Map(),
  etfsData: null, // { dataDate, count, categoryGroups, etfs }
  etfMap: new Map(),

  // Navigation & Route History (for returning from ETF Detail back to exact Category Page!)
  currentView: 'stock',       // 'stock' | 'etf-home' | 'etf-category' | 'etf-detail' | 'etf-compare' | 'dividend-calendar' | 'market-thermometer' | 'portfolio-xray' | 'dca-sim' | 'ai-advisor' | 'ma-screener' | 'inst-ranking' | 'manual'
  currentStockCode: '2330',
  currentStockTab: 'overview',
  currentEtfCode: '0050',
  currentCategoryTags: [],    // Array of tags for category page
  etfOverlayTags: [],         // Multi-select intersection mode tags on ETF Home
  etfOverlayMode: false,
  previousRoute: null,        // Used so ETF detail "返回" returns cleanly to category page!

  // Shared Watchlist (Stocks + ETFs)
  watchlist: [],
  // ETF Compare list (2-5 codes)
  compareList: ['0050', '006208'],
  // Saved Portfolio
  savedPortfolio: [],
  // Position Alerts
  alerts: [],
  // Optional user FinMind token
  finmindToken: ''
};

const listeners = new Set();
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function notifyState() {
  updateGlobalBadges();
  for (const fn of listeners) fn(AppState);
}

export function initLocalStorageState() {
  try {
    const wl = JSON.parse(localStorage.getItem(STORAGE_KEYS.WATCHLIST));
    if (Array.isArray(wl) && wl.length > 0) {
      AppState.watchlist = wl;
    } else {
      // Default starter watchlist including major stocks + ETFs
      AppState.watchlist = ['2330', '2317', '2454', '0050', '0056', '00878'];
      localStorage.setItem(STORAGE_KEYS.WATCHLIST, JSON.stringify(AppState.watchlist));
    }
  } catch {
    AppState.watchlist = ['2330', '2317', '2454', '0050', '0056', '00878'];
  }

  try {
    const cmp = JSON.parse(localStorage.getItem(STORAGE_KEYS.COMPARE_ETFS));
    if (Array.isArray(cmp) && cmp.length >= 2) AppState.compareList = cmp.slice(0, 5);
  } catch {}

  try {
    const pf = JSON.parse(localStorage.getItem(STORAGE_KEYS.PORTFOLIO));
    if (Array.isArray(pf)) AppState.savedPortfolio = pf;
  } catch {}

  try {
    const al = JSON.parse(localStorage.getItem(STORAGE_KEYS.ALERTS));
    if (Array.isArray(al)) AppState.alerts = al;
  } catch {}

  AppState.finmindToken = localStorage.getItem(STORAGE_KEYS.FINMIND_TOKEN) || '';
}

export function isInWatchlist(code) {
  return AppState.watchlist.includes(String(code).toUpperCase());
}

export function toggleWatchlist(code) {
  const c = String(code).trim().toUpperCase();
  if (!c) return false;
  const idx = AppState.watchlist.indexOf(c);
  let added = false;
  if (idx >= 0) {
    AppState.watchlist.splice(idx, 1);
    showToast(`已從自選股移除 ${c}`);
  } else {
    AppState.watchlist.unshift(c);
    added = true;
    showToast(`已加入共用自選股：${c}`);
  }
  localStorage.setItem(STORAGE_KEYS.WATCHLIST, JSON.stringify(AppState.watchlist));
  notifyState();
  return added;
}

export function addToCompareList(code) {
  const c = String(code).trim().toUpperCase();
  if (AppState.compareList.includes(c)) {
    showToast(`${c} 已在 ETF 比較清單中`);
    return true;
  }
  if (AppState.compareList.length >= 5) {
    showToast('ETF 比較最多同時並排 5 檔，請先移除一檔再加入');
    return false;
  }
  AppState.compareList.push(c);
  localStorage.setItem(STORAGE_KEYS.COMPARE_ETFS, JSON.stringify(AppState.compareList));
  updateGlobalBadges();
  showToast(`已加入 ETF 比較：${c}（目前 ${AppState.compareList.length} 檔）`);
  return true;
}

export function setCompareList(codes) {
  AppState.compareList = [...new Set(codes.map(c => String(c).toUpperCase()))].slice(0, 5);
  localStorage.setItem(STORAGE_KEYS.COMPARE_ETFS, JSON.stringify(AppState.compareList));
  updateGlobalBadges();
}

export function saveUserPortfolio(items, silent = false) {
  AppState.savedPortfolio = items;
  localStorage.setItem(STORAGE_KEYS.PORTFOLIO, JSON.stringify(items));
  if (!silent) showToast('投資組合已儲存於本機瀏覽器（重開仍在）');
}

export function clearUserPortfolio() {
  AppState.savedPortfolio = [];
  localStorage.removeItem(STORAGE_KEYS.PORTFOLIO);
  showToast('已清除本機儲存的投資組合資料');
}

export function saveUserAlerts(alerts) {
  AppState.alerts = alerts;
  localStorage.setItem(STORAGE_KEYS.ALERTS, JSON.stringify(alerts));
}

export function updateGlobalBadges() {
  const wc = AppState.watchlist.length;
  const el1 = document.getElementById('nav-watch-count');
  const el2 = document.getElementById('top-watch-count');
  const elCmp = document.getElementById('nav-compare-count');
  if (el1) el1.textContent = String(wc);
  if (el2) el2.textContent = String(wc);
  if (elCmp) elCmp.textContent = String(AppState.compareList.length);
}

export async function apiGet(url) {
  const headers = {};
  if (AppState.finmindToken) headers['x-finmind-token'] = AppState.finmindToken;
  const res = await fetch(url, { headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function apiPost(url, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (AppState.finmindToken) headers['x-finmind-token'] = AppState.finmindToken;
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export function showToast(msg) {
  const box = document.getElementById('toast-container');
  if (!box) return;
  const div = document.createElement('div');
  div.className = 'toast-item';
  div.textContent = msg;
  box.appendChild(div);
  setTimeout(() => {
    div.style.opacity = '0';
    div.style.transition = 'opacity 0.25s';
    setTimeout(() => div.remove(), 260);
  }, 2600);
}

// Formatting Helpers (Taiwan Red=Up, Green=Down, Honest "無資料" fallback)
export function fmtNum(v, digits = 2, fallback = '無資料') {
  if (v == null || !Number.isFinite(Number(v))) return fallback;
  return Number(v).toLocaleString('zh-TW', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

export function fmtInt(v, fallback = '無資料') {
  if (v == null || !Number.isFinite(Number(v))) return fallback;
  return Math.round(Number(v)).toLocaleString('zh-TW');
}

export function fmtPct(v, digits = 2, fallback = '無資料') {
  if (v == null || !Number.isFinite(Number(v))) return fallback;
  const n = Number(v);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}

export function colorCls(v) {
  if (v == null || !Number.isFinite(Number(v)) || Number(v) === 0) return 'flat';
  return Number(v) > 0 ? 'up' : 'down';
}

export function marketBadgeHtml(sec) {
  const mCls = sec.market === '上市' ? 'badge-listed' : 'badge-otc';
  const etfTag = sec.isEtf ? `<span class="badge badge-etf">ETF</span>` : '';
  return `<span class="badge ${mCls}">${esc(sec.market || '上市')}</span>${etfTag}`;
}

// v1.5.2 Below 60MA Tag ("收盤價低於 60 日均線（季線）時標「跌破季線」；站上季線不標，資料不足 60 日不標")
export function belowMa60TagHtml(sec) {
  if (sec && sec.has60d && sec.ma60 != null && sec.close != null && sec.close < sec.ma60) {
    return `<span class="tag-below-ma60" title="收盤價 ${sec.close} 低於 60 日季線 ${sec.ma60}（僅為技術位置提示，非買賣建議）">跌破季線</span>`;
  }
  return '';
}

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
