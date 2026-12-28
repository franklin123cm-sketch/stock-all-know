import { apiGet, esc, fmtInt, fmtNum, showToast } from './state.js';
import { mountAutocomplete } from './autocomplete.js';

const STORAGE_DRAW_PREFIX = 'sak_tv_drawings_v1_';
const STORAGE_SPLIT_KEY = 'sak_tv_main_ratio_v1';
const STORAGE_SHOW_SUB_KEY = 'sak_tv_show_sub_v1';
const STORAGE_SUB_CFG_KEY = 'sak_tv_sub_cfg_v1';
const STORAGE_MAIN_CFG_KEY = 'sak_tv_main_cfg_v1';

const DEFAULT_MAIN_CFG = {
  mas: [
    { enabled: true, type: 'SMA', period: 5, color: '#38bdf8' },
    { enabled: true, type: 'SMA', period: 20, color: '#fbbf24' },
    { enabled: true, type: 'SMA', period: 60, color: '#c084fc' },
    { enabled: false, type: 'SMA', period: 120, color: '#34d399' },
    { enabled: false, type: 'SMA', period: 240, color: '#fb7185' }
  ],
  bb: { enabled: false, period: 20, mult: 2, upperColor: '#a78bfa', midColor: '#c4b5fd', lowerColor: '#a78bfa' },
  atr: { enabled: false, period: 14, mult: 2, upperColor: '#38bdf8', midColor: '#7dd3fc', lowerColor: '#38bdf8' },
  sar: { enabled: false, start: 0.02, step: 0.02, max: 0.2, color: '#facc15' }
};

function loadMainCfg() {
  const base = cloneSubCfg(DEFAULT_MAIN_CFG);
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_MAIN_CFG_KEY));
    if (saved && typeof saved === 'object') {
      if (Array.isArray(saved.mas) && saved.mas.length === 5) {
        base.mas = saved.mas.map((m, i) => ({ ...base.mas[i], ...m }));
      }
      if (saved.bb) base.bb = { ...base.bb, ...saved.bb };
      if (saved.atr) base.atr = { ...base.atr, ...saved.atr };
      if (saved.sar) base.sar = { ...base.sar, ...saved.sar };
    }
  } catch {}
  return base;
}

function calcMaArray(series, type, period) {
  const n = series.length;
  const p = Math.max(2, Math.min(500, Math.round(Number(period) || 20)));
  const out = new Array(n).fill(null);
  if (type === 'EMA') {
    const k = 2 / (p + 1);
    let ema = null;
    for (let i = 0; i < n; i++) {
      const c = series[i].close;
      ema = ema == null ? c : c * k + ema * (1 - k);
      if (i >= p - 1) out[i] = ema;
    }
    return out;
  }
  if (type === 'WMA') {
    const denom = (p * (p + 1)) / 2;
    for (let i = p - 1; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < p; j++) sum += series[i - p + 1 + j].close * (j + 1);
      out[i] = sum / denom;
    }
    return out;
  }
  // SMA
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += series[i].close;
    if (i >= p) sum -= series[i - p].close;
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

function computeMainIndicators(series, cfg) {
  const n = series.length;
  const maLines = cfg.mas.map(m => (m.enabled ? calcMaArray(series, m.type, m.period) : null));

  let bb = null;
  if (cfg.bb.enabled) {
    const p = Math.max(2, Math.min(200, Math.round(Number(cfg.bb.period) || 20)));
    const mult = Math.max(0.1, Math.min(10, Number(cfg.bb.mult) || 2));
    const mid = calcMaArray(series, 'SMA', p);
    const upper = new Array(n).fill(null);
    const lower = new Array(n).fill(null);
    for (let i = p - 1; i < n; i++) {
      const m = mid[i];
      if (m == null) continue;
      let sq = 0;
      for (let j = i - p + 1; j <= i; j++) sq += (series[j].close - m) ** 2;
      const sd = Math.sqrt(sq / p);
      upper[i] = m + mult * sd;
      lower[i] = m - mult * sd;
    }
    bb = { upper, mid, lower };
  }

  let atr = null;
  if (cfg.atr.enabled) {
    const p = Math.max(2, Math.min(200, Math.round(Number(cfg.atr.period) || 14)));
    const mult = Math.max(0.1, Math.min(10, Number(cfg.atr.mult) || 2));
    const mid = calcMaArray(series, 'EMA', p);
    const tr = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      const b = series[i];
      if (i === 0) tr[i] = b.high - b.low;
      else {
        const pc = series[i - 1].close;
        tr[i] = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
      }
    }
    const atrArr = new Array(n).fill(null);
    let prevAtr = 0;
    for (let i = 0; i < n; i++) {
      if (i < p) {
        prevAtr += tr[i];
        if (i === p - 1) { prevAtr /= p; atrArr[i] = prevAtr; }
      } else {
        prevAtr = (prevAtr * (p - 1) + tr[i]) / p;
        atrArr[i] = prevAtr;
      }
    }
    const upper = new Array(n).fill(null);
    const lower = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      if (mid[i] != null && atrArr[i] != null) {
        upper[i] = mid[i] + mult * atrArr[i];
        lower[i] = mid[i] - mult * atrArr[i];
      }
    }
    atr = { upper, mid, lower };
  }

  let sar = null;
  if (cfg.sar.enabled && n >= 2) {
    const startAf = Math.max(0.001, Math.min(0.5, Number(cfg.sar.start) || 0.02));
    const stepAf = Math.max(0.001, Math.min(0.5, Number(cfg.sar.step) || 0.02));
    const maxAf = Math.max(startAf, Math.min(1, Number(cfg.sar.max) || 0.2));
    sar = new Array(n).fill(null);
    let bull = series[1].close >= series[0].close;
    let af = startAf;
    let ep = bull ? series[0].high : series[0].low;
    let cur = bull ? series[0].low : series[0].high;
    sar[0] = cur;
    for (let i = 1; i < n; i++) {
      const b = series[i], prev = series[i - 1];
      let next = cur + af * (ep - cur);
      if (bull) {
        if (i >= 2) next = Math.min(next, prev.low, series[i - 2].low);
        else next = Math.min(next, prev.low);
        if (b.low < next) {
          bull = false; next = ep; ep = b.low; af = startAf;
        } else if (b.high > ep) {
          ep = b.high; af = Math.min(maxAf, af + stepAf);
        }
      } else {
        if (i >= 2) next = Math.max(next, prev.high, series[i - 2].high);
        else next = Math.max(next, prev.high);
        if (b.high > next) {
          bull = true; next = ep; ep = b.high; af = startAf;
        } else if (b.low < ep) {
          ep = b.low; af = Math.min(maxAf, af + stepAf);
        }
      }
      cur = next;
      sar[i] = cur;
    }
  }

  return { maLines, bb, atr, sar };
}

const DEFAULT_SUB_CFG = {
  kd: {
    kPeriod: 9, kSmooth: 3, dSmooth: 3,
    showK: true, kColor: '#38bdf8', kWidth: 1.7, kDash: 'solid',
    showD: true, dColor: '#fbbf24', dWidth: 1.7, dDash: 'solid',
    showLevels: true, levelColor: '#475569'
  },
  macd: {
    fast: 12, slow: 26, signal: 9,
    showDif: true, difColor: '#38bdf8', difWidth: 1.6, difDash: 'solid',
    showDea: true, deaColor: '#fbbf24', deaWidth: 1.6, deaDash: 'solid',
    showHist: true, upColor: '#fb7185', downColor: '#34d399'
  },
  rsi: {
    period: 14,
    showLine: true, lineColor: '#f472b6', lineWidth: 1.8, lineDash: 'solid',
    showLevels: true, levelColor: '#475569'
  },
  bias: {
    period: 20,
    showLine: true, lineColor: '#34d399', lineWidth: 1.8, lineDash: 'solid',
    showLevels: true, levelColor: '#475569'
  },
  vol: {
    maPeriod: 5,
    upColor: '#fb7185', downColor: '#34d399',
    showMa: true, maColor: '#fbbf24', maWidth: 1.5, maDash: 'solid'
  }
};

function cloneSubCfg(src) {
  return JSON.parse(JSON.stringify(src));
}

function loadSubCfg() {
  const base = cloneSubCfg(DEFAULT_SUB_CFG);
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_SUB_CFG_KEY));
    if (saved && typeof saved === 'object') {
      for (const k of Object.keys(base)) {
        if (saved[k] && typeof saved[k] === 'object') {
          base[k] = { ...base[k], ...saved[k] };
        }
      }
    }
  } catch {}
  return base;
}

function dashArrayFor(style) {
  if (style === 'dashed') return [6, 4];
  if (style === 'dotted') return [2, 3];
  return [];
}

function computeCustomSubSeries(series, subType, cfg) {
  const n = series.length;
  if (subType === 'kd') {
    const kp = Math.max(2, Math.min(200, Math.round(Number(cfg.kPeriod) || 9)));
    const ks = Math.max(1, Math.min(50, Math.round(Number(cfg.kSmooth) || 3)));
    const ds = Math.max(1, Math.min(50, Math.round(Number(cfg.dSmooth) || 3)));
    const kArr = new Array(n).fill(null);
    const dArr = new Array(n).fill(null);
    let prevK = 50, prevD = 50;
    for (let i = 0; i < n; i++) {
      if (i < kp - 1) continue;
      let hi = -Infinity, lo = Infinity;
      for (let j = i - kp + 1; j <= i; j++) {
        const b = series[j];
        if (b.high > hi) hi = b.high;
        if (b.low < lo) lo = b.low;
      }
      const rsv = hi > lo ? ((series[i].close - lo) / (hi - lo)) * 100 : 50;
      prevK = (prevK * (ks - 1) + rsv) / ks;
      prevD = (prevD * (ds - 1) + prevK) / ds;
      kArr[i] = prevK;
      dArr[i] = prevD;
    }
    return { k: kArr, d: dArr };
  }
  if (subType === 'macd') {
    const fastP = Math.max(2, Math.min(200, Math.round(Number(cfg.fast) || 12)));
    const slowP = Math.max(fastP + 1, Math.min(250, Math.round(Number(cfg.slow) || 26)));
    const sigP = Math.max(2, Math.min(100, Math.round(Number(cfg.signal) || 9)));
    const kF = 2 / (fastP + 1), kS = 2 / (slowP + 1), kSig = 2 / (sigP + 1);
    const dif = new Array(n).fill(null);
    const dea = new Array(n).fill(null);
    const hist = new Array(n).fill(null);
    let emaF = null, emaS = null, emaSig = null;
    for (let i = 0; i < n; i++) {
      const c = series[i].close;
      emaF = emaF == null ? c : c * kF + emaF * (1 - kF);
      emaS = emaS == null ? c : c * kS + emaS * (1 - kS);
      if (i >= slowP - 1) {
        const dv = emaF - emaS;
        dif[i] = dv;
        emaSig = emaSig == null ? dv : dv * kSig + emaSig * (1 - kSig);
        dea[i] = emaSig;
        hist[i] = dv - emaSig;
      }
    }
    return { dif, dea, hist };
  }
  if (subType === 'rsi') {
    const p = Math.max(2, Math.min(200, Math.round(Number(cfg.period) || 14)));
    const rsi = new Array(n).fill(null);
    let avgG = 0, avgL = 0;
    for (let i = 1; i < n; i++) {
      const ch = series[i].close - series[i - 1].close;
      const g = Math.max(0, ch), l = Math.max(0, -ch);
      if (i <= p) {
        avgG += g; avgL += l;
        if (i === p) {
          avgG /= p; avgL /= p;
          rsi[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
        }
      } else {
        avgG = (avgG * (p - 1) + g) / p;
        avgL = (avgL * (p - 1) + l) / p;
        rsi[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
      }
    }
    return { rsi };
  }
  if (subType === 'bias') {
    const p = Math.max(2, Math.min(200, Math.round(Number(cfg.period) || 20)));
    const bias = new Array(n).fill(null);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const c = series[i].close;
      sum += c;
      if (i >= p) sum -= series[i - p].close;
      if (i >= p - 1) {
        const ma = sum / p;
        if (ma > 0) bias[i] = ((c - ma) / ma) * 100;
      }
    }
    return { bias };
  }
  // volume + MA
  const mp = Math.max(2, Math.min(200, Math.round(Number(cfg.maPeriod) || 5)));
  const ma = new Array(n).fill(null);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = series[i].volumeLots || 0;
    sum += v;
    if (i >= mp) sum -= (series[i - mp].volumeLots || 0);
    if (i >= mp - 1) ma[i] = sum / mp;
  }
  return { ma };
}

// 20 curated colors in a 4x5 palette popup
const DRAW_COLORS_20 = [
  '#38bdf8', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7',
  '#ec4899', '#f43f5e', '#ef4444', '#f97316', '#f59e0b',
  '#eab308', '#facc15', '#84cc16', '#22c55e', '#10b981',
  '#14b8a6', '#06b6d4', '#e2e8f0', '#94a3b8', '#ffffff'
];

const FONT_SIZES = [12, 14, 16, 20, 24, 32, 40];
const LINE_WIDTHS = [1, 2, 3, 4, 6];

const TOOL_GROUPS = [
  {
    id: 'lines',
    icon: '╱',
    label: '線與通道',
    tools: [
      { id: 'trendline', name: '趨勢線', pts: 2 },
      { id: 'ray', name: '射線', pts: 2 },
      { id: 'infoline', name: '資訊線 (價差/震幅/天數)', pts: 2 },
      { id: 'extended', name: '延長線', pts: 2 },
      { id: 'hline', name: '水平線', pts: 1 },
      { id: 'hray', name: '水平射線', pts: 1 },
      { id: 'vline', name: '垂直線', pts: 1 },
      { id: 'cross', name: '固定十字線', pts: 1 },
      { id: 'channel', name: '平行通道', pts: 3 },
      { id: 'regression', name: '迴歸趨勢 (分析通道)', pts: 2 }
    ]
  },
  {
    id: 'brush',
    icon: '✎',
    label: '筆刷與箭頭',
    tools: [
      { id: 'brush', name: '筆刷', pts: 0 },
      { id: 'highlighter', name: '螢光筆', pts: 0 },
      { id: 'arrow', name: '箭頭線', pts: 2 },
      { id: 'arrowmark', name: '粗箭頭標記', pts: 2 },
      { id: 'arrowup', name: '上箭頭標示', pts: 1 },
      { id: 'arrowdown', name: '下箭頭標示', pts: 1 }
    ]
  },
  {
    id: 'shapes',
    icon: '▭',
    label: '形狀',
    tools: [
      { id: 'rect', name: '矩形', pts: 2 },
      { id: 'circle', name: '圓', pts: 2 },
      { id: 'ellipse', name: '橢圓', pts: 2 },
      { id: 'polyline', name: '折線 (雙擊結束)', pts: -1 },
      { id: 'triangle', name: '三角形', pts: 3 }
    ]
  },
  {
    id: 'text',
    icon: 'T',
    label: '文字與筆記',
    tools: [
      { id: 'text', name: '文字 (直接點圖輸入)', pts: 1 },
      { id: 'pricenote', name: '價格筆記 (帶拉線)', pts: 1 }
    ]
  }
];

const TOOL_META = {
  measure: { id: 'measure', name: '測量尺', pts: 2 }
};
for (const g of TOOL_GROUPS) {
  for (const t of g.tools) TOOL_META[t.id] = t;
}

const TIMEFRAMES = [
  { id: '15m', label: '15分' },
  { id: '30m', label: '30分' },
  { id: '60m', label: '60分' },
  { id: '1d', label: '日' },
  { id: '1w', label: '週' },
  { id: '1M', label: '月' }
];

const QUICK_RANGES = [
  { id: '1m', label: '1月', days: 31 },
  { id: '3m', label: '3月', days: 92 },
  { id: '6m', label: '6月', days: 183 },
  { id: 'ytd', label: 'YTD', days: 0 },
  { id: '1y', label: '1年', days: 366 },
  { id: '2y', label: '2年', days: 731 },
  { id: '5y', label: '5年', days: 1826 },
  { id: 'all', label: '全部', days: 99999 }
];

const TF_SERIES_CACHE = new Map();

function loadDrawings(key) {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_DRAW_PREFIX + key));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function saveDrawings(key, list) {
  try {
    localStorage.setItem(STORAGE_DRAW_PREFIX + key, JSON.stringify(list));
  } catch {}
}

function loadMainRatio() {
  const n = Number(localStorage.getItem(STORAGE_SPLIT_KEY));
  return Number.isFinite(n) && n >= 0.45 && n <= 0.85 ? n : 0.7;
}

function loadShowSubPane() {
  return localStorage.getItem(STORAGE_SHOW_SUB_KEY) !== '0';
}

function formatPrice(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2);
}

function calcBarStats(series, idx) {
  const b = series[idx];
  if (!b) return null;
  const prev = idx > 0 ? series[idx - 1] : null;
  const ref = prev ? prev.close : b.open;
  const diff = b.close - ref;
  const diffPct = ref > 0 ? (diff / ref) * 100 : 0;
  const ampPct = ref > 0 ? (((b.high ?? b.close) - (b.low ?? b.close)) / ref) * 100 : 0;
  return { ...b, prevClose: ref, diff, diffPct, ampPct };
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function daysBetweenDates(dateA, dateB) {
  const d1 = new Date(`${String(dateA).slice(0, 10)}T00:00:00Z`);
  const d2 = new Date(`${String(dateB).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return null;
  return Math.abs(Math.round((d2 - d1) / 86400000));
}

function computeLinearRegression(series, idxA, idxB) {
  const i0 = Math.max(0, Math.min(idxA, idxB));
  const i1 = Math.min(series.length - 1, Math.max(idxA, idxB));
  const n = i1 - i0 + 1;
  if (n < 2) return null;
  let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = series[i0 + i].close;
    sumX += i; sumY += y; sumXY += i * y; sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;
  let sumSqErr = 0, sumYY = 0;
  const meanY = sumY / n;
  for (let i = 0; i < n; i++) {
    const y = series[i0 + i].close;
    const pred = intercept + slope * i;
    sumSqErr += (y - pred) ** 2;
    sumYY += (y - meanY) ** 2;
  }
  const stdDev = Math.sqrt(sumSqErr / n);
  const r2 = sumYY > 0 ? Math.max(0, 1 - sumSqErr / sumYY) : 0;
  return { i0, i1, n, midStart: intercept, midEnd: intercept + slope * (n - 1), band: stdDev * 2, r2 };
}

function isTextType(type) {
  return type === 'text' || type === 'note' || type === 'pricenote';
}

export function mountTradingViewWorkbench(container, stockPayload, opts = {}) {
  if (!container || !stockPayload?.security) return;

  const sec = stockPayload.security;
  const code = sec.code;

  let tf = '1d';
  let series = (stockPayload.technical?.series || []).slice();
  TF_SERIES_CACHE.set(`${code}_1d`, { series, notice: null });

  let mainCfg = loadMainCfg();
  let mainCalcCache = { key: '', data: null };
  let subType = 'kd';
  let subCfg = loadSubCfg();
  let subCalcCache = { key: '', data: null };
  let activeTool = 'cursor';
  let activeColor = DRAW_COLORS_20[0];
  let openFlyoutId = null;
  let colorPaletteOpen = false;
  const isMobileViewport = () => window.innerWidth <= 768;
  let isFullscreen = Boolean(opts.startFullscreen || (opts.autoMobileFullscreen && isMobileViewport()));
  let isLandscapeSim = false;
  let toolsOpenMobile = false;
  let mainRatio = loadMainRatio();
  let showSubPane = loadShowSubPane();

  let scaleMode = 'normal';
  let autoScale = true;
  let invertScale = false;
  let axisSide = 'right';
  let magnetOn = false;
  let hideDrawings = false;
  let lockDrawings = false;
  let manualPriceBounds = null;

  let visibleCount = Math.min(90, Math.max(20, series.length));
  let viewEnd = series.length + 6;
  let hoverIdx = null;
  let hoverY = null;
  let hoverPane = 'main';
  let pinnedIdx = null;

  let drawKey = `${code}_${tf}`;
  let drawings = loadDrawings(drawKey);
  let selectedDrawingIdx = null;
  let redoStack = [];
  let draftPts = [];
  let isBrushing = false;
  let isPanning = false;
  let isScalingY = false;
  let scaleDragStartY = 0;
  let scaleDragStartBounds = null;
  let panStartX = 0;
  let panStartY = 0;
  let panStartEnd = 0;
  let panStartBounds = null;
  let panVerticalActive = false;
  let panMoved = false;

  // Interactive dragging of selected drawing OR its anchor handles!
  let dragDrawMode = null; // null | 'handle' | 'move'
  let dragDrawIdx = null;
  let dragHandleIdx = -1;
  let dragStartDataPt = null;
  let dragOrigPoints = null;

  // Inline text editor state
  let activeEditorInfo = null; // { mode: 'create'|'edit', type, pt, idx }

  const getAxisW = () => isMobileViewport() ? 74 : 90;
  let AXIS_W = getAxisW();
  const OUTER_PAD = 12;
  const MAIN_PAD_T = 16;
  let MAIN_PAD_B = showSubPane ? 14 : (isMobileViewport() ? 24 : 30);
  let SUB_PAD_B = isMobileViewport() ? 24 : 30;
  const SUB_PAD_T = 12;

  let chartW = 800;
  let mainH = 350;
  let subH = 140;
  let lastRawBounds = { minP: 0, maxP: 100 };
  let baseRefPrice = 1;

  function getPadL() { return axisSide === 'left' ? AXIS_W : OUTER_PAD; }
  function getPadR() { return axisSide === 'right' ? AXIS_W : OUTER_PAD; }
  function getAxisX() { return axisSide === 'left' ? 0 : chartW - AXIS_W; }

  function getFuturePad() {
    if (tf === '1d') return 252;
    if (tf === '1w') return 52;
    if (tf === '1M') return 12;
    return 250;
  }

  function getMaxEnd() {
    return series.length + getFuturePad();
  }

  function formatFutureDate(globalIdx) {
    if (globalIdx >= 0 && globalIdx < series.length) return String(series[globalIdx].date);
    if (!series.length) return '';
    const last = series[series.length - 1].date;
    const offsetBars = globalIdx - (series.length - 1);
    const base = new Date(`${String(last).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(base.getTime())) return '';
    if (tf === '1M') { base.setUTCMonth(base.getUTCMonth() + offsetBars); return base.toISOString().slice(0, 7); }
    if (tf === '1w') { base.setUTCDate(base.getUTCDate() + offsetBars * 7); return base.toISOString().slice(0, 10); }
    if (tf.endsWith('m')) {
      const mins = Number(tf.replace('m', '')) || 15;
      base.setUTCMinutes(base.getUTCMinutes() + offsetBars * mins);
      return base.toISOString().slice(5, 16).replace('T', ' ');
    }
    base.setUTCDate(base.getUTCDate() + Math.round(offsetBars * 1.4));
    return base.toISOString().slice(0, 10);
  }

  container.innerHTML = `
    <div class="tv-workbench" id="tv-wb-root">
      <!-- Top Bar -->
      <div class="tv-topbar">
        <div class="tv-tb-left">
          <div class="tv-symbol-wrap" id="tv-symbol-wrap">
            <button type="button" class="tv-symbol tv-symbol-btn" id="tv-symbol-btn" title="點擊切換股票／ETF（可輸入代號或名稱）">
              <span>${esc(code)} ${esc(sec.name)}</span>
              <span class="tv-sym-caret">▾</span>
            </button>
            <div class="tv-symbol-pop hidden" id="tv-symbol-pop">
              <div class="tv-symbol-pop-title">切換標的（輸入代號或名稱）</div>
              <div id="tv-symbol-ac"></div>
            </div>
          </div>
          <div class="tv-tf-group">
            ${TIMEFRAMES.map(t => `<button type="button" class="tv-tf-btn ${t.id === tf ? 'active' : ''}" data-tf="${t.id}">${t.label}</button>`).join('')}
          </div>
          <span id="tv-notice" class="tv-notice"></span>
        </div>
        <div class="tv-tb-right">
          <span class="tv-hint">點畫線可拖曳移動／拉端點重繪｜右鍵開設定</span>
          <button type="button" class="ghost-btn sm tv-mobile-only-btn" id="tv-mobile-tools-btn" title="展開／收合畫線工具">✎ 畫線</button>
          <button type="button" class="ghost-btn sm" id="tv-undo-top">↶ 復原</button>
          <button type="button" class="ghost-btn sm" id="tv-redo-top">↷ 重做</button>
          <button type="button" class="btn sm tv-sub-add-btn ${showSubPane ? 'hidden' : ''}" id="tv-add-sub-btn" title="新增下方副圖指標（KD / MACD / RSI / 成交量）">＋ 副圖指標</button>
          <button type="button" class="ghost-btn sm" id="tv-reset-btn" title="重設價格座標 (Alt+R)">重設視角</button>
          <button type="button" class="ghost-btn sm hidden" id="tv-rotate-btn" title="切換橫向全螢幕檢視">↻ 橫向</button>
          <button type="button" class="btn sm" id="tv-fs-btn">⛶ 全螢幕</button>
        </div>
      </div>

      <!-- Live OHLC Status Bar -->
      <div class="tv-ohlc-bar" id="tv-ohlc-bar"></div>

      <!-- Main Body -->
      <div class="tv-body">
        <div class="tv-left-tools" id="tv-left-tools">
          <button type="button" class="tv-tool-btn active" data-tool="cursor" title="十字游標 / 選取移動畫線">✛</button>
          ${TOOL_GROUPS.map(g => `
            <div class="tv-tool-group-wrap" data-group="${g.id}">
              <button type="button" class="tv-tool-btn tv-group-trigger" data-group-btn="${g.id}" title="${g.label}">
                <span class="tv-tool-glyph">${g.icon}</span><span class="tv-caret">▶</span>
              </button>
              <div class="tv-flyout hidden" data-flyout="${g.id}">
                <div class="tv-flyout-title">${g.label}</div>
                ${g.tools.map(t => `<button type="button" class="tv-flyout-item" data-tool="${t.id}">${esc(t.name)}</button>`).join('')}
              </div>
            </div>
          `).join('')}
          <button type="button" class="tv-tool-btn" data-tool="measure" title="測量尺">📏</button>
          <div class="tv-tool-sep"></div>
          <button type="button" class="tv-tool-btn" id="tv-magnet-btn" title="磁鐵模式：吸附 K 棒開高低收">🧲</button>
          <button type="button" class="tv-tool-btn" id="tv-lock-btn" title="鎖定繪圖">🔓</button>
          <button type="button" class="tv-tool-btn" id="tv-eye-btn" title="隱藏／顯示所有繪圖">👁</button>
          <div class="tv-tool-sep"></div>

          <!-- Single Color Picker Button -> 20-Color Grid Popup -->
          <div class="tv-tool-group-wrap">
            <button type="button" class="tv-color-picker-btn" id="tv-color-btn" title="切換畫線顏色（20 色）">
              <span class="tv-color-preview" id="tv-color-preview" style="background:${activeColor};"></span>
              <span class="tv-caret">▶</span>
            </button>
            <div class="tv-color-popup hidden" id="tv-color-popup">
              <div class="tv-flyout-title">選擇顏色（20 色）</div>
              <div class="tv-color-grid-20">
                ${DRAW_COLORS_20.map(c => `<button type="button" class="tv-swatch ${c === activeColor ? 'active' : ''}" data-color="${c}" style="background:${c};" title="${c}"></button>`).join('')}
              </div>
            </div>
          </div>

          <div class="tv-tool-sep"></div>
          <button type="button" class="tv-tool-btn" id="tv-del-sel-btn" title="刪除已選取繪圖 (Del)">✂</button>
          <button type="button" class="tv-tool-btn" id="tv-clear-btn" title="清除本圖全部畫線" style="color:#fda4af;">🗑</button>
        </div>

        <!-- Chart Panes -->
        <div class="tv-chart-col" id="tv-chart-col">
          <div class="tv-pane tv-main-pane" id="tv-main-pane">
            <div class="tv-pane-legend tv-pane-header" id="tv-main-legend">
              <button type="button" class="tv-main-cfg-btn" id="tv-main-cfg-btn" title="設定主圖指標（均線 / 布林通道 / ATR通道 / SAR）">⚙ 主圖指標</button>
              <span id="tv-main-ind-vals" class="tv-ind-vals"></span>
            </div>

            <div class="tv-canvas-stage" id="tv-main-stage">
              <!-- Floating Selected-Drawing Property Toolbar (TradingView style!) -->
              <div id="tv-float-props" class="tv-float-props hidden">
                <button type="button" id="tv-fp-color-btn" class="tv-fp-btn" title="更改顏色">
                  <span id="tv-fp-color-dot" style="display:inline-block;width:14px;height:14px;border-radius:3px;border:1px solid #fff;"></span>
                </button>
                <select id="tv-fp-width" class="tv-fp-sel" title="線條粗細">
                  ${LINE_WIDTHS.map(w => `<option value="${w}">${w}px</option>`).join('')}
                </select>
                <button type="button" id="tv-fp-dash" class="tv-fp-btn" title="實線 / 虛線切換">─</button>
                <select id="tv-fp-fontsize" class="tv-fp-sel hidden" title="字體大小">
                  ${FONT_SIZES.map(sz => `<option value="${sz}">${sz}px</option>`).join('')}
                </select>
                <button type="button" id="tv-fp-bold" class="tv-fp-btn hidden" title="粗體切換"><strong>B</strong></button>
                <button type="button" id="tv-fp-bg" class="tv-fp-btn hidden" title="文字黃底標記開關">底色</button>
                <button type="button" id="tv-fp-edit" class="tv-fp-btn hidden" title="編輯文字">✎</button>
                <button type="button" id="tv-fp-del" class="tv-fp-btn" style="color:#fda4af;" title="刪除此繪圖 (Del)">🗑</button>
              </div>

              <!-- Inline Editable Text Box Overlay (Click blank space to add/edit directly on chart!) -->
              <div id="tv-inline-editor" class="tv-inline-editor hidden">
                <input type="text" id="tv-inline-input" class="tv-inline-input" placeholder="輸入文字後按 Enter 確定" />
                <button type="button" id="tv-inline-ok" class="btn sm">確定</button>
              </div>

              <div id="tv-active-tool-pill" class="tv-active-tool-pill hidden"></div>
              <canvas id="tv-main-canvas"></canvas>

              <!-- Drawing Right-Click Context Menu -->
              <div id="tv-draw-menu" class="tv-scale-menu hidden" style="min-width:175px;">
                <button type="button" class="tv-sm-item" id="tv-dm-edit" style="display:none;"><span>✎ 編輯文字</span></button>
                <button type="button" class="tv-sm-item" id="tv-dm-color"><span>🎨 更改顏色（20 色）</span></button>
                <button type="button" class="tv-sm-item" id="tv-dm-style"><span>⚙ 調整粗細／字體大小</span></button>
                <div class="tv-sm-sep"></div>
                <button type="button" class="tv-sm-item" id="tv-dm-delete" style="color:#fda4af;"><span>🗑 刪除此繪圖</span><kbd>Del</kbd></button>
                <button type="button" class="tv-sm-item" id="tv-dm-cancel"><span>取消選取</span></button>
              </div>

              <!-- Compact Candle Detail Card (Top-Left, auto-dismisses on mouseleave or blank click) -->
              <div id="tv-candle-card" class="tv-candle-card hidden"></div>
            </div>
          </div>

          <div class="tv-splitter ${showSubPane ? '' : 'hidden'}" id="tv-splitter" title="上下拖曳調整 K 線與指標窗格高矮">
            <span class="tv-splitter-grip">⋯</span>
          </div>

          <div class="tv-pane tv-sub-pane ${showSubPane ? '' : 'hidden'}" id="tv-sub-pane">
            <div class="tv-pane-legend tv-pane-header tv-sub-legend-bar" id="tv-sub-legend">
              <div class="tv-sub-legend-left">
                <span class="tv-legend-title">副圖：</span>
                <select id="tv-sub-sel" class="tv-inline-select">
                  <option value="kd" ${subType === 'kd' ? 'selected' : ''}>KD (${subCfg.kd.kPeriod}, ${subCfg.kd.kSmooth}, ${subCfg.kd.dSmooth})</option>
                  <option value="macd" ${subType === 'macd' ? 'selected' : ''}>MACD (${subCfg.macd.fast}, ${subCfg.macd.slow}, ${subCfg.macd.signal})</option>
                  <option value="rsi" ${subType === 'rsi' ? 'selected' : ''}>RSI (${subCfg.rsi.period})</option>
                  <option value="bias" ${subType === 'bias' ? 'selected' : ''}>乖離率 BIAS (${subCfg.bias.period})</option>
                  <option value="vol" ${subType === 'vol' ? 'selected' : ''}>成交量 (MA${subCfg.vol.maPeriod})</option>
                </select>
                <button type="button" id="tv-sub-cfg-btn" class="tv-sub-cfg-btn" title="調整副圖指標參數與樣式">⚙</button>
                <span id="tv-sub-ind-vals" class="tv-ind-vals"></span>
              </div>
              <button type="button" id="tv-sub-close-btn" class="tv-sub-close-btn" title="關閉／刪除副圖（只留 K 線圖）">✕</button>
            </div>
            <div class="tv-canvas-stage" id="tv-sub-stage">
              <canvas id="tv-sub-canvas"></canvas>
            </div>
          </div>
        </div>
      </div>

      <!-- Bottom Quick Range Bar + UTC+8 Clock + Bottom-Right Gear (TradingView Footer!) -->
      <div class="tv-footer">
        <div class="tv-range-group">
          ${QUICK_RANGES.map(r => `<button type="button" class="tv-range-btn" data-range="${r.id}">${r.label}</button>`).join('')}
          <span class="tv-zoom-group" title="單手縮放 K 線">
            <button type="button" class="tv-range-btn tv-zoom-btn" id="tv-zoom-out-btn" title="縮小（顯示更多根）">−</button>
            <button type="button" class="tv-range-btn tv-zoom-btn" id="tv-zoom-in-btn" title="放大（顯示更細）">＋</button>
          </span>
        </div>
        <div class="tv-footer-right">
          <span id="tv-scale-badge" class="tv-scale-badge">常規</span>
          <span id="tv-clock" class="tv-clock"></span>
          <div class="tv-gear-wrap">
            <button type="button" id="tv-scale-gear-btn" class="tv-gear-btn" title="價格座標設定（百分比/對數/基準100/翻轉/移至左側）">⚙</button>
            <div id="tv-scale-menu" class="tv-scale-menu tv-scale-menu-up hidden">
              <button type="button" class="tv-sm-item" data-sm-act="reset"><span>重設價格座標</span><kbd>Alt+R</kbd></button>
              <div class="tv-sm-sep"></div>
              <button type="button" class="tv-sm-item" data-sm-act="auto"><span class="tv-sm-chk" id="chk-auto">✓</span><span>自動（調整數據適於螢幕）</span></button>
              <button type="button" class="tv-sm-item" data-sm-act="invert"><span class="tv-sm-chk" id="chk-invert"></span><span>翻轉刻度</span><kbd>Alt+I</kbd></button>
              <div class="tv-sm-sep"></div>
              <button type="button" class="tv-sm-item" data-sm-mode="normal"><span class="tv-sm-chk" id="chk-normal">✓</span><span>常規</span></button>
              <button type="button" class="tv-sm-item" data-sm-mode="percent"><span class="tv-sm-chk" id="chk-percent"></span><span>百分比</span><kbd>Alt+P</kbd></button>
              <button type="button" class="tv-sm-item" data-sm-mode="index100"><span class="tv-sm-chk" id="chk-index100"></span><span>基準 100</span></button>
              <button type="button" class="tv-sm-item" data-sm-mode="log"><span class="tv-sm-chk" id="chk-log"></span><span>對數</span><kbd>Alt+L</kbd></button>
              <div class="tv-sm-sep"></div>
              <button type="button" class="tv-sm-item" data-sm-act="axis-side"><span id="lbl-axis-side">將刻度移至左側</span></button>
            </div>
          </div>
        </div>
      </div>
      <!-- Unified Main-Indicator Settings Modal (均線 / 布林通道 / ATR通道 / SAR) -->
      <div id="tv-main-ind-modal" class="tv-ind-modal-overlay hidden">
        <div class="tv-ind-modal tv-main-ind-modal" role="dialog" aria-modal="true">
          <div class="tv-ind-modal-head">
            <strong>主圖指標設定</strong>
            <button type="button" id="tv-mim-close" class="tv-im-close-btn" aria-label="關閉">✕</button>
          </div>
          <div class="tv-ind-modal-tabs">
            <button type="button" class="tv-mim-tab active" data-mim-tab="ma">均線</button>
            <button type="button" class="tv-mim-tab" data-mim-tab="bb">布林通道</button>
            <button type="button" class="tv-mim-tab" data-mim-tab="atr">ATR 通道</button>
            <button type="button" class="tv-mim-tab" data-mim-tab="sar">SAR</button>
          </div>
          <div id="tv-mim-body" class="tv-ind-modal-body"></div>
          <div class="tv-ind-modal-foot">
            <button type="button" id="tv-mim-reset" class="ghost-btn sm">預設值</button>
            <div style="display:flex;gap:8px;">
              <button type="button" id="tv-mim-cancel" class="ghost-btn sm">取消</button>
              <button type="button" id="tv-mim-ok" class="btn sm">確認</button>
            </div>
          </div>
        </div>
      </div>

      <!-- TradingView-style Sub-Indicator Settings Modal (輸入 / 樣式) -->
      <div id="tv-ind-modal" class="tv-ind-modal-overlay hidden">
        <div class="tv-ind-modal" role="dialog" aria-modal="true">
          <div class="tv-ind-modal-head">
            <strong id="tv-im-title">指標設定</strong>
            <button type="button" id="tv-im-close" class="tv-im-close-btn" aria-label="關閉">✕</button>
          </div>
          <div class="tv-ind-modal-tabs">
            <button type="button" class="tv-im-tab active" data-im-tab="inputs">輸入</button>
            <button type="button" class="tv-im-tab" data-im-tab="style">樣式</button>
          </div>
          <div id="tv-im-body" class="tv-ind-modal-body"></div>
          <div class="tv-ind-modal-foot">
            <button type="button" id="tv-im-reset" class="ghost-btn sm">預設值</button>
            <div style="display:flex;gap:8px;">
              <button type="button" id="tv-im-cancel" class="ghost-btn sm">取消</button>
              <button type="button" id="tv-im-ok" class="btn sm">確認</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const root = container.querySelector('#tv-wb-root');
  const chartCol = container.querySelector('#tv-chart-col');
  const mainPane = container.querySelector('#tv-main-pane');
  const subPane = container.querySelector('#tv-sub-pane');
  const mainCanvas = container.querySelector('#tv-main-canvas');
  const subCanvas = container.querySelector('#tv-sub-canvas');
  const splitter = container.querySelector('#tv-splitter');
  const ohlcBar = container.querySelector('#tv-ohlc-bar');
  const mainIndVals = container.querySelector('#tv-main-ind-vals');
  const subIndVals = container.querySelector('#tv-sub-ind-vals');
  const noticeEl = container.querySelector('#tv-notice');
  const candleCard = container.querySelector('#tv-candle-card');
  const activeToolPill = container.querySelector('#tv-active-tool-pill');
  const scaleMenu = container.querySelector('#tv-scale-menu');
  const drawMenu = container.querySelector('#tv-draw-menu');
  const colorPopup = container.querySelector('#tv-color-popup');
  const colorPreview = container.querySelector('#tv-color-preview');
  const scaleBadge = container.querySelector('#tv-scale-badge');
  const clockEl = container.querySelector('#tv-clock');
  const mainLegend = container.querySelector('#tv-main-legend');
  const subLegend = container.querySelector('#tv-sub-legend');
  const floatProps = container.querySelector('#tv-float-props');
  const inlineEditor = container.querySelector('#tv-inline-editor');
  const inlineInput = container.querySelector('#tv-inline-input');

  function updateClock() {
    if (!document.body.contains(clockEl)) return;
    clockEl.textContent = `${new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 19)} UTC+8`;
  }
  updateClock();
  const clockTimer = setInterval(() => {
    if (!document.body.contains(root)) { clearInterval(clockTimer); return; }
    updateClock();
  }, 1000);

  function getViewRange() {
    const n = series.length;
    if (n === 0) return { start: 0, end: 0, len: 0 };
    const maxTotal = getMaxEnd();
    const cnt = Math.max(15, Math.min(maxTotal, Math.round(visibleCount)));
    const end = Math.max(cnt, Math.min(maxTotal, Math.round(viewEnd)));
    return { start: end - cnt, end, len: cnt };
  }

  function getCanvasPoint(cv, clientX, clientY) {
    const rect = cv.getBoundingClientRect();
    if (isLandscapeSim) {
      return { x: clientY - rect.top, y: rect.right - clientX };
    }
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  function layoutSizes() {
    const mob = isMobileViewport();
    AXIS_W = mob ? 74 : 90;
    MAIN_PAD_B = showSubPane ? 14 : (mob ? 24 : 30);
    SUB_PAD_B = mob ? 24 : 30;
    const colH = Math.floor(chartCol.clientHeight || 0);
    let totalH;
    if (isFullscreen && colH > 120) {
      totalH = colH;
    } else if (isFullscreen) {
      const viewH = isLandscapeSim ? window.innerWidth : window.innerHeight;
      totalH = Math.max(200, viewH - (isLandscapeSim ? 120 : 190));
    } else {
      totalH = 520;
    }
    const mainHdrH = Math.max(28, mainLegend.offsetHeight || 30);
    const subHdrH = showSubPane ? Math.max(28, subLegend.offsetHeight || 30) : 0;

    if (!showSubPane) {
      const paneH = Math.max(180, totalH);
      mainH = Math.max(120, paneH - mainHdrH);
      subH = 0;
      mainPane.style.height = `${paneH}px`;
      subPane.style.height = '0px';
    } else {
      const availPaneH = Math.max(190, totalH - 8);
      const subPaneH = Math.max(isLandscapeSim ? 84 : 112, Math.round(availPaneH * (1 - mainRatio)));
      const mainPaneH = Math.max(120, availPaneH - subPaneH);
      mainH = Math.max(84, mainPaneH - mainHdrH);
      subH = Math.max(54, subPaneH - subHdrH);
      mainPane.style.height = `${mainPaneH}px`;
      subPane.style.height = `${subPaneH}px`;
    }
    chartW = Math.max(260, Math.floor(chartCol.clientWidth || 780));
    candleCard.style.left = `${axisSide === 'left' ? AXIS_W + 8 : 10}px`;

    const dpr = window.devicePixelRatio || 1;
    const pairs = showSubPane ? [[mainCanvas, mainH], [subCanvas, subH]] : [[mainCanvas, mainH]];
    for (const [cv, h] of pairs) {
      cv.width = Math.round(chartW * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${chartW}px`;
      cv.style.height = `${h}px`;
      cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function transformPrice(p) {
    if (scaleMode === 'log') return Math.log(Math.max(1e-4, p));
    if (scaleMode === 'percent') return baseRefPrice > 0 ? ((p / baseRefPrice) - 1) * 100 : 0;
    if (scaleMode === 'index100') return baseRefPrice > 0 ? (p / baseRefPrice) * 100 : 100;
    return p;
  }

  function inverseTransform(tv) {
    if (scaleMode === 'log') return Math.exp(tv);
    if (scaleMode === 'percent') return baseRefPrice * (1 + tv / 100);
    if (scaleMode === 'index100') return baseRefPrice * (tv / 100);
    return tv;
  }

  function formatAxisLabel(rawPrice) {
    if (scaleMode === 'percent') {
      const pct = baseRefPrice > 0 ? ((rawPrice / baseRefPrice) - 1) * 100 : 0;
      return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
    }
    if (scaleMode === 'index100') {
      return (baseRefPrice > 0 ? (rawPrice / baseRefPrice) * 100 : 100).toFixed(1);
    }
    return formatPrice(rawPrice);
  }

  function xForIdx(globalIdx, rng) {
    const plotW = chartW - getPadL() - getPadR();
    return getPadL() + (globalIdx - rng.start + 0.5) * (plotW / Math.max(1, rng.len));
  }

  function idxForX(x, rng) {
    const plotW = chartW - getPadL() - getPadR();
    const local = Math.floor((x - getPadL()) / (plotW / Math.max(1, rng.len)));
    return Math.max(0, Math.min(getMaxEnd() - 1, rng.start + local));
  }

  function yForPrice(p) {
    const minT = transformPrice(lastRawBounds.minP);
    const maxT = transformPrice(lastRawBounds.maxP);
    const plotH = mainH - MAIN_PAD_T - MAIN_PAD_B;
    let frac = (transformPrice(p) - minT) / Math.max(1e-6, maxT - minT);
    if (invertScale) frac = 1 - frac;
    return MAIN_PAD_T + plotH - frac * plotH;
  }

  function priceForY(y) {
    const minT = transformPrice(lastRawBounds.minP);
    const maxT = transformPrice(lastRawBounds.maxP);
    const plotH = mainH - MAIN_PAD_T - MAIN_PAD_B;
    let frac = 1 - (y - MAIN_PAD_T) / Math.max(1, plotH);
    if (invertScale) frac = 1 - frac;
    return inverseTransform(minT + frac * (maxT - minT));
  }

  function isOnPriceAxis(x) {
    return axisSide === 'right' ? x >= chartW - AXIS_W : x <= AXIS_W;
  }

  function findIdxByDate(dateStr) {
    if (!series.length) return 0;
    const exact = series.findIndex(b => b.date === dateStr);
    if (exact >= 0) return exact;
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i].date <= dateStr) return i;
    }
    return 0;
  }

  function pointToPixel(pt, rng) {
    if (!pt) return null;
    const idx = pt.date != null && pt.idx == null
      ? findIdxByDate(pt.date)
      : (pt.idx != null ? pt.idx : findIdxByDate(pt.date));
    return { x: xForIdx(idx, rng), y: yForPrice(pt.price), idx, price: pt.price };
  }

  function pixelToDataPoint(x, y, rng) {
    const idx = idxForX(x, rng);
    const clampedY = Math.max(MAIN_PAD_T, Math.min(mainH - MAIN_PAD_B, y));
    let price = priceForY(clampedY);
    if (magnetOn && series[idx]) {
      const b = series[idx];
      const candidates = [b.open, b.high, b.low, b.close].filter(v => v != null && Number.isFinite(v));
      let best = price, bestDist = Infinity;
      for (const c of candidates) {
        const d = Math.abs(yForPrice(c) - clampedY);
        if (d < bestDist) { bestDist = d; best = c; }
      }
      price = best;
    }
    return {
      date: idx < series.length ? series[idx].date : formatFutureDate(idx),
      idx,
      price: Number(price.toFixed(2))
    };
  }

  function persistDrawings() {
    saveDrawings(drawKey, drawings.filter(d => d.type !== 'measure'));
  }

  function syncFloatProps() {
    if (selectedDrawingIdx == null || !drawings[selectedDrawingIdx]) {
      floatProps.classList.add('hidden');
      return;
    }
    const d = drawings[selectedDrawingIdx];
    root.querySelector('#tv-fp-color-dot').style.background = d.color || activeColor;
    root.querySelector('#tv-fp-width').value = String(d.width || 2);
    root.querySelector('#tv-fp-dash').textContent = d.dashed ? '┄' : '─';
    const isTxt = isTextType(d.type);
    root.querySelector('#tv-fp-fontsize').classList.toggle('hidden', !isTxt);
    root.querySelector('#tv-fp-bold').classList.toggle('hidden', !isTxt);
    root.querySelector('#tv-fp-bg').classList.toggle('hidden', d.type !== 'text');
    root.querySelector('#tv-fp-edit').classList.toggle('hidden', !isTxt);
    if (isTxt) {
      root.querySelector('#tv-fp-fontsize').value = String(d.fontSize || (d.type === 'text' ? 20 : 13));
      root.querySelector('#tv-fp-bold').classList.toggle('active', Boolean(d.bold ?? true));
      root.querySelector('#tv-fp-bg').classList.toggle('active', Boolean(d.showBg ?? true));
    }
    floatProps.classList.remove('hidden');
  }

  function openInlineTextEditor(info, x, y, initialText = '') {
    activeEditorInfo = info;
    inlineInput.value = initialText;
    inlineEditor.style.left = `${Math.max(8, Math.min(chartW - 260, x))}px`;
    inlineEditor.style.top = `${Math.max(36, Math.min(mainH - 52, y - 20))}px`;
    inlineEditor.classList.remove('hidden');
    setTimeout(() => { inlineInput.focus(); inlineInput.select(); }, 20);
  }

  function snapToBarClose(pt) {
    const idx = Math.max(0, Math.min(series.length - 1, Math.round(pt.idx)));
    const bar = series[idx];
    if (bar && Number.isFinite(bar.close)) {
      return { idx, price: bar.close, date: bar.date };
    }
    return pt;
  }

  function ensurePriceNotePoints(d) {
    if (d.type !== 'pricenote' || !Array.isArray(d.points) || !d.points[0]) return d.points || [];
    if (d.points.length < 2 || !d.points[1]) {
      const p0 = d.points[0];
      const span = Math.max(0.5, (lastRawBounds.maxP || p0.price * 1.1) - (lastRawBounds.minP || p0.price * 0.9));
      d.points = [p0, { idx: Math.max(0, p0.idx - 6), price: p0.price + span * 0.14 }];
    }
    return d.points;
  }

  function getPriceNoteBoxRect(d, p1) {
    const p0 = d.points[0];
    const fSz = d.fontSize || 12.5;
    const msg = `${formatPrice(p0.price)}${d.text && d.text !== '觀察價位' ? '｜' + d.text : ''}`;
    const tempCtx = mainCanvas.getContext('2d');
    tempCtx.font = `700 ${fSz}px "Microsoft JhengHei", Consolas, sans-serif`;
    const tw = tempCtx.measureText(msg).width + 16;
    const th = fSz + 10;
    return { x: p1.x - tw / 2, y: p1.y - th / 2, w: tw, h: th, msg, fSz };
  }

  function commitInlineTextEditor() {
    if (!activeEditorInfo) return;
    const rawText = inlineInput.value.trim();
    const info = activeEditorInfo;
    activeEditorInfo = null;
    inlineEditor.classList.add('hidden');
    if (!rawText && info.type !== 'pricenote') return;

    if (info.mode === 'create') {
      let pts = [info.pt];
      if (info.type === 'pricenote') {
        const anchorPt = snapToBarClose(info.pt);
        const span = Math.max(0.5, (lastRawBounds.maxP || anchorPt.price * 1.1) - (lastRawBounds.minP || anchorPt.price * 0.9));
        const labelPt = { idx: Math.max(0, anchorPt.idx - 6), price: anchorPt.price + span * 0.14 };
        pts = [anchorPt, labelPt];
      }
      const newObj = {
        type: info.type,
        color: info.type === 'pricenote' ? '#3b82f6' : activeColor,
        points: pts,
        text: rawText,
        fontSize: info.type === 'text' ? 24 : 13,
        bold: true,
        showBg: info.type === 'text'
      };
      drawings.push(newObj);
      selectedDrawingIdx = drawings.length - 1;
      redoStack = [];
      persistDrawings();
      syncFloatProps();
      setTool('cursor');
    } else if (info.mode === 'edit' && drawings[info.idx]) {
      drawings[info.idx].text = rawText;
      persistDrawings();
      renderAll();
    }
  }

  function drawArrowHead(ctx, x1, y1, x2, y2, size = 12, color = '#38bdf8') {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.save(); ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - size * Math.cos(ang - Math.PI / 5.5), y2 - size * Math.sin(ang - Math.PI / 5.5));
    ctx.lineTo(x2 - size * Math.cos(ang + Math.PI / 5.5), y2 - size * Math.sin(ang + Math.PI / 5.5));
    ctx.closePath(); ctx.fill(); ctx.restore();
  }

  // Hit-test anchor handle first (returns handle index 0/1/2 or -1)
  function hitTestHandle(mx, my, dIdx, rng, tol = 10) {
    if (dIdx == null || !drawings[dIdx]) return -1;
    const d = drawings[dIdx];
    if (d.type === 'brush' || d.type === 'highlighter') return -1;
    if (d.type === 'pricenote') {
      ensurePriceNotePoints(d);
      const p0 = pointToPixel(d.points[0], rng);
      const p1 = pointToPixel(d.points[1], rng);
      if (p0 && Math.hypot(mx - p0.x, my - p0.y) <= Math.max(tol, 12)) return 0; // Anchor dot (snaps to K close)
      if (p1) {
        const box = getPriceNoteBoxRect(d, p1);
        if (mx >= box.x - 6 && mx <= box.x + box.w + 6 && my >= box.y - 6 && my <= box.y + box.h + 6) return 1; // Drag label independently!
      }
      return -1;
    }
    const pts = (d.points || []).map(p => pointToPixel(p, rng)).filter(Boolean);
    for (let i = 0; i < pts.length; i++) {
      if (Math.hypot(mx - pts[i].x, my - pts[i].y) <= tol) return i;
    }
    return -1;
  }

  function hitTestDrawing(mx, my, rng, tol = 10) {
    const HIT_TOL = tol;
    for (let i = drawings.length - 1; i >= 0; i--) {
      const d = drawings[i];
      const pts = (d.points || []).map(p => pointToPixel(p, rng)).filter(Boolean);
      if (!pts.length) continue;
      const p0 = pts[0], p1 = pts[1];

      if (d.type === 'hline' || d.type === 'hray') {
        const startX = d.type === 'hline' ? getPadL() : p0.x;
        if (Math.abs(my - p0.y) <= HIT_TOL && mx >= startX - HIT_TOL && mx <= chartW - getPadR()) return i;
      } else if (d.type === 'vline') {
        if (Math.abs(mx - p0.x) <= HIT_TOL) return i;
      } else if (d.type === 'cross') {
        if (Math.abs(mx - p0.x) <= HIT_TOL || Math.abs(my - p0.y) <= HIT_TOL) return i;
      } else if (d.type === 'regression' && p1) {
        const reg = computeLinearRegression(series, Math.min(series.length - 1, p0.idx), Math.min(series.length - 1, p1.idx));
        if (reg) {
          const x0 = xForIdx(reg.i0, rng), x1 = xForIdx(reg.i1, rng);
          const u0 = yForPrice(reg.midStart + reg.band), u1 = yForPrice(reg.midEnd + reg.band);
          const l0 = yForPrice(reg.midStart - reg.band), l1 = yForPrice(reg.midEnd - reg.band);
          if (distToSegment(mx, my, x0, u0, x1, u1) <= HIT_TOL || distToSegment(mx, my, x0, l0, x1, l1) <= HIT_TOL) return i;
          if (mx >= x0 && mx <= x1) {
            const frac = (mx - x0) / Math.max(1, x1 - x0);
            const topY = Math.min(u0 + frac * (u1 - u0), l0 + frac * (l1 - l0));
            const botY = Math.max(u0 + frac * (u1 - u0), l0 + frac * (l1 - l0));
            if (my >= topY && my <= botY) return i;
          }
        }
      } else if (d.type === 'brush' || d.type === 'highlighter' || d.type === 'polyline') {
        for (let k = 0; k < pts.length - 1; k++) {
          if (distToSegment(mx, my, pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y) <= HIT_TOL) return i;
        }
      } else if ((d.type === 'rect' || d.type === 'measure' || d.type === 'ellipse') && p1) {
        if (mx >= Math.min(p0.x, p1.x) - 6 && mx <= Math.max(p0.x, p1.x) + 6 && my >= Math.min(p0.y, p1.y) - 6 && my <= Math.max(p0.y, p1.y) + 6) return i;
      } else if (d.type === 'circle' && p1) {
        const rad = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        if (Math.abs(Math.hypot(mx - p0.x, my - p0.y) - rad) <= HIT_TOL + 4) return i;
      } else if (isTextType(d.type) || d.type === 'arrowup' || d.type === 'arrowdown') {
        const fSz = d.fontSize || 20;
        const boxW = Math.max(60, (d.text || '').length * fSz * 0.95);
        if (d.type === 'pricenote') {
          ensurePriceNotePoints(d);
          const pn1 = pointToPixel(d.points[1], rng);
          if (Math.hypot(mx - p0.x, my - p0.y) <= 14) return i;
          if (pn1) {
            const box = getPriceNoteBoxRect(d, pn1);
            if (mx >= box.x - 6 && mx <= box.x + box.w + 6 && my >= box.y - 6 && my <= box.y + box.h + 6) return i;
            if (distToSegment(mx, my, p0.x, p0.y, pn1.x, pn1.y) <= HIT_TOL) return i;
          }
        } else if (mx >= p0.x - 16 && mx <= p0.x + boxW + 16 && my >= p0.y - fSz - 14 && my <= p0.y + 14) {
          return i;
        }
      } else if (p1) {
        if (distToSegment(mx, my, p0.x, p0.y, p1.x, p1.y) <= HIT_TOL) return i;
        if (d.type === 'ray' || d.type === 'extended') {
          const dx = p1.x - p0.x, dy = p1.y - p0.y;
          const scale = Math.max(chartW, mainH) * 2 / (Math.hypot(dx, dy) || 1);
          const ax = d.type === 'extended' ? p0.x - dx * scale : p0.x;
          const ay = d.type === 'extended' ? p0.y - dy * scale : p0.y;
          if (distToSegment(mx, my, ax, ay, p1.x + dx * scale, p1.y + dy * scale) <= HIT_TOL) return i;
        }
        if (pts[2] && (distToSegment(mx, my, p1.x, p1.y, pts[2].x, pts[2].y) <= HIT_TOL || distToSegment(mx, my, pts[2].x, pts[2].y, p0.x, p0.y) <= HIT_TOL)) return i;
      }
    }
    return null;
  }

  function renderSingleDrawing(ctx, d, rng, isDraft = false, isSelected = false) {
    const pts = (d.points || []).map(p => pointToPixel(p, rng)).filter(Boolean);
    if (!pts.length) return;
    const color = d.type === 'measure' ? '#38bdf8' : (d.color || '#38bdf8');
    const padL = getPadL(), padR = getPadR(), axX = getAxisX();
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = d.type === 'highlighter' ? 12 : (d.width || (isSelected ? 3 : 2.2));
    ctx.globalAlpha = d.type === 'highlighter' ? 0.34 : (isDraft ? 0.8 : 0.96);
    if (isDraft || d.dashed) ctx.setLineDash([6, 4]);
    if (isSelected) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 6; }

    const p0 = pts[0], p1 = pts[1];

    if (d.type === 'regression' && p1) {
      const reg = computeLinearRegression(series, Math.min(series.length - 1, p0.idx), Math.min(series.length - 1, p1.idx));
      if (reg) {
        const x0 = xForIdx(reg.i0, rng), x1 = xForIdx(reg.i1, rng);
        const ym0 = yForPrice(reg.midStart), ym1 = yForPrice(reg.midEnd);
        const yu0 = yForPrice(reg.midStart + reg.band), yu1 = yForPrice(reg.midEnd + reg.band);
        const yl0 = yForPrice(reg.midStart - reg.band), yl1 = yForPrice(reg.midEnd - reg.band);
        ctx.save();
        ctx.globalAlpha = 0.16; ctx.fillStyle = '#3b82f6';
        ctx.beginPath(); ctx.moveTo(x0, yu0); ctx.lineTo(x1, yu1); ctx.lineTo(x1, ym1); ctx.lineTo(x0, ym0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath(); ctx.moveTo(x0, ym0); ctx.lineTo(x1, ym1); ctx.lineTo(x1, yl1); ctx.lineTo(x0, yl0); ctx.closePath(); ctx.fill();
        ctx.restore();
        ctx.strokeStyle = isSelected ? '#93c5fd' : '#3b82f6'; ctx.lineWidth = isSelected ? 2.6 : 1.7; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(x0, yu0); ctx.lineTo(x1, yu1); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x0, yl0); ctx.lineTo(x1, yl1); ctx.stroke();
        ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(x0, ym0); ctx.lineTo(x1, ym1); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#e2e8f0'; ctx.font = 'bold 11px Consolas, monospace';
        ctx.fillText(`迴歸 R²=${reg.r2.toFixed(2)} (${reg.n}根)`, Math.min(x0, x1) + 4, Math.min(yu0, yu1) - 6);
      }
    } else if (d.type === 'infoline' && p1) {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      const diff = p1.price - p0.price, pct = p0.price > 0 ? (diff / p0.price) * 100 : 0;
      const i0 = Math.min(p0.idx, p1.idx), i1 = Math.max(p0.idx, p1.idx);
      let hi = -Infinity, lo = Infinity;
      for (let k = i0; k <= Math.min(series.length - 1, i1); k++) {
        if (series[k]) { if (series[k].high > hi) hi = series[k].high; if (series[k].low < lo) lo = series[k].low; }
      }
      const ampPts = Number.isFinite(hi - lo) ? (hi - lo) : Math.abs(diff);
      const ampPct = lo > 0 && Number.isFinite(lo) ? (ampPts / lo) * 100 : Math.abs(pct);
      const barsDiff = Math.abs(p1.idx - p0.idx);
      const calDays = daysBetweenDates(formatFutureDate(i0), formatFutureDate(i1));
      const lines = [
        `價差：${diff >= 0 ? '+' : ''}${diff.toFixed(2)} 點 (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`,
        `震幅：${ampPts.toFixed(2)} 點 (${ampPct.toFixed(2)}%)`,
        `時間：${calDays ?? 0} 日 (${barsDiff} 根)`
      ];
      ctx.setLineDash([]); ctx.shadowBlur = 0;
      ctx.font = 'bold 11.5px "Microsoft JhengHei", sans-serif';
      const maxTw = Math.max(...lines.map(l => ctx.measureText(l).width)) + 16;
      const boxH = lines.length * 17 + 8;
      const lx = Math.max(padL, Math.min(chartW - padR - maxTw, (p0.x + p1.x) / 2 - maxTw / 2));
      const ly = Math.max(MAIN_PAD_T, Math.min(p0.y, p1.y) - boxH - 8);
      ctx.fillStyle = 'rgba(15,23,42,0.95)'; ctx.fillRect(lx, ly, maxTw, boxH); ctx.strokeRect(lx, ly, maxTw, boxH);
      ctx.fillStyle = '#f8fafc';
      lines.forEach((l, li) => ctx.fillText(l, lx + 8, ly + 17 + li * 17));
    } else if (d.type === 'measure' && p1) {
      const rx = Math.min(p0.x, p1.x), ry = Math.min(p0.y, p1.y);
      const rw = Math.abs(p1.x - p0.x), rh = Math.abs(p1.y - p0.y);
      const diff = p1.price - p0.price, pct = p0.price > 0 ? (diff / p0.price) * 100 : 0;
      const barsDiff = Math.abs(p1.idx - p0.idx);
      const calDays = daysBetweenDates(formatFutureDate(Math.min(p0.idx, p1.idx)), formatFutureDate(Math.max(p0.idx, p1.idx)));
      const boxCol = diff >= 0 ? '#fb7185' : '#34d399';
      ctx.fillStyle = diff >= 0 ? 'rgba(251,113,133,0.16)' : 'rgba(52,211,153,0.16)';
      ctx.strokeStyle = boxCol;
      ctx.fillRect(rx, ry, rw, rh); ctx.strokeRect(rx, ry, rw, rh);
      const label = `${diff >= 0 ? '+' : ''}${diff.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)｜${calDays ?? 0}日 / ${barsDiff}根`;
      ctx.setLineDash([]); ctx.shadowBlur = 0; ctx.font = 'bold 11.5px "Microsoft JhengHei", sans-serif';
      const tw = ctx.measureText(label).width + 14;
      const lx = Math.max(padL, Math.min(chartW - padR - tw, rx + rw / 2 - tw / 2));
      const ly = ry > 36 ? ry - 26 : ry + rh + 6;
      ctx.fillStyle = boxCol; ctx.fillRect(lx, ly, tw, 21);
      ctx.fillStyle = '#090e1a'; ctx.fillText(label, lx + 7, ly + 15);
    } else if (d.type === 'text') {
      // Screenshot 1 style: Bold crisp text with optional yellow/colored highlight frame!
      const fSz = d.fontSize || 24;
      const isBold = d.bold !== false;
      const showBg = d.showBg !== false;
      ctx.setLineDash([]); ctx.shadowBlur = 0;
      ctx.font = `${isBold ? '800' : '500'} ${fSz}px "Microsoft JhengHei", sans-serif`;
      const msg = d.text || '新增文字';
      const tw = ctx.measureText(msg).width + 18;
      const th = fSz + 14;
      if (showBg) {
        ctx.fillStyle = '#fde047';
        ctx.fillRect(p0.x - 4, p0.y - th + 6, tw, th);
        ctx.strokeStyle = isSelected ? '#38bdf8' : '#2563eb';
        ctx.lineWidth = isSelected ? 2.5 : 1.5;
        ctx.strokeRect(p0.x - 4, p0.y - th + 6, tw, th);
        ctx.fillStyle = d.color === '#ffffff' || d.color === '#e2e8f0' ? '#0f172a' : (d.color || '#0f172a');
      } else {
        ctx.fillStyle = color;
      }
      ctx.fillText(msg, p0.x + 5, p0.y - 3);
    } else if (d.type === 'pricenote') {
      // Independent 2-point Price Note: anchor dot snaps to K-bar close, label box drags freely anywhere!
      ensurePriceNotePoints(d);
      const pn1 = pointToPixel(d.points[1], rng) || { x: p0.x - 56, y: p0.y - 42 };
      const box = getPriceNoteBoxRect(d, pn1);
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      ctx.setLineDash([]); ctx.shadowBlur = 0;
      ctx.strokeStyle = color; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(cx, cy); ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(box.x, box.y, box.w, box.h);
      if (isSelected) {
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.strokeRect(box.x, box.y, box.w, box.h);
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${box.fSz}px "Microsoft JhengHei", Consolas, sans-serif`;
      ctx.fillText(box.msg, box.x + 8, box.y + box.h - 6);
      ctx.beginPath(); ctx.arc(p0.x, p0.y, isSelected ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = '#090e1a'; ctx.fill();
      ctx.strokeStyle = isSelected ? '#ffffff' : color; ctx.lineWidth = 2; ctx.stroke();
    } else if (d.type === 'note') {
      const fSz = d.fontSize || 13;
      const msg = d.text || '筆記';
      ctx.setLineDash([]); ctx.shadowBlur = 0;
      ctx.font = `${d.bold !== false ? '700' : '500'} ${fSz}px "Microsoft JhengHei", sans-serif`;
      const tw = ctx.measureText(msg).width + 16;
      const th = fSz + 12;
      ctx.fillStyle = 'rgba(15,23,42,0.95)'; ctx.fillRect(p0.x, p0.y - th, tw, th);
      ctx.strokeStyle = color; ctx.lineWidth = isSelected ? 2.5 : 1.5; ctx.strokeRect(p0.x, p0.y - th, tw, th);
      ctx.fillStyle = '#f8fafc'; ctx.fillText(msg, p0.x + 8, p0.y - 7);
    } else if (d.type === 'brush' || d.type === 'highlighter' || d.type === 'polyline') {
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    } else if (d.type === 'trendline' && p1) {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    } else if (d.type === 'ray' && p1) {
      const dx = p1.x - p0.x, dy = p1.y - p0.y;
      const scale = Math.max(chartW, mainH) * 2 / (Math.hypot(dx, dy) || 1);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p0.x + dx * scale, p0.y + dy * scale); ctx.stroke();
    } else if (d.type === 'extended' && p1) {
      const dx = p1.x - p0.x, dy = p1.y - p0.y;
      const scale = Math.max(chartW, mainH) * 2 / (Math.hypot(dx, dy) || 1);
      ctx.beginPath(); ctx.moveTo(p0.x - dx * scale, p0.y - dy * scale); ctx.lineTo(p1.x + dx * scale, p1.y + dy * scale); ctx.stroke();
    } else if (d.type === 'hline') {
      ctx.beginPath(); ctx.moveTo(padL, p0.y); ctx.lineTo(chartW - padR, p0.y); ctx.stroke();
      ctx.setLineDash([]); ctx.shadowBlur = 0; ctx.fillStyle = color; ctx.fillRect(axX, p0.y - 11, AXIS_W - 2, 22);
      ctx.fillStyle = '#090e1a'; ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(formatAxisLabel(p0.price), axX + 5, p0.y + 4.5);
    } else if (d.type === 'hray') {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(chartW - padR, p0.y); ctx.stroke();
      ctx.setLineDash([]); ctx.shadowBlur = 0; ctx.fillStyle = color; ctx.fillRect(axX, p0.y - 11, AXIS_W - 2, 22);
      ctx.fillStyle = '#090e1a'; ctx.font = 'bold 13px Consolas, monospace';
      ctx.fillText(formatAxisLabel(p0.price), axX + 5, p0.y + 4.5);
    } else if (d.type === 'vline') {
      ctx.beginPath(); ctx.moveTo(p0.x, MAIN_PAD_T); ctx.lineTo(p0.x, mainH - MAIN_PAD_B); ctx.stroke();
    } else if (d.type === 'cross') {
      ctx.beginPath(); ctx.moveTo(padL, p0.y); ctx.lineTo(chartW - padR, p0.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p0.x, MAIN_PAD_T); ctx.lineTo(p0.x, mainH - MAIN_PAD_B); ctx.stroke();
    } else if (d.type === 'channel' && p1) {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      const p2 = pts[2];
      if (p2) {
        const dx = p1.x - p0.x, dy = p1.y - p0.y;
        const offY = p2.y - (p0.y + (dx !== 0 ? ((p2.x - p0.x) / dx) * dy : 0));
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y + offY); ctx.lineTo(p1.x, p1.y + offY); ctx.stroke();
        ctx.globalAlpha = 0.14;
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p1.x, p1.y + offY); ctx.lineTo(p0.x, p0.y + offY); ctx.closePath(); ctx.fill();
      }
    } else if ((d.type === 'arrow' || d.type === 'arrowmark') && p1) {
      ctx.lineWidth = d.width || (d.type === 'arrowmark' ? 4 : 2.6);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      drawArrowHead(ctx, p0.x, p0.y, p1.x, p1.y, d.type === 'arrowmark' ? 16 : 13, color);
    } else if (d.type === 'arrowup') {
      ctx.font = 'bold 26px sans-serif'; ctx.fillText('▲', p0.x - 13, p0.y + 10);
    } else if (d.type === 'arrowdown') {
      ctx.font = 'bold 26px sans-serif'; ctx.fillText('▼', p0.x - 13, p0.y + 10);
    } else if (d.type === 'rect' && p1) {
      const rx = Math.min(p0.x, p1.x), ry = Math.min(p0.y, p1.y);
      ctx.globalAlpha = 0.15; ctx.fillRect(rx, ry, Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
      ctx.globalAlpha = isDraft ? 0.8 : 0.96; ctx.strokeRect(rx, ry, Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
    } else if (d.type === 'circle' && p1) {
      const rad = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      ctx.beginPath(); ctx.arc(p0.x, p0.y, rad, 0, Math.PI * 2);
      ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = isDraft ? 0.8 : 0.96; ctx.stroke();
    } else if (d.type === 'ellipse' && p1) {
      ctx.beginPath();
      ctx.ellipse((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, Math.max(2, Math.abs(p1.x - p0.x) / 2), Math.max(2, Math.abs(p1.y - p0.y) / 2), 0, 0, Math.PI * 2);
      ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = isDraft ? 0.8 : 0.96; ctx.stroke();
    } else if (d.type === 'triangle' && p1) {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
      if (pts[2]) ctx.lineTo(pts[2].x, pts[2].y);
      ctx.closePath(); ctx.globalAlpha = 0.14; ctx.fill(); ctx.globalAlpha = isDraft ? 0.8 : 0.96; ctx.stroke();
    }

    // Selected Draggable Anchor Handles (Screenshot 3 signature hollow blue/white circles!)
    if (isSelected && d.type !== 'brush' && d.type !== 'highlighter') {
      ctx.setLineDash([]); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      for (const pt of pts) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function getMainCalc() {
    const key = `${series.length}|${series[series.length - 1]?.date || ''}|${JSON.stringify(mainCfg)}`;
    if (mainCalcCache.key !== key) {
      mainCalcCache = { key, data: computeMainIndicators(series, mainCfg) };
    }
    return mainCalcCache.data;
  }

  function getSubCalc() {
    const cfg = subCfg[subType];
    const key = `${subType}|${series.length}|${series[series.length - 1]?.date || ''}|${JSON.stringify(cfg)}`;
    if (subCalcCache.key !== key) {
      subCalcCache = { key, data: computeCustomSubSeries(series, subType, cfg) };
    }
    return subCalcCache.data;
  }

  function refreshSubSelectLabels() {
    const sel = root.querySelector('#tv-sub-sel');
    if (!sel) return;
    const oKd = sel.querySelector('option[value="kd"]');
    const oMacd = sel.querySelector('option[value="macd"]');
    const oRsi = sel.querySelector('option[value="rsi"]');
    const oBias = sel.querySelector('option[value="bias"]');
    const oVol = sel.querySelector('option[value="vol"]');
    if (oKd) oKd.textContent = `KD (${subCfg.kd.kPeriod}, ${subCfg.kd.kSmooth}, ${subCfg.kd.dSmooth})`;
    if (oMacd) oMacd.textContent = `MACD (${subCfg.macd.fast}, ${subCfg.macd.slow}, ${subCfg.macd.signal})`;
    if (oRsi) oRsi.textContent = `RSI (${subCfg.rsi.period})`;
    if (oBias) oBias.textContent = `乖離率 BIAS (${subCfg.bias.period})`;
    if (oVol) oVol.textContent = `成交量 (MA${subCfg.vol.maPeriod})`;
  }

  function updateLegendAndOhlc(rng) {
    const rawIdx = hoverIdx != null ? hoverIdx : (pinnedIdx != null ? pinnedIdx : Math.max(0, Math.min(rng.end, series.length) - 1));
    const idx = Math.max(0, Math.min(series.length - 1, rawIdx));
    const st = calcBarStats(series, idx);
    if (!st) return;

    const cls = st.diff >= 0 ? 'up' : 'down';
    const sign = st.diff >= 0 ? '+' : '';
    ohlcBar.innerHTML = `
      <span class="tv-ohlc-date">${esc(st.date)}</span>
      <span>開 <strong>${formatPrice(st.open)}</strong></span>
      <span>高 <strong class="up">${formatPrice(st.high)}</strong></span>
      <span>低 <strong class="down">${formatPrice(st.low)}</strong></span>
      <span>收 <strong class="${cls}">${formatPrice(st.close)}</strong></span>
      <span class="${cls}"><strong>${sign}${st.diff.toFixed(2)} (${sign}${st.diffPct.toFixed(2)}%)</strong></span>
      <span>振幅 <strong style="color:#fbbf24;">${st.ampPct.toFixed(2)}%</strong></span>
      <span>量 <strong>${fmtInt(st.volumeLots)} 張</strong></span>
    `;

    const mc = getMainCalc();
    const parts = [];
    mainCfg.mas.forEach((m, mi) => {
      if (m.enabled && mc.maLines[mi]) {
        parts.push(`<span style="color:${esc(m.color)};">${m.type}${m.period} ${formatPrice(mc.maLines[mi][idx])}</span>`);
      }
    });
    if (mainCfg.bb.enabled && mc.bb) {
      parts.push(`<span style="color:${esc(mainCfg.bb.upperColor)};">BB(${mainCfg.bb.period},${mainCfg.bb.mult}) ${formatPrice(mc.bb.upper[idx])}/${formatPrice(mc.bb.lower[idx])}</span>`);
    }
    if (mainCfg.atr.enabled && mc.atr) {
      parts.push(`<span style="color:${esc(mainCfg.atr.upperColor)};">ATR(${mainCfg.atr.period},${mainCfg.atr.mult}) ${formatPrice(mc.atr.upper[idx])}/${formatPrice(mc.atr.lower[idx])}</span>`);
    }
    if (mainCfg.sar.enabled && mc.sar) {
      parts.push(`<span style="color:${esc(mainCfg.sar.color)};">SAR ${formatPrice(mc.sar[idx])}</span>`);
    }
    mainIndVals.innerHTML = parts.join(' ');

    const sc = getSubCalc();
    const cfg = subCfg[subType];
    if (subType === 'kd') {
      subIndVals.innerHTML = `${cfg.showK ? `<span style="color:${esc(cfg.kColor)};">K ${fmtNum(sc.k[idx], 1, '—')}</span>` : ''} ${cfg.showD ? `<span style="color:${esc(cfg.dColor)};">D ${fmtNum(sc.d[idx], 1, '—')}</span>` : ''}`;
    } else if (subType === 'rsi') {
      subIndVals.innerHTML = cfg.showLine ? `<span style="color:${esc(cfg.lineColor)};">RSI(${cfg.period}) ${fmtNum(sc.rsi[idx], 1, '—')}</span>` : '';
    } else if (subType === 'bias') {
      const bv = sc.bias[idx];
      subIndVals.innerHTML = cfg.showLine ? `<span style="color:${esc(cfg.lineColor)};">BIAS(${cfg.period}) ${bv != null ? `${bv >= 0 ? '+' : ''}${bv.toFixed(2)}%` : '—'}</span>` : '';
    } else if (subType === 'macd') {
      const hVal = sc.hist[idx];
      subIndVals.innerHTML = `${cfg.showDif ? `<span style="color:${esc(cfg.difColor)};">DIF ${fmtNum(sc.dif[idx], 2, '—')}</span>` : ''} ${cfg.showDea ? `<span style="color:${esc(cfg.deaColor)};">DEA ${fmtNum(sc.dea[idx], 2, '—')}</span>` : ''} ${cfg.showHist ? `<span style="color:${(hVal || 0) >= 0 ? esc(cfg.upColor) : esc(cfg.downColor)};">柱 ${fmtNum(hVal, 2, '—')}</span>` : ''}`;
    } else {
      subIndVals.innerHTML = `<span style="color:#cbd5e1;">${fmtInt(st.volumeLots)} 張</span>${cfg.showMa ? ` <span style="color:${esc(cfg.maColor)};">MA${cfg.maPeriod} ${fmtInt(sc.ma[idx] || 0)}</span>` : ''}`;
    }

    const modeLabels = { normal: '常規', percent: '百分比', index100: '基準100', log: '對數' };
    scaleBadge.textContent = `${modeLabels[scaleMode]}${invertScale ? '・翻轉' : ''}`;
  }

  function syncScaleMenuChecks() {
    root.querySelector('#chk-auto').textContent = autoScale ? '✓' : '';
    root.querySelector('#chk-invert').textContent = invertScale ? '✓' : '';
    for (const m of ['normal', 'percent', 'index100', 'log']) {
      root.querySelector(`#chk-${m}`).textContent = scaleMode === m ? '✓' : '';
    }
    root.querySelector('#lbl-axis-side').textContent = axisSide === 'right' ? '將刻度移至左側' : '將刻度移至右側';
  }

  function renderCandlePopup() {
    if (pinnedIdx == null || pinnedIdx >= series.length || !series[pinnedIdx]) {
      candleCard.classList.add('hidden');
      return;
    }
    const st = calcBarStats(series, pinnedIdx);
    const cls = st.diff >= 0 ? 'up' : 'down';
    const sign = st.diff >= 0 ? '+' : '';
    candleCard.innerHTML = `
      <div class="tv-cc-head"><strong>${esc(st.date)}</strong></div>
      <div class="tv-cc-grid">
        <span>開盤</span><strong>${formatPrice(st.open)}</strong>
        <span>最高</span><strong class="up">${formatPrice(st.high)}</strong>
        <span>最低</span><strong class="down">${formatPrice(st.low)}</strong>
        <span>收盤</span><strong class="${cls}">${formatPrice(st.close)}</strong>
        <span>漲跌</span><strong class="${cls}">${sign}${st.diff.toFixed(2)}</strong>
        <span>漲跌幅</span><strong class="${cls}">${sign}${st.diffPct.toFixed(2)}%</strong>
        <span>振幅</span><strong style="color:#fbbf24;">${st.ampPct.toFixed(2)}%</strong>
        <span>量</span><strong>${fmtInt(st.volumeLots)} 張</strong>
      </div>
    `;
    candleCard.classList.remove('hidden');
  }

  const mobFont = () => isMobileViewport();
  const fAxisMain = () => mobFont() ? 'bold 12px Consolas, monospace' : 'bold 14.5px Consolas, monospace';
  const fAxisBadge = () => mobFont() ? 'bold 11.5px Consolas, monospace' : 'bold 13.5px Consolas, monospace';
  const fAxisSub = () => mobFont() ? 'bold 11.5px Consolas, monospace' : 'bold 13.5px Consolas, monospace';
  const fDateAxis = () => mobFont() ? 'bold 12px Consolas, "Microsoft JhengHei", sans-serif' : 'bold 14.5px Consolas, "Microsoft JhengHei", sans-serif';
  const fDateBadge = () => mobFont() ? 'bold 11.5px Consolas, monospace' : 'bold 13.5px Consolas, monospace';

  function renderAll() {
    const rng = getViewRange();
    if (rng.len === 0) return;

    const dataEnd = Math.min(rng.end, series.length);
    const padL = getPadL(), padR = getPadR(), axX = getAxisX();
    baseRefPrice = series[Math.min(series.length - 1, rng.start)]?.close || 1;
    updateLegendAndOhlc(rng);

    const plotW = chartW - padL - padR;
    const step = plotW / Math.max(1, rng.len);
    const candleW = Math.max(2, Math.min(13, step * 0.68));

    const ctx = mainCanvas.getContext('2d');
    ctx.clearRect(0, 0, chartW, mainH);

    const mc = getMainCalc();
    if (autoScale || !manualPriceBounds) {
      let minP = Infinity, maxP = -Infinity;
      for (let i = rng.start; i < dataEnd; i++) {
        const b = series[i]; if (!b) continue;
        if (b.low < minP) minP = b.low;
        if (b.high > maxP) maxP = b.high;
        mainCfg.mas.forEach((m, mi) => {
          const v = m.enabled && mc.maLines[mi] ? mc.maLines[mi][i] : null;
          if (v != null) { if (v < minP) minP = v; if (v > maxP) maxP = v; }
        });
        if (mc.bb) {
          if (mc.bb.lower[i] != null && mc.bb.lower[i] < minP) minP = mc.bb.lower[i];
          if (mc.bb.upper[i] != null && mc.bb.upper[i] > maxP) maxP = mc.bb.upper[i];
        }
        if (mc.atr) {
          if (mc.atr.lower[i] != null && mc.atr.lower[i] < minP) minP = mc.atr.lower[i];
          if (mc.atr.upper[i] != null && mc.atr.upper[i] > maxP) maxP = mc.atr.upper[i];
        }
        if (mc.sar && mc.sar[i] != null) {
          if (mc.sar[i] < minP) minP = mc.sar[i];
          if (mc.sar[i] > maxP) maxP = mc.sar[i];
        }
      }
      if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
        const lastC = series[series.length - 1]?.close || 100;
        minP = lastC * 0.85; maxP = lastC * 1.15;
      }
      const span = Math.max(1e-4, maxP - minP);
      const padTop = span * (showSubPane ? 0.12 : 0.07) || 1;
      const padBot = span * (showSubPane ? 0.07 : 0.05) || 1;
      lastRawBounds = { minP: Math.max(0.01, minP - padBot), maxP: maxP + padTop };
    } else {
      lastRawBounds = manualPriceBounds;
    }

    ctx.strokeStyle = 'rgba(30,41,59,0.7)'; ctx.lineWidth = 1;
    ctx.fillStyle = '#f8fafc'; ctx.font = fAxisMain();
    for (let t = 0; t <= 4; t++) {
      const y = MAIN_PAD_T + ((mainH - MAIN_PAD_T - MAIN_PAD_B) * t) / 4;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(chartW - padR, y); ctx.stroke();
      ctx.fillText(formatAxisLabel(priceForY(y)), axX + 6, y + 5);
    }

    for (let i = rng.start; i < dataEnd; i++) {
      const b = series[i]; if (!b) continue;
      const xc = xForIdx(i, rng);
      const color = b.close >= b.open ? '#fb7185' : '#34d399';
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(xc, yForPrice(b.high)); ctx.lineTo(xc, yForPrice(b.low)); ctx.stroke();
      ctx.fillRect(xc - candleW / 2, Math.min(yForPrice(b.open), yForPrice(b.close)), candleW, Math.max(1.5, Math.abs(yForPrice(b.close) - yForPrice(b.open))));
      if (i === pinnedIdx) {
        ctx.fillStyle = 'rgba(56,189,248,0.1)';
        ctx.fillRect(xc - step / 2, MAIN_PAD_T, step, mainH - MAIN_PAD_T - MAIN_PAD_B);
      }
    }

    const lastBar = series[series.length - 1];
    if (lastBar) {
      const ly = yForPrice(lastBar.close);
      if (ly >= MAIN_PAD_T && ly <= mainH - MAIN_PAD_B) {
        const lCol = lastBar.close >= lastBar.open ? '#fb7185' : '#34d399';
        ctx.save(); ctx.strokeStyle = lCol; ctx.setLineDash([2, 3]); ctx.globalAlpha = 0.45;
        ctx.beginPath(); ctx.moveTo(padL, ly); ctx.lineTo(chartW - padR, ly); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = lCol; ctx.fillRect(axX, ly - 11, AXIS_W - 2, 22);
        ctx.fillStyle = '#090e1a'; ctx.font = fAxisBadge();
        ctx.fillText(formatAxisLabel(lastBar.close), axX + 5, ly + 5); ctx.restore();
      }
    }

    const drawOverlayArr = (arr, color, dashed = false, width = 1.6) => {
      if (!arr) return;
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width;
      if (dashed) ctx.setLineDash([4, 3]);
      ctx.beginPath(); let st = false;
      for (let i = rng.start; i < dataEnd; i++) {
        const v = arr[i]; if (v == null || !Number.isFinite(v)) continue;
        const x = xForIdx(i, rng), y = yForPrice(v);
        if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke(); ctx.restore();
    };
    mainCfg.mas.forEach((m, mi) => {
      if (m.enabled && mc.maLines[mi]) drawOverlayArr(mc.maLines[mi], m.color, false, 1.6);
    });
    if (mainCfg.bb.enabled && mc.bb) {
      drawOverlayArr(mc.bb.upper, mainCfg.bb.upperColor, true, 1.4);
      drawOverlayArr(mc.bb.mid, mainCfg.bb.midColor, false, 1.3);
      drawOverlayArr(mc.bb.lower, mainCfg.bb.lowerColor, true, 1.4);
    }
    if (mainCfg.atr.enabled && mc.atr) {
      drawOverlayArr(mc.atr.upper, mainCfg.atr.upperColor, true, 1.4);
      drawOverlayArr(mc.atr.mid, mainCfg.atr.midColor, false, 1.3);
      drawOverlayArr(mc.atr.lower, mainCfg.atr.lowerColor, true, 1.4);
    }
    if (mainCfg.sar.enabled && mc.sar) {
      ctx.save(); ctx.fillStyle = mainCfg.sar.color;
      for (let i = rng.start; i < dataEnd; i++) {
        const v = mc.sar[i]; if (v == null || !Number.isFinite(v)) continue;
        ctx.beginPath(); ctx.arc(xForIdx(i, rng), yForPrice(v), 2.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    if (!hideDrawings) drawings.forEach((d, idx) => renderSingleDrawing(ctx, d, rng, false, idx === selectedDrawingIdx));

    if (draftPts.length > 0 && activeTool !== 'cursor') {
      const previewPts = [...draftPts];
      if (hoverIdx != null && hoverY != null && activeTool !== 'brush' && activeTool !== 'highlighter') {
        previewPts.push(pixelToDataPoint(xForIdx(hoverIdx, rng), hoverY, rng));
      }
      renderSingleDrawing(ctx, { type: activeTool, color: activeColor, points: previewPts }, rng, true, false);
    }

    if (hoverIdx != null && hoverIdx >= rng.start && hoverIdx < rng.end) {
      const hx = xForIdx(hoverIdx, rng);
      ctx.save(); ctx.strokeStyle = 'rgba(241,245,249,0.58)'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(hx, MAIN_PAD_T); ctx.lineTo(hx, mainH - MAIN_PAD_B); ctx.stroke();
      if (hoverPane === 'main' && hoverY != null && hoverY >= MAIN_PAD_T && hoverY <= mainH - MAIN_PAD_B) {
        ctx.beginPath(); ctx.moveTo(padL, hoverY); ctx.lineTo(chartW - padR, hoverY); ctx.stroke();
        ctx.setLineDash([]); ctx.fillStyle = '#38bdf8'; ctx.fillRect(axX, hoverY - 11, AXIS_W - 2, 22);
        ctx.fillStyle = '#090e1a'; ctx.font = fAxisBadge();
        ctx.fillText(formatAxisLabel(priceForY(hoverY)), axX + 5, hoverY + 5);
      }
      ctx.restore();
    }

    const sepX = axisSide === 'left' ? AXIS_W : chartW - AXIS_W;
    ctx.strokeStyle = '#23304f';
    ctx.beginPath(); ctx.moveTo(sepX, 0); ctx.lineTo(sepX, mainH); ctx.stroke();

    const drawDateAxis = (targetCtx, targetH) => {
      targetCtx.save();
      targetCtx.fillStyle = '#f8fafc';
      targetCtx.font = fDateAxis();
      targetCtx.textAlign = 'center';
      const minGap = tf.endsWith('m') ? 104 : 68;
      let lastDrawnX = -9999;

      if (tf.endsWith('m')) {
        const labelCount = Math.min(6, Math.max(3, Math.floor(plotW / 120)));
        for (let t = 0; t < labelCount; t++) {
          const idx = Math.min(rng.end - 1, rng.start + Math.round((t / Math.max(1, labelCount - 1)) * (rng.len - 1)));
          const x = xForIdx(idx, rng);
          const dtTxt = formatFutureDate(idx).slice(5);
          targetCtx.textAlign = t === 0 ? 'left' : (t === labelCount - 1 ? 'right' : 'center');
          targetCtx.fillText(dtTxt, x, targetH - 7);
        }
      } else {
        let prevYm = '';
        for (let idx = rng.start; idx < rng.end; idx++) {
          const rawDt = formatFutureDate(idx);
          const ym = String(rawDt).slice(0, 7);
          if (!ym || ym === prevYm) continue;
          prevYm = ym;
          const x = xForIdx(idx, rng);
          if (x < padL + 18 || x > chartW - padR - 18) continue;
          if (x - lastDrawnX < minGap) continue;
          const [yr, moStr] = ym.split('-');
          const mo = Number(moStr);
          if (!Number.isFinite(mo)) continue;
          const label = mo === 1 ? `${yr}` : `${mo}月`;
          targetCtx.fillStyle = mo === 1 ? '#ffffff' : '#e2e8f0';
          targetCtx.fillText(label, x, targetH - 7);
          lastDrawnX = x;
        }
      }
      targetCtx.textAlign = 'left';
      if (hoverIdx != null && hoverIdx >= rng.start && hoverIdx < rng.end) {
        const hx = xForIdx(hoverIdx, rng);
        const rawDt = formatFutureDate(hoverIdx);
        const dtTxt = tf.endsWith('m') ? rawDt.slice(5) : rawDt;
        targetCtx.font = fDateBadge();
        const tw = targetCtx.measureText(dtTxt).width + 14;
        const bx = Math.max(padL, Math.min(chartW - padR - tw, hx - tw / 2));
        targetCtx.fillStyle = '#38bdf8'; targetCtx.fillRect(bx, targetH - 25, tw, 22);
        targetCtx.fillStyle = '#090e1a';
        targetCtx.fillText(dtTxt, bx + 7, targetH - 9);
      }
      targetCtx.restore();
    };

    // ---- Sub Indicator Canvas ----
    // If sub-chart is hidden, draw the month date axis cleanly along the bottom of the main K-line chart!
    if (!showSubPane) {
      drawDateAxis(ctx, mainH);
      return;
    }

    const sctx = subCanvas.getContext('2d');
    sctx.clearRect(0, 0, chartW, subH);
    const sPlotH = subH - SUB_PAD_T - SUB_PAD_B;

    const sc = getSubCalc();
    const cfg = subCfg[subType];
    const drawArrLine = (arr, color, width = 1.7, dashStyle = 'solid') => {
      sctx.save();
      sctx.strokeStyle = color; sctx.lineWidth = Number(width) || 1.6;
      sctx.setLineDash(dashArrayFor(dashStyle));
      sctx.beginPath(); let st = false;
      for (let i = rng.start; i < dataEnd; i++) {
        const v = arr[i]; if (v == null || !Number.isFinite(v)) continue;
        const x = xForIdx(i, rng), y = ySubFn(v);
        if (!st) { sctx.moveTo(x, y); st = true; } else sctx.lineTo(x, y);
      }
      sctx.stroke();
      sctx.restore();
    };
    let ySubFn = (v) => v;

    if (subType === 'kd' || subType === 'rsi') {
      ySubFn = (v) => SUB_PAD_T + sPlotH - (Math.max(0, Math.min(100, v)) / 100) * sPlotH;
      const levels = subType === 'kd' ? [20, 50, 80] : [30, 50, 70];
      sctx.font = fAxisSub();
      for (const lv of levels) {
        const y = ySubFn(lv);
        if (cfg.showLevels !== false) {
          sctx.strokeStyle = cfg.levelColor || '#475569'; sctx.setLineDash([3, 3]);
          sctx.beginPath(); sctx.moveTo(padL, y); sctx.lineTo(chartW - padR, y); sctx.stroke();
          sctx.setLineDash([]);
        }
        sctx.fillStyle = '#f8fafc'; sctx.fillText(String(lv), axX + 8, y + 5);
      }
      if (subType === 'kd') {
        if (cfg.showK) drawArrLine(sc.k, cfg.kColor, cfg.kWidth, cfg.kDash);
        if (cfg.showD) drawArrLine(sc.d, cfg.dColor, cfg.dWidth, cfg.dDash);
      } else if (cfg.showLine) {
        drawArrLine(sc.rsi, cfg.lineColor, cfg.lineWidth, cfg.lineDash);
      }
    } else if (subType === 'macd') {
      let maxAbs = 0.5;
      for (let i = rng.start; i < dataEnd; i++) {
        for (const v of [sc.dif[i], sc.dea[i], sc.hist[i]]) {
          if (v != null && Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
        }
      }
      maxAbs *= 1.15;
      ySubFn = (v) => SUB_PAD_T + sPlotH / 2 - (v / maxAbs) * (sPlotH / 2);
      const yZ = ySubFn(0);
      sctx.strokeStyle = '#475569'; sctx.beginPath(); sctx.moveTo(padL, yZ); sctx.lineTo(chartW - padR, yZ); sctx.stroke();
      if (cfg.showHist) {
        for (let i = rng.start; i < dataEnd; i++) {
          const h = sc.hist[i]; if (h == null) continue;
          const xc = xForIdx(i, rng), yh = ySubFn(h);
          sctx.fillStyle = h >= 0 ? cfg.upColor : cfg.downColor;
          sctx.globalAlpha = 0.85;
          sctx.fillRect(xc - candleW / 2, Math.min(yZ, yh), candleW, Math.max(1, Math.abs(yh - yZ)));
        }
        sctx.globalAlpha = 1;
      }
      if (cfg.showDif) drawArrLine(sc.dif, cfg.difColor, cfg.difWidth, cfg.difDash);
      if (cfg.showDea) drawArrLine(sc.dea, cfg.deaColor, cfg.deaWidth, cfg.deaDash);
      sctx.fillStyle = '#f8fafc'; sctx.font = fAxisSub();
      sctx.fillText(maxAbs.toFixed(1), axX + 6, SUB_PAD_T + 10);
      sctx.fillText((-maxAbs).toFixed(1), axX + 6, SUB_PAD_T + sPlotH);
    } else if (subType === 'bias') {
      let maxAbs = 5;
      for (let i = rng.start; i < dataEnd; i++) {
        const v = sc.bias[i];
        if (v != null && Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
      }
      maxAbs *= 1.15;
      ySubFn = (v) => SUB_PAD_T + sPlotH / 2 - (v / maxAbs) * (sPlotH / 2);
      const yZ = ySubFn(0);
      if (cfg.showLevels !== false) {
        sctx.strokeStyle = cfg.levelColor || '#475569';
        sctx.setLineDash([3, 3]);
        for (const lv of [5, 0, -5]) {
          if (Math.abs(lv) > maxAbs) continue;
          const yl = ySubFn(lv);
          sctx.beginPath(); sctx.moveTo(padL, yl); sctx.lineTo(chartW - padR, yl); sctx.stroke();
        }
        sctx.setLineDash([]);
      }
      if (cfg.showLine) drawArrLine(sc.bias, cfg.lineColor, cfg.lineWidth, cfg.lineDash);
      sctx.fillStyle = '#f8fafc'; sctx.font = fAxisSub();
      sctx.fillText(`+${maxAbs.toFixed(1)}%`, axX + 6, SUB_PAD_T + 10);
      sctx.fillText('0%', axX + 6, yZ + 5);
      sctx.fillText(`-${maxAbs.toFixed(1)}%`, axX + 6, SUB_PAD_T + sPlotH);
    } else {
      let maxV = 1;
      for (let i = rng.start; i < dataEnd; i++) if ((series[i]?.volumeLots || 0) > maxV) maxV = series[i].volumeLots;
      ySubFn = (v) => SUB_PAD_T + sPlotH - (v / maxV) * sPlotH;
      for (let i = rng.start; i < dataEnd; i++) {
        const b = series[i]; if (!b) continue;
        const xc = xForIdx(i, rng), yv = ySubFn(b.volumeLots || 0);
        sctx.fillStyle = b.close >= b.open ? cfg.upColor : cfg.downColor;
        sctx.globalAlpha = 0.78;
        sctx.fillRect(xc - candleW / 2, yv, candleW, SUB_PAD_T + sPlotH - yv);
      }
      sctx.globalAlpha = 1;
      if (cfg.showMa) drawArrLine(sc.ma, cfg.maColor, cfg.maWidth, cfg.maDash);
      sctx.fillStyle = '#f8fafc'; sctx.font = fAxisSub();
      sctx.fillText(fmtInt(maxV), axX + 6, SUB_PAD_T + 12);
    }

    drawDateAxis(sctx, subH);
    if (hoverIdx != null && hoverIdx >= rng.start && hoverIdx < rng.end) {
      const hx = xForIdx(hoverIdx, rng);
      sctx.save(); sctx.strokeStyle = 'rgba(241,245,249,0.58)'; sctx.setLineDash([4, 4]);
      sctx.beginPath(); sctx.moveTo(hx, 0); sctx.lineTo(hx, subH - SUB_PAD_B); sctx.stroke();
      sctx.restore();
    }

    sctx.strokeStyle = '#23304f';
    sctx.beginPath(); sctx.moveTo(sepX, 0); sctx.lineTo(sepX, subH); sctx.stroke();
  }

  function deleteSelectedDrawing() {
    if (selectedDrawingIdx == null || !drawings[selectedDrawingIdx]) {
      showToast('請先點擊圖上的某條畫線或文字，再按 Delete 或 ✂ 刪除');
      return;
    }
    if (lockDrawings) { showToast('目前已鎖定繪圖，請先解鎖'); return; }
    const [removed] = drawings.splice(selectedDrawingIdx, 1);
    redoStack.push(removed);
    selectedDrawingIdx = null;
    persistDrawings();
    syncFloatProps();
    drawMenu.classList.add('hidden');
    showToast('已刪除選取的繪圖');
    renderAll();
  }

  function setTool(toolId) {
    if (lockDrawings && toolId !== 'cursor' && toolId !== 'measure') {
      showToast('目前已鎖定繪圖，請先點左側鎖頭解鎖'); return;
    }
    activeTool = toolId;
    draftPts = []; isBrushing = false; openFlyoutId = null;
    colorPaletteOpen = false; colorPopup.classList.add('hidden');
    root.querySelectorAll('.tv-flyout').forEach(f => f.classList.add('hidden'));
    root.querySelectorAll('.tv-tool-btn[data-tool], .tv-group-trigger').forEach(b => b.classList.remove('active'));
    if (toolId === 'cursor') {
      root.querySelector('[data-tool="cursor"]')?.classList.add('active');
      activeToolPill.classList.add('hidden');
      mainCanvas.style.cursor = 'crosshair';
    } else if (toolId === 'measure') {
      root.querySelector('[data-tool="measure"]')?.classList.add('active');
      activeToolPill.textContent = '測量尺模式：點兩根 K 棒量測（Esc 退出）';
      activeToolPill.classList.remove('hidden');
      mainCanvas.style.cursor = 'crosshair';
    } else {
      const grp = TOOL_GROUPS.find(g => g.tools.some(t => t.id === toolId));
      if (grp) root.querySelector(`[data-group-btn="${grp.id}"]`)?.classList.add('active');
      activeToolPill.textContent = isTextType(toolId)
        ? `文字工具：${TOOL_META[toolId]?.name}（點擊圖表空白處直接輸入）`
        : `繪圖中：${TOOL_META[toolId]?.name || toolId}（Esc 切回游標）`;
      activeToolPill.classList.remove('hidden');
      mainCanvas.style.cursor = isTextType(toolId) ? 'text' : 'cell';
    }
    renderAll();
  }

  function resetScaleAndView() {
    autoScale = true; manualPriceBounds = null; scaleMode = 'normal'; invertScale = false;
    visibleCount = Math.min(90, Math.max(20, series.length));
    viewEnd = series.length + 6; pinnedIdx = null; selectedDrawingIdx = null;
    candleCard.classList.add('hidden'); syncFloatProps(); syncScaleMenuChecks(); renderAll();
  }

  function toggleScaleMenu(show = null) {
    syncScaleMenuChecks();
    if (show === false) { scaleMenu.classList.add('hidden'); return; }
    if (show === null) scaleMenu.classList.toggle('hidden'); else scaleMenu.classList.remove('hidden');
  }

  async function switchTimeframe(nextTf) {
    tf = nextTf;
    root.querySelectorAll('.tv-tf-btn').forEach(b => b.classList.toggle('active', b.dataset.tf === tf));
    drawKey = `${code}_${tf}`; drawings = loadDrawings(drawKey);
    selectedDrawingIdx = null; syncFloatProps(); redoStack = []; draftPts = []; pinnedIdx = null;
    candleCard.classList.add('hidden');
    const cacheKey = `${code}_${tf}`;
    if (TF_SERIES_CACHE.has(cacheKey)) {
      const c = TF_SERIES_CACHE.get(cacheKey);
      series = c.series; noticeEl.textContent = c.notice || '';
    } else {
      noticeEl.textContent = '載入中…';
      try {
        const res = await apiGet(`/api/kline/${encodeURIComponent(code)}?tf=${encodeURIComponent(tf)}`);
        series = res.series || [];
        TF_SERIES_CACHE.set(cacheKey, { series, notice: res.notice || '' });
        noticeEl.textContent = res.notice || '';
      } catch (err) { noticeEl.textContent = err.message; }
    }
    autoScale = true; manualPriceBounds = null;
    visibleCount = Math.min(90, Math.max(20, series.length));
    viewEnd = series.length + 6;
    layoutSizes(); renderAll();
  }

  function applyQuickRange(rangeId) {
    if (!series.length) return;
    const lastDtStr = String(series[series.length - 1].date).slice(0, 10);
    const lastDt = new Date(`${lastDtStr}T00:00:00Z`);
    let targetStartStr = '1900-01-01';
    if (rangeId === 'ytd') targetStartStr = `${lastDt.getUTCFullYear()}-01-01`;
    else if (rangeId !== 'all') {
      const cfg = QUICK_RANGES.find(r => r.id === rangeId);
      targetStartStr = new Date(lastDt.getTime() - (cfg?.days || 180) * 86400000).toISOString().slice(0, 10);
    }
    const idx = series.findIndex(b => String(b.date).slice(0, 10) >= targetStartStr);
    visibleCount = Math.max(15, idx >= 0 ? series.length - idx : series.length);
    viewEnd = series.length + 6;
    autoScale = true; manualPriceBounds = null; renderAll();
  }

  // ---- Main Canvas Interactions ----
  mainCanvas.addEventListener('contextmenu', (e) => {
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (isOnPriceAxis(x)) { e.preventDefault(); drawMenu.classList.add('hidden'); toggleScaleMenu(true); return; }
    if (!hideDrawings) {
      const hit = hitTestDrawing(x, y, getViewRange());
      if (hit != null) {
        e.preventDefault();
        selectedDrawingIdx = hit; syncFloatProps();
        const isTxt = isTextType(drawings[hit].type);
        root.querySelector('#tv-dm-edit').style.display = isTxt ? 'flex' : 'none';
        scaleMenu.classList.add('hidden');
        drawMenu.style.left = `${Math.min(chartW - 185, Math.max(8, x))}px`;
        drawMenu.style.top = `${Math.min(mainH - 135, Math.max(8, y))}px`;
        drawMenu.classList.remove('hidden');
        renderAll();
      }
    }
  });

  mainCanvas.addEventListener('dblclick', (e) => {
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (isOnPriceAxis(x)) { autoScale = true; manualPriceBounds = null; renderAll(); return; }
    if (activeTool === 'polyline' && draftPts.length >= 2) {
      drawings.push({ type: 'polyline', color: activeColor, points: draftPts });
      redoStack = []; persistDrawings(); draftPts = []; setTool('cursor'); return;
    }
    // Double-click any text/note to edit inline right on the chart!
    const hit = !hideDrawings ? hitTestDrawing(x, y, getViewRange()) : null;
    if (hit != null && isTextType(drawings[hit].type)) {
      selectedDrawingIdx = hit; syncFloatProps();
      openInlineTextEditor({ mode: 'edit', idx: hit }, x, y, drawings[hit].text || '');
    }
  });

  const handleWheel = (e) => {
    e.preventDefault();
    const rng = getViewRange(); if (rng.len === 0) return;
    const rect = mainCanvas.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left - getPadL()) / Math.max(1, chartW - getPadL() - getPadR())));
    const anchorIdx = rng.start + frac * rng.len;
    const maxEnd = getMaxEnd();
    const nextCnt = Math.max(15, Math.min(maxEnd, Math.round(rng.len * (e.deltaY < 0 ? 0.84 : 1.18))));
    visibleCount = nextCnt;
    viewEnd = Math.max(nextCnt, Math.min(maxEnd, Math.round(anchorIdx + (1 - frac) * nextCnt)));
    renderAll();
  };
  mainCanvas.addEventListener('wheel', handleWheel, { passive: false });
  subCanvas.addEventListener('wheel', handleWheel, { passive: false });

  mainCanvas.addEventListener('mousemove', (e) => {
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const rng = getViewRange();
    hoverPane = 'main'; hoverY = y; hoverIdx = idxForX(x, rng);

    // Dragging an anchor handle OR moving an entire drawing!
    if (dragDrawMode && dragDrawIdx != null && drawings[dragDrawIdx]) {
      const curPt = pixelToDataPoint(x, y, rng);
      const d = drawings[dragDrawIdx];
      panMoved = true;
      if (dragDrawMode === 'handle' && dragHandleIdx >= 0) {
        if (d.type === 'pricenote' && dragHandleIdx === 0) {
          d.points[0] = snapToBarClose(curPt); // Anchor snaps to K-bar close; label stays put!
        } else {
          d.points[dragHandleIdx] = curPt; // Label moves freely without moving anchor!
        }
      } else if (dragDrawMode === 'move' && dragStartDataPt && dragOrigPoints) {
        const dIdx = curPt.idx - dragStartDataPt.idx;
        const dPrice = curPt.price - dragStartDataPt.price;
        d.points = dragOrigPoints.map(op => {
          const baseI = op.idx != null ? op.idx : findIdxByDate(op.date);
          const nextI = Math.max(0, Math.min(getMaxEnd() - 1, baseI + dIdx));
          return {
            idx: nextI,
            date: nextI < series.length ? series[nextI].date : formatFutureDate(nextI),
            price: Number(Math.max(0.01, op.price + dPrice).toFixed(2))
          };
        });
      }
      renderAll();
      return;
    }

    if (isScalingY && scaleDragStartBounds) {
      const factor = Math.exp((y - scaleDragStartY) * 0.008);
      const mid = (scaleDragStartBounds.minP + scaleDragStartBounds.maxP) / 2;
      const half = Math.max(0.5, ((scaleDragStartBounds.maxP - scaleDragStartBounds.minP) / 2) * factor);
      autoScale = false; manualPriceBounds = { minP: Math.max(0.01, mid - half), maxP: mid + half };
      renderAll(); return;
    }

    if (activeTool === 'cursor' && !isPanning) {
      if (isOnPriceAxis(x)) mainCanvas.style.cursor = 'ns-resize';
      else if (!hideDrawings && selectedDrawingIdx != null && hitTestHandle(x, y, selectedDrawingIdx, rng) >= 0) mainCanvas.style.cursor = 'grab';
      else if (!hideDrawings && hitTestDrawing(x, y, rng) != null) mainCanvas.style.cursor = 'move';
      else mainCanvas.style.cursor = 'crosshair';
    }

    if (isPanning && activeTool === 'cursor') {
      const dx = x - panStartX;
      const dy = y - panStartY;
      if (Math.hypot(dx, dy) > 4) panMoved = true;
      const step = (chartW - getPadL() - getPadR()) / Math.max(1, rng.len);
      viewEnd = Math.max(rng.len, Math.min(getMaxEnd(), panStartEnd - Math.round(dx / Math.max(1, step))));
      if (panStartBounds && (panVerticalActive || Math.abs(dy) > 10)) {
        panVerticalActive = true;
        const plotH = Math.max(1, mainH - MAIN_PAD_T - MAIN_PAD_B);
        const span = Math.max(1e-4, panStartBounds.maxP - panStartBounds.minP);
        const dir = invertScale ? -1 : 1;
        const deltaP = dir * (dy / plotH) * span;
        autoScale = false;
        const nextMin = Math.max(0.01, panStartBounds.minP + deltaP);
        manualPriceBounds = { minP: nextMin, maxP: Math.max(nextMin + 0.01, panStartBounds.maxP + deltaP) };
        syncScaleMenuChecks();
      }
    } else if (isBrushing && (activeTool === 'brush' || activeTool === 'highlighter')) {
      draftPts.push(pixelToDataPoint(x, y, rng));
    }
    renderAll();
  });

  subCanvas.addEventListener('mousemove', (e) => {
    hoverPane = 'sub';
    hoverIdx = idxForX(e.clientX - subCanvas.getBoundingClientRect().left, getViewRange());
    renderAll();
  });

  const handleLeave = () => {
    hoverIdx = null; hoverY = null; isPanning = false; isScalingY = false;
    if (pinnedIdx != null) { pinnedIdx = null; candleCard.classList.add('hidden'); }
    renderAll();
  };
  mainCanvas.addEventListener('mouseleave', handleLeave);
  subCanvas.addEventListener('mouseleave', handleLeave);

  mainCanvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    toggleScaleMenu(false); drawMenu.classList.add('hidden');
    colorPopup.classList.add('hidden'); colorPaletteOpen = false;
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;

    if (isOnPriceAxis(x)) { isScalingY = true; scaleDragStartY = y; scaleDragStartBounds = { ...lastRawBounds }; return; }
    const rng = getViewRange();
    const pt = pixelToDataPoint(x, y, rng);

    if (activeTool === 'cursor') {
      panMoved = false;
      // 1) Check if grabbing an anchor handle of selected drawing
      if (!hideDrawings && !lockDrawings && selectedDrawingIdx != null) {
        const hIdx = hitTestHandle(x, y, selectedDrawingIdx, rng);
        if (hIdx >= 0) {
          dragDrawMode = 'handle'; dragDrawIdx = selectedDrawingIdx; dragHandleIdx = hIdx;
          return;
        }
      }
      // 2) Check if grabbing body of an existing drawing to move/select it
      if (!hideDrawings) {
        const hit = hitTestDrawing(x, y, rng);
        if (hit != null) {
          selectedDrawingIdx = hit; syncFloatProps();
          if (!lockDrawings) {
            if (drawings[hit].type === 'pricenote') {
              const pHitIdx = hitTestHandle(x, y, hit, rng, 14);
              dragDrawMode = 'handle';
              dragDrawIdx = hit;
              dragHandleIdx = pHitIdx >= 0 ? pHitIdx : 1;
            } else {
              dragDrawMode = 'move'; dragDrawIdx = hit;
              dragStartDataPt = pt;
              dragOrigPoints = (drawings[hit].points || []).map(p => ({ ...p }));
            }
          }
          renderAll();
          return;
        }
      }
      isPanning = true; panStartX = x; panStartY = y; panStartEnd = viewEnd;
      panStartBounds = { ...lastRawBounds }; panVerticalActive = false;
      return;
    }

    if (activeTool === 'brush' || activeTool === 'highlighter') { isBrushing = true; draftPts = [pt]; return; }
    const meta = TOOL_META[activeTool];
    if (!meta) return;

    if (meta.pts === 1) {
      if (isTextType(activeTool)) {
        openInlineTextEditor({ mode: 'create', type: activeTool, pt }, x, y, activeTool === 'text' ? '新增文字' : (activeTool === 'pricenote' ? '' : '筆記'));
        return;
      }
      drawings.push({ type: activeTool, color: activeColor, points: [pt] });
      selectedDrawingIdx = drawings.length - 1; syncFloatProps();
      redoStack = []; persistDrawings(); draftPts = []; setTool('cursor'); return;
    }

    draftPts.push(pt);
    if (meta.pts > 1 && draftPts.length >= meta.pts) {
      drawings.push({ type: activeTool, color: activeTool === 'measure' ? '#38bdf8' : activeColor, points: draftPts });
      selectedDrawingIdx = drawings.length - 1; syncFloatProps();
      if (activeTool !== 'measure') { redoStack = []; persistDrawings(); }
      draftPts = []; setTool('cursor');
    } else renderAll();
  });

  window.addEventListener('mouseup', () => {
    if (dragDrawMode) {
      dragDrawMode = null; dragDrawIdx = null; dragHandleIdx = -1; dragStartDataPt = null; dragOrigPoints = null;
      persistDrawings();
    }
    if (isBrushing) {
      isBrushing = false;
      if (draftPts.length >= 2) { drawings.push({ type: activeTool, color: activeColor, points: draftPts }); redoStack = []; persistDrawings(); }
      draftPts = []; renderAll();
    }
    isPanning = false; isScalingY = false;
  });

  mainCanvas.addEventListener('click', (e) => {
    if (activeTool !== 'cursor' || panMoved) return;
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    if (isOnPriceAxis(x)) return;
    const rng = getViewRange();
    if (!hideDrawings && hitTestDrawing(x, y, rng) != null) return;

    selectedDrawingIdx = null; syncFloatProps();
    const clickedIdx = idxForX(x, rng);
    if (clickedIdx >= series.length) {
      pinnedIdx = null; candleCard.classList.add('hidden'); renderAll(); return;
    }
    pinnedIdx = (pinnedIdx === clickedIdx) ? null : clickedIdx;
    renderCandlePopup(); renderAll();
  });

  // Inline text editor confirm / cancel
  root.querySelector('#tv-inline-ok')?.addEventListener('click', commitInlineTextEditor);
  inlineInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commitInlineTextEditor(); }
    else if (e.key === 'Escape') { activeEditorInfo = null; inlineEditor.classList.add('hidden'); }
  });

  // Floating selected-drawing properties toolbar events
  root.querySelector('#tv-fp-color-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    colorPaletteOpen = !colorPaletteOpen;
    colorPopup.classList.toggle('hidden', !colorPaletteOpen);
  });
  root.querySelector('#tv-fp-width')?.addEventListener('change', (e) => {
    if (selectedDrawingIdx != null && drawings[selectedDrawingIdx]) {
      drawings[selectedDrawingIdx].width = Number(e.target.value); persistDrawings(); renderAll();
    }
  });
  root.querySelector('#tv-fp-dash')?.addEventListener('click', () => {
    if (selectedDrawingIdx != null && drawings[selectedDrawingIdx]) {
      drawings[selectedDrawingIdx].dashed = !drawings[selectedDrawingIdx].dashed; persistDrawings(); syncFloatProps(); renderAll();
    }
  });
  root.querySelector('#tv-fp-fontsize')?.addEventListener('change', (e) => {
    if (selectedDrawingIdx != null && drawings[selectedDrawingIdx]) {
      drawings[selectedDrawingIdx].fontSize = Number(e.target.value); persistDrawings(); renderAll();
    }
  });
  root.querySelector('#tv-fp-bold')?.addEventListener('click', () => {
    if (selectedDrawingIdx != null && drawings[selectedDrawingIdx]) {
      drawings[selectedDrawingIdx].bold = !(drawings[selectedDrawingIdx].bold ?? true); persistDrawings(); syncFloatProps(); renderAll();
    }
  });
  root.querySelector('#tv-fp-bg')?.addEventListener('click', () => {
    if (selectedDrawingIdx != null && drawings[selectedDrawingIdx]) {
      drawings[selectedDrawingIdx].showBg = !(drawings[selectedDrawingIdx].showBg ?? true); persistDrawings(); syncFloatProps(); renderAll();
    }
  });
  root.querySelector('#tv-fp-edit')?.addEventListener('click', () => {
    if (selectedDrawingIdx != null && drawings[selectedDrawingIdx]) {
      const px = pointToPixel(drawings[selectedDrawingIdx].points[0], getViewRange());
      openInlineTextEditor({ mode: 'edit', idx: selectedDrawingIdx }, px?.x || 120, px?.y || 120, drawings[selectedDrawingIdx].text || '');
    }
  });
  root.querySelector('#tv-fp-del')?.addEventListener('click', deleteSelectedDrawing);

  // Zoom buttons (+/-) for easy single-handed mobile zooming
  const zoomBy = (factor) => {
    const minBars = 12;
    const maxBars = Math.max(minBars, series.length + 120);
    visibleCount = Math.max(minBars, Math.min(maxBars, Math.round(visibleCount * factor)));
    viewEnd = Math.max(visibleCount, Math.min(getMaxEnd(), viewEnd));
    renderAll();
  };
  root.querySelector('#tv-zoom-in-btn')?.addEventListener('click', () => zoomBy(0.75));
  root.querySelector('#tv-zoom-out-btn')?.addEventListener('click', () => zoomBy(1.33));

  // Mobile drawing toolbar toggle
  const mobileToolsBtn = root.querySelector('#tv-mobile-tools-btn');
  const leftToolsEl = root.querySelector('#tv-left-tools');
  mobileToolsBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    toolsOpenMobile = !toolsOpenMobile;
    leftToolsEl?.classList.toggle('mobile-open', toolsOpenMobile);
    mobileToolsBtn.classList.toggle('active', toolsOpenMobile);
    mobileToolsBtn.textContent = toolsOpenMobile ? '✕ 收起工具' : '✎ 畫線';
    setTimeout(() => { layoutSizes(); renderAll(); }, 20);
  });

  // Mobile Touch Gestures: 1-finger pan / drag drawing, independent X-axis & Y-axis 2-finger pinch zoom, double-tap axis reset, tap candle card, long-press menu
  let touchPinchStartDist = 0;
  let touchPinchStartCount = 90;
  let touchPinchMode = null; // null | 'x' | 'y'
  let touchPinchStartBounds = null;
  let lastAxisTapTs = 0;
  let touchStartX = 0;
  let touchStartY = 0;
  let touchMoved = false;
  let touchLongPressTimer = null;
  let touchLongPressed = false;
  let lastTouchPt = null;

  const clearLongPress = () => {
    if (touchLongPressTimer) { clearTimeout(touchLongPressTimer); touchLongPressTimer = null; }
  };

  mainCanvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      clearLongPress();
      isPanning = false; dragDrawMode = null; isScalingY = false; isBrushing = false;
      const p1 = e.touches[0], p2 = e.touches[1];
      const tp1 = getCanvasPoint(mainCanvas, p1.clientX, p1.clientY);
      const tp2 = getCanvasPoint(mainCanvas, p2.clientX, p2.clientY);
      const onAxisPinch = isOnPriceAxis(tp1.x) || isOnPriceAxis(tp2.x) || isOnPriceAxis((tp1.x + tp2.x) / 2);
      if (onAxisPinch) {
        touchPinchMode = 'y';
        const dy = Math.abs(tp2.y - tp1.y);
        touchPinchStartDist = Math.max(12, dy > 10 ? dy : Math.hypot(tp2.x - tp1.x, tp2.y - tp1.y));
        touchPinchStartBounds = { ...lastRawBounds };
      } else {
        touchPinchMode = 'x';
        touchPinchStartDist = Math.max(12, Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY));
        touchPinchStartCount = visibleCount;
      }
      return;
    }
    if (e.touches.length !== 1) return;
    e.preventDefault();
    toggleScaleMenu(false); drawMenu.classList.add('hidden');
    colorPopup.classList.add('hidden'); colorPaletteOpen = false;
    symPop?.classList.add('hidden');

    const t = e.touches[0];
    const { x, y } = getCanvasPoint(mainCanvas, t.clientX, t.clientY);
    touchStartX = x; touchStartY = y; touchMoved = false; touchLongPressed = false;
    lastTouchPt = { x, y };

    const rng = getViewRange();
    const pt = pixelToDataPoint(x, y, rng);
    hoverPane = 'main';
    hoverIdx = idxForX(x, rng);
    hoverY = y;

    if (isOnPriceAxis(x)) {
      // On touch/mobile devices, ignore single-finger drag on the right price axis so thumbs never accidentally distort K-bar scale!
      isPanning = true; panStartX = x; panStartY = y; panStartEnd = viewEnd;
      panStartBounds = { ...lastRawBounds }; panVerticalActive = false;
      return;
    }

    clearLongPress();
    touchLongPressTimer = setTimeout(() => {
      if (touchMoved) return;
      touchLongPressed = true;
      if (!hideDrawings) {
        const hit = hitTestDrawing(x, y, rng, 20);
        if (hit != null) {
          selectedDrawingIdx = hit; syncFloatProps();
          const dmEdit = drawMenu.querySelector('#tv-dm-edit');
          if (dmEdit) dmEdit.style.display = isTextType(drawings[hit].type) ? 'flex' : 'none';
          drawMenu.style.left = `${Math.max(8, Math.min(chartW - 190, x))}px`;
          drawMenu.style.top = `${Math.max(8, Math.min(mainH - 170, y))}px`;
          drawMenu.classList.remove('hidden');
          renderAll();
          return;
        }
      }
      if (hoverIdx < series.length) {
        pinnedIdx = hoverIdx;
        renderCandlePopup();
        renderAll();
      }
    }, 480);

    if (activeTool === 'cursor') {
      if (!hideDrawings && !lockDrawings && selectedDrawingIdx != null) {
        const hIdx = hitTestHandle(x, y, selectedDrawingIdx, rng, 22);
        if (hIdx >= 0) {
          dragDrawMode = 'handle'; dragDrawIdx = selectedDrawingIdx; dragHandleIdx = hIdx;
          return;
        }
      }
      if (!hideDrawings) {
        const hit = hitTestDrawing(x, y, rng, 18);
        if (hit != null) {
          selectedDrawingIdx = hit; syncFloatProps();
          if (!lockDrawings) {
            if (drawings[hit].type === 'pricenote') {
              const pHitIdx = hitTestHandle(x, y, hit, rng, 22);
              dragDrawMode = 'handle';
              dragDrawIdx = hit;
              dragHandleIdx = pHitIdx >= 0 ? pHitIdx : 1;
            } else {
              dragDrawMode = 'move'; dragDrawIdx = hit;
              dragStartDataPt = pt;
              dragOrigPoints = (drawings[hit].points || []).map(p => ({ ...p }));
            }
          }
          renderAll();
          return;
        }
      }
      isPanning = true; panStartX = x; panStartY = y; panStartEnd = viewEnd;
      panStartBounds = { ...lastRawBounds }; panVerticalActive = false;
      return;
    }

    if (activeTool === 'brush' || activeTool === 'highlighter') {
      clearLongPress();
      isBrushing = true; draftPts = [pt];
    }
  }, { passive: false });

  mainCanvas.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && touchPinchStartDist > 0) {
      e.preventDefault();
      clearLongPress();
      const p1 = e.touches[0], p2 = e.touches[1];
      if (touchPinchMode === 'y' && touchPinchStartBounds) {
        // Independent Y-axis price spacing zoom (never changes X-axis time range!)
        const tp1 = getCanvasPoint(mainCanvas, p1.clientX, p1.clientY);
        const tp2 = getCanvasPoint(mainCanvas, p2.clientX, p2.clientY);
        const dy = Math.abs(tp2.y - tp1.y);
        const dist = Math.max(12, dy > 10 ? dy : Math.hypot(tp2.x - tp1.x, tp2.y - tp1.y));
        const scale = Math.max(0.15, Math.min(6, touchPinchStartDist / dist));
        const span = Math.max(1e-4, touchPinchStartBounds.maxP - touchPinchStartBounds.minP);
        const mid = (touchPinchStartBounds.maxP + touchPinchStartBounds.minP) / 2;
        const newHalf = (span * scale) / 2;
        autoScale = false;
        const nextMin = Math.max(0.01, mid - newHalf);
        manualPriceBounds = { minP: nextMin, maxP: Math.max(nextMin + 0.01, mid + newHalf) };
        syncScaleMenuChecks();
        renderAll();
        return;
      }
      // Main chart X-axis time zoom (never modifies Y-axis bounds!)
      const dist = Math.max(12, Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY));
      const scale = touchPinchStartDist / dist;
      const minBars = 12;
      const maxBars = Math.max(minBars, series.length + 120);
      visibleCount = Math.max(minBars, Math.min(maxBars, Math.round(touchPinchStartCount * scale)));
      viewEnd = Math.max(visibleCount, Math.min(getMaxEnd(), viewEnd));
      renderAll();
      return;
    }
    if (e.touches.length !== 1) return;
    e.preventDefault();
    const t = e.touches[0];
    const { x, y } = getCanvasPoint(mainCanvas, t.clientX, t.clientY);
    lastTouchPt = { x, y };
    if (Math.hypot(x - touchStartX, y - touchStartY) > 6) {
      touchMoved = true;
      clearLongPress();
    }

    const rng = getViewRange();
    if (dragDrawMode && dragDrawIdx != null && drawings[dragDrawIdx]) {
      const pt = pixelToDataPoint(x, y, rng);
      const d = drawings[dragDrawIdx];
      if (dragDrawMode === 'handle' && dragHandleIdx >= 0 && d.points?.[dragHandleIdx]) {
        if (d.type === 'pricenote' && dragHandleIdx === 0) {
          d.points[0] = snapToBarClose(pt);
        } else {
          d.points[dragHandleIdx] = pt;
        }
      } else if (dragDrawMode === 'move' && dragStartDataPt && dragOrigPoints) {
        const dIdx = pt.idx - dragStartDataPt.idx;
        const dPrice = pt.price - dragStartDataPt.price;
        d.points = dragOrigPoints.map(op => ({ idx: op.idx + dIdx, price: op.price + dPrice }));
      }
      renderAll();
      return;
    }
    if (isScalingY && scaleDragStartBounds) {
      const deltaY = y - scaleDragStartY;
      const span = Math.max(1e-4, scaleDragStartBounds.maxP - scaleDragStartBounds.minP);
      const factor = Math.max(0.2, Math.min(5, Math.exp(deltaY * 0.006)));
      const mid = (scaleDragStartBounds.maxP + scaleDragStartBounds.minP) / 2;
      autoScale = false;
      manualPriceBounds = { minP: mid - (span * factor) / 2, maxP: mid + (span * factor) / 2 };
      syncScaleMenuChecks(); renderAll();
      return;
    }
    if (isBrushing) {
      draftPts.push(pixelToDataPoint(x, y, rng));
      renderAll();
      return;
    }
    if (isPanning) {
      const plotW = Math.max(1, chartW - getPadL() - getPadR());
      const barStep = plotW / Math.max(1, rng.len);
      const deltaBars = Math.round((panStartX - x) / barStep);
      viewEnd = Math.max(rng.len, Math.min(getMaxEnd(), panStartEnd + deltaBars));
      const dy = y - panStartY;
      if (panStartBounds && (panVerticalActive || Math.abs(dy) > 10)) {
        panVerticalActive = true;
        const plotH = Math.max(1, mainH - MAIN_PAD_T - MAIN_PAD_B);
        const span = Math.max(1e-4, panStartBounds.maxP - panStartBounds.minP);
        const dir = invertScale ? -1 : 1;
        const deltaP = dir * (dy / plotH) * span;
        autoScale = false;
        const nextMin = Math.max(0.01, panStartBounds.minP + deltaP);
        manualPriceBounds = { minP: nextMin, maxP: Math.max(nextMin + 0.01, panStartBounds.maxP + deltaP) };
        syncScaleMenuChecks();
      }
      renderAll();
      return;
    }
    hoverPane = 'main';
    hoverIdx = idxForX(x, rng);
    hoverY = y;
    renderAll();
  }, { passive: false });

  const endTouch = () => {
    clearLongPress();
    if (dragDrawMode) {
      dragDrawMode = null; dragDrawIdx = null; dragHandleIdx = -1; dragStartDataPt = null; dragOrigPoints = null;
      persistDrawings();
    }
    if (isBrushing) {
      isBrushing = false;
      if (draftPts.length >= 2) { drawings.push({ type: activeTool, color: activeColor, points: draftPts }); redoStack = []; persistDrawings(); }
      draftPts = []; renderAll();
    }
    const wasPinching = touchPinchStartDist > 0;
    touchPinchStartDist = 0;
    touchPinchMode = null;
    touchPinchStartBounds = null;
    const wasPanning = isPanning;
    isPanning = false; isScalingY = false;

    // Treat short stationary single-finger touch as a tap
    if (!wasPinching && !touchMoved && !touchLongPressed && lastTouchPt) {
      const { x, y } = lastTouchPt;
      if (isOnPriceAxis(x)) {
        const now = Date.now();
        if (now - lastAxisTapTs < 360) {
          lastAxisTapTs = 0;
          autoScale = true;
          manualPriceBounds = null;
          syncScaleMenuChecks();
          renderAll();
          showToast('已恢復價格自動縮放');
        } else {
          lastAxisTapTs = now;
        }
        lastTouchPt = null;
        return;
      }
      const rng = getViewRange();
      const pt = pixelToDataPoint(x, y, rng);
      if (activeTool !== 'cursor') {
        const meta = TOOL_META[activeTool];
        if (meta?.pts === 1) {
          if (isTextType(activeTool)) {
            openInlineTextEditor({ mode: 'create', type: activeTool, pt }, x, y, activeTool === 'text' ? '新增文字' : (activeTool === 'pricenote' ? '' : '筆記'));
          } else {
            drawings.push({ type: activeTool, color: activeColor, points: [pt] });
            selectedDrawingIdx = drawings.length - 1; syncFloatProps();
            redoStack = []; persistDrawings(); draftPts = []; setTool('cursor');
          }
        } else if (meta) {
          draftPts.push(pt);
          if (meta.pts > 1 && draftPts.length >= meta.pts) {
            drawings.push({ type: activeTool, color: activeTool === 'measure' ? '#38bdf8' : activeColor, points: draftPts });
            selectedDrawingIdx = drawings.length - 1; syncFloatProps();
            if (activeTool !== 'measure') { redoStack = []; persistDrawings(); }
            draftPts = []; setTool('cursor');
          } else renderAll();
        }
      } else if (wasPanning && !isOnPriceAxis(x)) {
        if (hideDrawings || hitTestDrawing(x, y, rng, 18) == null) {
          selectedDrawingIdx = null; syncFloatProps();
          const clickedIdx = idxForX(x, rng);
          if (clickedIdx >= series.length) {
            pinnedIdx = null; candleCard.classList.add('hidden');
          } else {
            pinnedIdx = (pinnedIdx === clickedIdx) ? null : clickedIdx;
            renderCandlePopup();
          }
          renderAll();
        }
      }
    }
    lastTouchPt = null;
  };
  mainCanvas.addEventListener('touchend', endTouch);
  mainCanvas.addEventListener('touchcancel', endTouch);

  // Splitter drag (mouse + touch)
  let isSplitting = false;
  const applySplitClient = (clientX, clientY) => {
    const colRect = chartCol.getBoundingClientRect();
    const pos = isLandscapeSim ? (clientX - colRect.left) : (clientY - colRect.top);
    const total = isLandscapeSim ? Math.max(180, colRect.width) : Math.max(200, colRect.height);
    mainRatio = Math.max(0.45, Math.min(0.85, pos / total));
    localStorage.setItem(STORAGE_SPLIT_KEY, String(mainRatio.toFixed(2)));
    layoutSizes(); renderAll();
  };
  splitter.addEventListener('mousedown', (e) => { e.preventDefault(); isSplitting = true; document.body.style.userSelect = 'none'; });
  splitter.addEventListener('touchstart', (e) => { e.preventDefault(); isSplitting = true; }, { passive: false });
  window.addEventListener('mousemove', (e) => {
    if (!isSplitting) return;
    applySplitClient(e.clientX, e.clientY);
  });
  window.addEventListener('touchmove', (e) => {
    if (!isSplitting || e.touches.length !== 1) return;
    e.preventDefault();
    applySplitClient(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: false });
  window.addEventListener('mouseup', () => { if (isSplitting) { isSplitting = false; document.body.style.userSelect = ''; } });
  window.addEventListener('touchend', () => { if (isSplitting) isSplitting = false; });

  // Undo / Redo / Right-click menu actions
  const doUndo = () => {
    if (drawings.length > 0) {
      redoStack.push(drawings.pop()); selectedDrawingIdx = null; syncFloatProps(); persistDrawings(); renderAll();
    }
  };
  const doRedo = () => {
    if (redoStack.length > 0) { drawings.push(redoStack.pop()); persistDrawings(); renderAll(); }
  };
  root.querySelector('#tv-undo-top')?.addEventListener('click', doUndo);
  root.querySelector('#tv-redo-top')?.addEventListener('click', doRedo);
  root.querySelector('#tv-del-sel-btn')?.addEventListener('click', deleteSelectedDrawing);
  root.querySelector('#tv-dm-delete')?.addEventListener('click', (e) => { e.stopPropagation(); deleteSelectedDrawing(); });
  root.querySelector('#tv-dm-cancel')?.addEventListener('click', (e) => { e.stopPropagation(); selectedDrawingIdx = null; syncFloatProps(); drawMenu.classList.add('hidden'); renderAll(); });
  root.querySelector('#tv-dm-edit')?.addEventListener('click', (e) => {
    e.stopPropagation(); drawMenu.classList.add('hidden');
    if (selectedDrawingIdx != null && drawings[selectedDrawingIdx]) {
      const px = pointToPixel(drawings[selectedDrawingIdx].points[0], getViewRange());
      openInlineTextEditor({ mode: 'edit', idx: selectedDrawingIdx }, px?.x || 120, px?.y || 120, drawings[selectedDrawingIdx].text || '');
    }
  });
  root.querySelector('#tv-dm-color')?.addEventListener('click', (e) => {
    e.stopPropagation(); drawMenu.classList.add('hidden');
    colorPaletteOpen = true; colorPopup.classList.remove('hidden');
  });
  root.querySelector('#tv-dm-style')?.addEventListener('click', (e) => {
    e.stopPropagation(); drawMenu.classList.add('hidden'); syncFloatProps();
    showToast('已顯示上方浮動屬性列，可直接調整粗細／字體大小／粗體／虛線');
  });

  // Unified Main-Indicator Settings Modal (均線 / 布林通道 / ATR通道 / SAR)
  const mainModal = root.querySelector('#tv-main-ind-modal');
  const mimBody = root.querySelector('#tv-mim-body');
  let mimTab = 'ma';
  let mimDraft = null;

  const renderMainModalBody = () => {
    if (!mimDraft || !mimBody) return;
    if (mimTab === 'ma') {
      mimBody.innerHTML = `
        <div style="font-size:12px;color:#94a3b8;">最多可勾選 5 條均線，各自選擇公式（SMA / EMA / WMA）、週期與顏色：</div>
        ${mimDraft.mas.map((m, i) => `
          <div class="tv-main-ma-row">
            <label class="tv-im-check"><input type="checkbox" data-ma-idx="${i}" data-ma-field="enabled" ${m.enabled ? 'checked' : ''} /><span>線 ${i + 1}</span></label>
            <select data-ma-idx="${i}" data-ma-field="type" class="tv-im-sel">
              <option value="SMA" ${m.type === 'SMA' ? 'selected' : ''}>SMA</option>
              <option value="EMA" ${m.type === 'EMA' ? 'selected' : ''}>EMA</option>
              <option value="WMA" ${m.type === 'WMA' ? 'selected' : ''}>WMA</option>
            </select>
            <input type="number" min="2" max="500" data-ma-idx="${i}" data-ma-field="period" value="${m.period}" class="tv-im-num" style="width:74px;" />
            <input type="color" data-ma-idx="${i}" data-ma-field="color" value="${esc(m.color)}" class="tv-im-color" />
          </div>
        `).join('')}
      `;
      mimBody.querySelectorAll('[data-ma-idx]').forEach(el => {
        const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(ev, () => {
          const i = Number(el.dataset.maIdx);
          const f = el.dataset.maField;
          mimDraft.mas[i][f] = el.type === 'checkbox' ? el.checked : (f === 'period' ? Number(el.value) : el.value);
        });
      });
    } else if (mimTab === 'bb') {
      const bb = mimDraft.bb;
      mimBody.innerHTML = `
        <label class="tv-im-check"><input type="checkbox" data-bb="enabled" ${bb.enabled ? 'checked' : ''} /><strong>啟用布林通道（Bollinger Bands）</strong></label>
        <div class="tv-im-row"><span>天數 (Period)</span><input type="number" min="2" max="200" data-bb="period" value="${bb.period}" class="tv-im-num" /></div>
        <div class="tv-im-row"><span>乘數 (Multiplier)</span><input type="number" min="0.1" max="10" step="0.1" data-bb="mult" value="${bb.mult}" class="tv-im-num" /></div>
        <div class="tv-im-style-row"><span>上軌顏色</span><input type="color" data-bb="upperColor" value="${esc(bb.upperColor)}" class="tv-im-color" /></div>
        <div class="tv-im-style-row"><span>中軌顏色</span><input type="color" data-bb="midColor" value="${esc(bb.midColor)}" class="tv-im-color" /></div>
        <div class="tv-im-style-row"><span>下軌顏色</span><input type="color" data-bb="lowerColor" value="${esc(bb.lowerColor)}" class="tv-im-color" /></div>
      `;
      mimBody.querySelectorAll('[data-bb]').forEach(el => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
        const k = el.dataset.bb;
        bb[k] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? Number(el.value) : el.value);
      }));
    } else if (mimTab === 'atr') {
      const atr = mimDraft.atr;
      mimBody.innerHTML = `
        <label class="tv-im-check"><input type="checkbox" data-atr="enabled" ${atr.enabled ? 'checked' : ''} /><strong>啟用 ATR 通道（EMA ± 乘數×ATR）</strong></label>
        <div class="tv-im-row"><span>週期 (Period)</span><input type="number" min="2" max="200" data-atr="period" value="${atr.period}" class="tv-im-num" /></div>
        <div class="tv-im-row"><span>乘數 (Multiplier)</span><input type="number" min="0.1" max="10" step="0.1" data-atr="mult" value="${atr.mult}" class="tv-im-num" /></div>
        <div class="tv-im-style-row"><span>上軌顏色</span><input type="color" data-atr="upperColor" value="${esc(atr.upperColor)}" class="tv-im-color" /></div>
        <div class="tv-im-style-row"><span>中軌顏色</span><input type="color" data-atr="midColor" value="${esc(atr.midColor)}" class="tv-im-color" /></div>
        <div class="tv-im-style-row"><span>下軌顏色</span><input type="color" data-atr="lowerColor" value="${esc(atr.lowerColor)}" class="tv-im-color" /></div>
      `;
      mimBody.querySelectorAll('[data-atr]').forEach(el => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
        const k = el.dataset.atr;
        atr[k] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? Number(el.value) : el.value);
      }));
    } else {
      const sar = mimDraft.sar;
      mimBody.innerHTML = `
        <label class="tv-im-check"><input type="checkbox" data-sar="enabled" ${sar.enabled ? 'checked' : ''} /><strong>啟用 SAR 指標（Parabolic SAR）</strong></label>
        <div class="tv-im-row"><span>起始 (Start)</span><input type="number" min="0.001" max="0.5" step="0.005" data-sar="start" value="${sar.start}" class="tv-im-num" /></div>
        <div class="tv-im-row"><span>增量 (Increment)</span><input type="number" min="0.001" max="0.5" step="0.005" data-sar="step" value="${sar.step}" class="tv-im-num" /></div>
        <div class="tv-im-row"><span>最大值 (Max)</span><input type="number" min="0.01" max="1" step="0.01" data-sar="max" value="${sar.max}" class="tv-im-num" /></div>
        <div class="tv-im-style-row"><span>指標點顏色</span><input type="color" data-sar="color" value="${esc(sar.color)}" class="tv-im-color" /></div>
      `;
      mimBody.querySelectorAll('[data-sar]').forEach(el => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => {
        const k = el.dataset.sar;
        sar[k] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? Number(el.value) : el.value);
      }));
    }
  };

  root.querySelector('#tv-main-cfg-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    mimDraft = cloneSubCfg(mainCfg);
    mimTab = 'ma';
    mainModal?.querySelectorAll('.tv-mim-tab').forEach(b => b.classList.toggle('active', b.dataset.mimTab === mimTab));
    renderMainModalBody();
    mainModal?.classList.remove('hidden');
  });
  root.querySelector('#tv-mim-close')?.addEventListener('click', () => mainModal?.classList.add('hidden'));
  root.querySelector('#tv-mim-cancel')?.addEventListener('click', () => mainModal?.classList.add('hidden'));
  mainModal?.addEventListener('click', (e) => { if (e.target === mainModal) mainModal.classList.add('hidden'); });
  mainModal?.querySelectorAll('.tv-mim-tab').forEach(btn => btn.addEventListener('click', () => {
    mimTab = btn.dataset.mimTab;
    mainModal.querySelectorAll('.tv-mim-tab').forEach(b => b.classList.toggle('active', b.dataset.mimTab === mimTab));
    renderMainModalBody();
  }));
  root.querySelector('#tv-mim-reset')?.addEventListener('click', () => {
    mimDraft = cloneSubCfg(DEFAULT_MAIN_CFG);
    renderMainModalBody();
  });
  root.querySelector('#tv-mim-ok')?.addEventListener('click', () => {
    if (mimDraft) {
      mainCfg = cloneSubCfg(mimDraft);
      try { localStorage.setItem(STORAGE_MAIN_CFG_KEY, JSON.stringify(mainCfg)); } catch {}
      renderAll();
    }
    mainModal?.classList.add('hidden');
  });
  root.querySelectorAll('.tv-tf-btn').forEach(btn => btn.addEventListener('click', () => switchTimeframe(btn.dataset.tf)));
  root.querySelectorAll('.tv-range-btn').forEach(btn => btn.addEventListener('click', () => applyQuickRange(btn.dataset.range)));
  root.querySelector('[data-tool="cursor"]')?.addEventListener('click', () => setTool('cursor'));
  root.querySelector('[data-tool="measure"]')?.addEventListener('click', () => setTool('measure'));

  root.querySelector('#tv-magnet-btn')?.addEventListener('click', (e) => {
    magnetOn = !magnetOn; e.currentTarget.classList.toggle('active', magnetOn);
    showToast(magnetOn ? '磁鐵模式已開啟' : '磁鐵模式已關閉');
  });
  root.querySelector('#tv-lock-btn')?.addEventListener('click', (e) => {
    lockDrawings = !lockDrawings; e.currentTarget.classList.toggle('active', lockDrawings);
    e.currentTarget.textContent = lockDrawings ? '🔒' : '🔓';
  });
  root.querySelector('#tv-eye-btn')?.addEventListener('click', (e) => {
    hideDrawings = !hideDrawings; e.currentTarget.classList.toggle('active', hideDrawings); renderAll();
  });

  root.querySelectorAll('.tv-group-trigger').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation(); colorPaletteOpen = false; colorPopup.classList.add('hidden');
    openFlyoutId = openFlyoutId === btn.dataset.groupBtn ? null : btn.dataset.groupBtn;
    root.querySelectorAll('.tv-flyout').forEach(f => f.classList.toggle('hidden', f.dataset.flyout !== openFlyoutId));
  }));
  root.querySelectorAll('.tv-flyout-item').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); setTool(btn.dataset.tool); }));

  root.querySelector('#tv-color-btn')?.addEventListener('click', (e) => {
    e.stopPropagation(); openFlyoutId = null;
    root.querySelectorAll('.tv-flyout').forEach(f => f.classList.add('hidden'));
    colorPaletteOpen = !colorPaletteOpen; colorPopup.classList.toggle('hidden', !colorPaletteOpen);
  });
  colorPopup.querySelectorAll('.tv-swatch').forEach(sw => sw.addEventListener('click', (e) => {
    e.stopPropagation(); activeColor = sw.dataset.color; colorPreview.style.background = activeColor;
    colorPopup.querySelectorAll('.tv-swatch').forEach(x => x.classList.toggle('active', x === sw));
    if (selectedDrawingIdx != null && drawings[selectedDrawingIdx]) {
      drawings[selectedDrawingIdx].color = activeColor; persistDrawings(); syncFloatProps(); renderAll();
    }
    colorPaletteOpen = false; colorPopup.classList.add('hidden');
  }));

  root.querySelector('#tv-clear-btn')?.addEventListener('click', () => {
    if (lockDrawings) { showToast('目前已鎖定繪圖，請先解鎖'); return; }
    if (drawings.length > 0 && window.confirm('確定要清除這張圖表上的全部畫線與註記嗎？')) {
      drawings = []; selectedDrawingIdx = null; syncFloatProps(); redoStack = []; persistDrawings(); renderAll();
    }
  });

  root.querySelector('#tv-scale-gear-btn')?.addEventListener('click', (e) => { e.stopPropagation(); toggleScaleMenu(null); });
  scaleMenu.querySelectorAll('[data-sm-act]').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation(); const act = btn.dataset.smAct;
    if (act === 'reset') resetScaleAndView();
    else if (act === 'auto') { autoScale = !autoScale; if (autoScale) manualPriceBounds = null; }
    else if (act === 'invert') invertScale = !invertScale;
    else if (act === 'axis-side') { axisSide = axisSide === 'right' ? 'left' : 'right'; layoutSizes(); }
    syncScaleMenuChecks(); renderAll(); toggleScaleMenu(false);
  }));
  scaleMenu.querySelectorAll('[data-sm-mode]').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation(); scaleMode = btn.dataset.smMode; autoScale = true; manualPriceBounds = null;
    syncScaleMenuChecks(); renderAll(); toggleScaleMenu(false);
  }));

  root.querySelector('#tv-sub-sel')?.addEventListener('change', (e) => { subType = e.target.value; renderAll(); });

  // TradingView-style Sub-Indicator Settings Modal (輸入 / 樣式)
  const indModal = root.querySelector('#tv-ind-modal');
  const imTitle = root.querySelector('#tv-im-title');
  const imBody = root.querySelector('#tv-im-body');
  let imTab = 'inputs';
  let imDraft = null;

  const styleRowHtml = (lbl, showKey, colorKey, widthKey, dashKey) => `
    <div class="tv-im-style-row">
      <label class="tv-im-check">
        ${showKey ? `<input type="checkbox" data-draft-chk="${showKey}" ${imDraft[showKey] ? 'checked' : ''} />` : ''}
        <span>${lbl}</span>
      </label>
      <div class="tv-im-style-ctrls">
        ${colorKey ? `<input type="color" data-draft-val="${colorKey}" value="${esc(imDraft[colorKey])}" class="tv-im-color" />` : ''}
        ${widthKey ? `<select data-draft-num="${widthKey}" class="tv-im-sel">${[1, 1.5, 2, 3, 4].map(w => `<option value="${w}" ${Number(imDraft[widthKey]) === w ? 'selected' : ''}>${w}px</option>`).join('')}</select>` : ''}
        ${dashKey ? `<select data-draft-val="${dashKey}" class="tv-im-sel"><option value="solid" ${imDraft[dashKey] === 'solid' ? 'selected' : ''}>實線</option><option value="dashed" ${imDraft[dashKey] === 'dashed' ? 'selected' : ''}>虛線</option><option value="dotted" ${imDraft[dashKey] === 'dotted' ? 'selected' : ''}>點線</option></select>` : ''}
      </div>
    </div>
  `;

  const renderIndModalBody = () => {
    if (!imDraft || !imBody) return;
    if (imTab === 'inputs') {
      if (subType === 'kd') {
        imBody.innerHTML = `
          <div class="tv-im-row"><span>K 週期 (RSV length)</span><input type="number" min="2" max="200" data-draft-num="kPeriod" value="${imDraft.kPeriod}" class="tv-im-num" /></div>
          <div class="tv-im-row"><span>K 平滑 (%K smoothing)</span><input type="number" min="1" max="50" data-draft-num="kSmooth" value="${imDraft.kSmooth}" class="tv-im-num" /></div>
          <div class="tv-im-row"><span>D 平滑 (%D smoothing)</span><input type="number" min="1" max="50" data-draft-num="dSmooth" value="${imDraft.dSmooth}" class="tv-im-num" /></div>
        `;
      } else if (subType === 'macd') {
        imBody.innerHTML = `
          <div class="tv-im-row"><span>快線週期 (Fast length)</span><input type="number" min="2" max="200" data-draft-num="fast" value="${imDraft.fast}" class="tv-im-num" /></div>
          <div class="tv-im-row"><span>慢線週期 (Slow length)</span><input type="number" min="3" max="250" data-draft-num="slow" value="${imDraft.slow}" class="tv-im-num" /></div>
          <div class="tv-im-row"><span>訊號線週期 (Signal)</span><input type="number" min="2" max="100" data-draft-num="signal" value="${imDraft.signal}" class="tv-im-num" /></div>
        `;
      } else if (subType === 'rsi') {
        imBody.innerHTML = `
          <div class="tv-im-row"><span>RSI 週期 (Length)</span><input type="number" min="2" max="200" data-draft-num="period" value="${imDraft.period}" class="tv-im-num" /></div>
        `;
      } else if (subType === 'bias') {
        imBody.innerHTML = `
          <div class="tv-im-row"><span>乖離率週期 (均線天數)</span><input type="number" min="2" max="200" data-draft-num="period" value="${imDraft.period}" class="tv-im-num" /></div>
        `;
      } else {
        imBody.innerHTML = `
          <div class="tv-im-row"><span>均量線週期 (MA length)</span><input type="number" min="2" max="200" data-draft-num="maPeriod" value="${imDraft.maPeriod}" class="tv-im-num" /></div>
        `;
      }
    } else {
      if (subType === 'kd') {
        imBody.innerHTML =
          styleRowHtml('K 線', 'showK', 'kColor', 'kWidth', 'kDash') +
          styleRowHtml('D 線', 'showD', 'dColor', 'dWidth', 'dDash') +
          styleRowHtml('水平參考線 (20/50/80)', 'showLevels', 'levelColor', null, null);
      } else if (subType === 'macd') {
        imBody.innerHTML =
          styleRowHtml('DIF 快線', 'showDif', 'difColor', 'difWidth', 'difDash') +
          styleRowHtml('DEA 慢線', 'showDea', 'deaColor', 'deaWidth', 'deaDash') +
          styleRowHtml('柱狀圖 (正值紅)', 'showHist', 'upColor', null, null) +
          styleRowHtml('柱狀圖 (負值綠)', null, 'downColor', null, null);
      } else if (subType === 'rsi') {
        imBody.innerHTML =
          styleRowHtml('RSI 曲線', 'showLine', 'lineColor', 'lineWidth', 'lineDash') +
          styleRowHtml('水平參考線 (30/50/70)', 'showLevels', 'levelColor', null, null);
      } else if (subType === 'bias') {
        imBody.innerHTML =
          styleRowHtml('乖離率曲線 (%)', 'showLine', 'lineColor', 'lineWidth', 'lineDash') +
          styleRowHtml('水平參考線 (-5%/0%/+5%)', 'showLevels', 'levelColor', null, null);
      } else {
        imBody.innerHTML =
          styleRowHtml('上漲量柱', null, 'upColor', null, null) +
          styleRowHtml('下跌量柱', null, 'downColor', null, null) +
          styleRowHtml('均量線', 'showMa', 'maColor', 'maWidth', 'maDash');
      }
    }
    imBody.querySelectorAll('[data-draft-num]').forEach(el => el.addEventListener('input', () => {
      imDraft[el.dataset.draftNum] = Number(el.value);
    }));
    imBody.querySelectorAll('[data-draft-val]').forEach(el => el.addEventListener('input', () => {
      imDraft[el.dataset.draftVal] = el.value;
    }));
    imBody.querySelectorAll('[data-draft-chk]').forEach(el => el.addEventListener('change', () => {
      imDraft[el.dataset.draftChk] = el.checked;
    }));
  };

  const openIndModal = () => {
    const names = { kd: 'KD 指標設定', macd: 'MACD 指標設定', rsi: 'RSI 指標設定', bias: '乖離率 BIAS 設定', vol: '成交量 指標設定' };
    if (imTitle) imTitle.textContent = names[subType] || '指標設定';
    imDraft = cloneSubCfg(subCfg[subType]);
    imTab = 'inputs';
    indModal?.querySelectorAll('.tv-im-tab').forEach(b => b.classList.toggle('active', b.dataset.imTab === imTab));
    renderIndModalBody();
    indModal?.classList.remove('hidden');
  };

  root.querySelector('#tv-sub-cfg-btn')?.addEventListener('click', (e) => { e.stopPropagation(); openIndModal(); });
  root.querySelector('#tv-im-close')?.addEventListener('click', () => indModal?.classList.add('hidden'));
  root.querySelector('#tv-im-cancel')?.addEventListener('click', () => indModal?.classList.add('hidden'));
  indModal?.addEventListener('click', (e) => { if (e.target === indModal) indModal.classList.add('hidden'); });
  indModal?.querySelectorAll('.tv-im-tab').forEach(btn => btn.addEventListener('click', () => {
    imTab = btn.dataset.imTab;
    indModal.querySelectorAll('.tv-im-tab').forEach(b => b.classList.toggle('active', b.dataset.imTab === imTab));
    renderIndModalBody();
  }));
  root.querySelector('#tv-im-reset')?.addEventListener('click', () => {
    imDraft = cloneSubCfg(DEFAULT_SUB_CFG[subType]);
    renderIndModalBody();
  });
  root.querySelector('#tv-im-ok')?.addEventListener('click', () => {
    if (imDraft) {
      subCfg[subType] = { ...subCfg[subType], ...imDraft };
      try { localStorage.setItem(STORAGE_SUB_CFG_KEY, JSON.stringify(subCfg)); } catch {}
      refreshSubSelectLabels();
      renderAll();
    }
    indModal?.classList.add('hidden');
  });

  const setShowSubPane = (show) => {
    showSubPane = Boolean(show);
    localStorage.setItem(STORAGE_SHOW_SUB_KEY, showSubPane ? '1' : '0');
    subPane.classList.toggle('hidden', !showSubPane);
    splitter.classList.toggle('hidden', !showSubPane);
    root.querySelector('#tv-add-sub-btn')?.classList.toggle('hidden', showSubPane);
    autoScale = true;
    manualPriceBounds = null;
    syncScaleMenuChecks();
    layoutSizes();
    renderAll();
  };
  root.querySelector('#tv-sub-close-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    setShowSubPane(false);
  });
  root.querySelector('#tv-add-sub-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    setShowSubPane(true);
  });
  root.querySelector('#tv-reset-btn')?.addEventListener('click', resetScaleAndView);

  const fsBtn = root.querySelector('#tv-fs-btn');
  const rotateBtn = root.querySelector('#tv-rotate-btn');

  const exitLandscape = () => {
    isLandscapeSim = false;
    root.classList.remove('tv-landscape-sim');
    if (rotateBtn) {
      rotateBtn.textContent = '↻ 橫向';
      rotateBtn.classList.remove('active');
    }
    try { screen.orientation?.unlock?.(); } catch {}
  };

  const relayoutAsync = () => {
    layoutSizes();
    renderAll();
    requestAnimationFrame(() => {
      if (!document.body.contains(root)) return;
      layoutSizes();
      renderAll();
    });
  };

  const toggleLandscape = async () => {
    if (isLandscapeSim) {
      exitLandscape();
      relayoutAsync();
      return;
    }
    // Try native orientation lock on Android Chrome fullscreen first
    let lockedNative = false;
    if (root.requestFullscreen && screen.orientation?.lock) {
      try {
        if (!document.fullscreenElement) await root.requestFullscreen();
        await screen.orientation.lock('landscape');
        lockedNative = true;
      } catch {}
    }
    if (!lockedNative) {
      // Fallback CSS 90° rotated fullscreen (works on iPhone Safari & all browsers!)
      isLandscapeSim = true;
      root.classList.add('tv-landscape-sim');
    }
    if (rotateBtn) {
      rotateBtn.textContent = '⇅ 直向';
      rotateBtn.classList.add('active');
    }
    relayoutAsync();
  };
  rotateBtn?.addEventListener('click', toggleLandscape);

  const setBodyScrollLock = (locked) => {
    document.body.style.overflow = locked ? 'hidden' : '';
    document.documentElement.style.overflow = locked ? 'hidden' : '';
    document.documentElement.style.overscrollBehavior = locked ? 'none' : '';
  };

  const applyFullscreenUi = () => {
    root.classList.toggle('tv-fullscreen', isFullscreen);
    setBodyScrollLock(isFullscreen);
    if (fsBtn) {
      if (isFullscreen && isMobileViewport() && typeof opts.onExitMobile === 'function') {
        fsBtn.textContent = '← 返回';
      } else {
        fsBtn.textContent = isFullscreen ? '✕ 退出全螢幕' : '⛶ 全螢幕';
      }
    }
    if (rotateBtn) rotateBtn.classList.toggle('hidden', !isFullscreen || !isMobileViewport());
    if (!isFullscreen) exitLandscape();
  };
  const toggleFullscreen = () => {
    if (isFullscreen && isMobileViewport() && typeof opts.onExitMobile === 'function') {
      exitLandscape();
      if (document.fullscreenElement) { try { document.exitFullscreen?.(); } catch {} }
      setBodyScrollLock(false);
      opts.onExitMobile();
      return;
    }
    isFullscreen = !isFullscreen;
    if (!isFullscreen && document.fullscreenElement) {
      try { document.exitFullscreen?.(); } catch {}
    }
    applyFullscreenUi();
    if (typeof opts.onFullscreenChange === 'function') opts.onFullscreenChange(isFullscreen);
    relayoutAsync();
  };
  fsBtn?.addEventListener('click', toggleFullscreen);
  if (isFullscreen) {
    applyFullscreenUi();
    requestAnimationFrame(() => {
      if (!document.body.contains(root)) return;
      layoutSizes();
      renderAll();
    });
  }

  // Symbol Switcher Popover (click symbol badge to search & switch stock/ETF directly, works in fullscreen!)
  const symWrap = root.querySelector('#tv-symbol-wrap');
  const symBtn = root.querySelector('#tv-symbol-btn');
  const symPop = root.querySelector('#tv-symbol-pop');
  const symAcHost = root.querySelector('#tv-symbol-ac');
  if (symAcHost) {
    mountAutocomplete(symAcHost, {
      placeholder: '輸入代號或名稱（如 2330、台積、0050）',
      buttonText: '切換',
      clearOnSelect: true,
      onSelect: (chosen) => {
        if (!chosen?.code) return;
        symPop?.classList.add('hidden');
        if (chosen.code === code) return;
        if (typeof opts.onSwitchSymbol === 'function') {
          opts.onSwitchSymbol(chosen.code, isFullscreen);
        }
      }
    });
  }
  symPop?.addEventListener('click', (e) => e.stopPropagation());
  symBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!symPop) return;
    const willOpen = symPop.classList.contains('hidden');
    if (willOpen) {
      openFlyoutId = null; root.querySelectorAll('.tv-flyout').forEach(f => f.classList.add('hidden'));
      colorPaletteOpen = false; colorPopup?.classList.add('hidden');
      toggleScaleMenu(false); drawMenu?.classList.add('hidden');
      symPop.classList.remove('hidden');
      const acInput = symPop.querySelector('.ac-input');
      if (acInput) {
        acInput.value = '';
        setTimeout(() => acInput.focus(), 10);
      }
    } else {
      symPop.classList.add('hidden');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!document.body.contains(root)) return;
    if (e.key === 'Escape' && symPop && !symPop.classList.contains('hidden')) {
      e.preventDefault();
      symPop.classList.add('hidden');
      return;
    }
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingIdx != null) { e.preventDefault(); deleteSelectedDrawing(); }
    else if (e.key === 'Escape') {
      if (activeTool !== 'cursor') setTool('cursor');
      else if (selectedDrawingIdx != null) { selectedDrawingIdx = null; syncFloatProps(); drawMenu.classList.add('hidden'); renderAll(); }
      else if (isFullscreen) toggleFullscreen();
      else { toggleScaleMenu(false); colorPaletteOpen = false; colorPopup.classList.add('hidden'); }
    } else if (e.altKey && e.key.toLowerCase() === 'r') { e.preventDefault(); resetScaleAndView(); }
    else if (e.altKey && e.key.toLowerCase() === 'i') { e.preventDefault(); invertScale = !invertScale; syncScaleMenuChecks(); renderAll(); }
    else if (e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); scaleMode = scaleMode === 'percent' ? 'normal' : 'percent'; syncScaleMenuChecks(); renderAll(); }
    else if (e.altKey && e.key.toLowerCase() === 'l') { e.preventDefault(); scaleMode = scaleMode === 'log' ? 'normal' : 'log'; syncScaleMenuChecks(); renderAll(); }
  });

  window.addEventListener('click', (e) => {
    if (!document.body.contains(root)) return;
    if (symPop && !symPop.classList.contains('hidden') && !symWrap?.contains(e.target)) {
      symPop.classList.add('hidden');
    }
    if (openFlyoutId) { openFlyoutId = null; root.querySelectorAll('.tv-flyout').forEach(f => f.classList.add('hidden')); }
    if (colorPaletteOpen) { colorPaletteOpen = false; colorPopup.classList.add('hidden'); }
    toggleScaleMenu(false); drawMenu.classList.add('hidden');
  });

  window.addEventListener('resize', () => {
    if (!document.body.contains(root)) return;
    layoutSizes(); renderAll();
  });

  layoutSizes();
  renderAll();

  if (series.length < 1300) {
    apiGet(`/api/kline/${encodeURIComponent(code)}?tf=1d`).then(res => {
      if (tf === '1d' && Array.isArray(res?.series) && res.series.length > series.length && document.body.contains(root)) {
        const prevVisible = visibleCount;
        const prevOffsetFromEnd = series.length - viewEnd;
        series = res.series;
        TF_SERIES_CACHE.set(`${code}_1d`, { series, notice: res.notice || '' });
        visibleCount = prevVisible;
        viewEnd = series.length - prevOffsetFromEnd;
        renderAll();
      }
    }).catch(() => {});
  }
}
