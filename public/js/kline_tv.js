import { apiGet, esc, fmtInt, fmtNum, showToast } from './state.js';

const STORAGE_DRAW_PREFIX = 'sak_tv_drawings_v1_';
const STORAGE_SPLIT_KEY = 'sak_tv_main_ratio_v1';

const DRAW_COLORS = ['#38bdf8', '#fbbf24', '#fb7185', '#34d399', '#e2e8f0', '#c084fc'];

const TOOL_GROUPS = [
  {
    id: 'lines',
    icon: '╱',
    label: '線與通道',
    tools: [
      { id: 'trendline', name: '趨勢線', pts: 2 },
      { id: 'ray', name: '射線', pts: 2 },
      { id: 'infoline', name: '資訊線', pts: 2 },
      { id: 'extended', name: '延長線', pts: 2 },
      { id: 'angle', name: '趨勢角度', pts: 2 },
      { id: 'hline', name: '水平線', pts: 1 },
      { id: 'hray', name: '水平射線', pts: 1 },
      { id: 'vline', name: '垂直線', pts: 1 },
      { id: 'cross', name: '固定十字線', pts: 1 },
      { id: 'channel', name: '平行通道', pts: 3 }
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
      { id: 'arrowmark', name: '箭頭標記', pts: 2 },
      { id: 'arrowup', name: '上箭頭', pts: 1 },
      { id: 'arrowdown', name: '下箭頭', pts: 1 }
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
      { id: 'text', name: '文字', pts: 1 },
      { id: 'note', name: '筆記', pts: 1 },
      { id: 'pricenote', name: '價格筆記', pts: 1 }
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

export function mountTradingViewWorkbench(container, stockPayload) {
  if (!container || !stockPayload?.security) return;

  const sec = stockPayload.security;
  const code = sec.code;

  let tf = '1d';
  let series = (stockPayload.technical?.series || []).slice();
  TF_SERIES_CACHE.set(`${code}_1d`, { series, notice: null });

  let overlay = 'ma'; // 'ma' | 'bb' | 'none'
  let subType = 'kd'; // 'kd' | 'macd' | 'rsi' | 'vol'
  let activeTool = 'cursor';
  let activeColor = DRAW_COLORS[0];
  let openFlyoutId = null;
  let isFullscreen = false;
  let mainRatio = loadMainRatio();

  // TradingView-style scale & helper states
  let scaleMode = 'normal'; // 'normal' | 'percent' | 'index100' | 'log'
  let autoScale = true;
  let invertScale = false;
  let axisSide = 'right'; // 'right' | 'left'
  let magnetOn = false;
  let hideDrawings = false;
  let lockDrawings = false;
  let manualPriceBounds = null; // used when autoScale === false or user drags price axis

  // Viewport: [viewStart, viewEnd) indices in `series`
  let visibleCount = Math.min(90, Math.max(20, series.length));
  let viewEnd = series.length;
  let hoverIdx = null;
  let hoverY = null;
  let hoverPane = 'main';
  let pinnedIdx = null;

  // Drawing interaction & Undo/Redo stacks
  let drawKey = `${code}_${tf}`;
  let drawings = loadDrawings(drawKey);
  let redoStack = [];
  let draftPts = [];
  let isBrushing = false;
  let isPanning = false;
  let isScalingY = false;
  let scaleDragStartY = 0;
  let scaleDragStartBounds = null;
  let panStartX = 0;
  let panStartEnd = 0;
  let panMoved = false;

  const AXIS_W = 68;
  const OUTER_PAD = 12;
  const MAIN_PAD_T = 28;
  const MAIN_PAD_B = 12;
  const SUB_PAD_T = 28;
  const SUB_PAD_B = 22;

  let chartW = 800;
  let mainH = 340;
  let subH = 140;
  let lastRawBounds = { minP: 0, maxP: 100 };
  let baseRefPrice = 1; // reference price for percent / index100 modes (leftmost visible bar's close)

  function getPadL() { return axisSide === 'left' ? AXIS_W : OUTER_PAD; }
  function getPadR() { return axisSide === 'right' ? AXIS_W : OUTER_PAD; }
  function getAxisX() { return axisSide === 'left' ? 0 : chartW - AXIS_W; }

  container.innerHTML = `
    <div class="tv-workbench" id="tv-wb-root">
      <!-- Top Bar -->
      <div class="tv-topbar">
        <div class="tv-tb-left">
          <strong class="tv-symbol">${esc(code)} ${esc(sec.name)}</strong>
          <div class="tv-tf-group">
            ${TIMEFRAMES.map(t => `<button type="button" class="tv-tf-btn ${t.id === tf ? 'active' : ''}" data-tf="${t.id}">${t.label}</button>`).join('')}
          </div>
          <span id="tv-notice" class="tv-notice"></span>
        </div>
        <div class="tv-tb-right">
          <span class="tv-hint">滾輪縮放時間｜拖曳平移｜右鍵價格軸開座標選單</span>
          <button type="button" class="ghost-btn sm" id="tv-undo-top" title="復原上一筆畫線">↶ 復原</button>
          <button type="button" class="ghost-btn sm" id="tv-redo-top" title="重做下一筆畫線">↷ 重做</button>
          <button type="button" class="ghost-btn sm" id="tv-reset-btn" title="重設價格座標與視角 (Alt+R)">重設視角</button>
          <button type="button" class="btn sm" id="tv-fs-btn">⛶ 全螢幕</button>
        </div>
      </div>

      <!-- Live OHLC Status Bar -->
      <div class="tv-ohlc-bar" id="tv-ohlc-bar"></div>

      <!-- Main Area: Left Drawing Toolbar + Chart Column -->
      <div class="tv-body">
        <div class="tv-left-tools" id="tv-left-tools">
          <button type="button" class="tv-tool-btn active" data-tool="cursor" title="十字游標 / 拖曳平移">✛</button>
          ${TOOL_GROUPS.map(g => `
            <div class="tv-tool-group-wrap" data-group="${g.id}">
              <button type="button" class="tv-tool-btn tv-group-trigger" data-group-btn="${g.id}" title="${g.label}">
                <span>${g.icon}</span><span class="tv-caret">▸</span>
              </button>
              <div class="tv-flyout hidden" data-flyout="${g.id}">
                <div class="tv-flyout-title">${g.label}</div>
                ${g.tools.map(t => `
                  <button type="button" class="tv-flyout-item" data-tool="${t.id}">${esc(t.name)}</button>
                `).join('')}
              </div>
            </div>
          `).join('')}
          <button type="button" class="tv-tool-btn" data-tool="measure" title="測量尺（點兩點算價差/漲跌%/K棒數）">📏</button>
          <div class="tv-tool-sep"></div>
          <button type="button" class="tv-tool-btn" id="tv-magnet-btn" title="磁鐵模式：畫線自動吸附 K 棒開高低收">🧲</button>
          <button type="button" class="tv-tool-btn" id="tv-lock-btn" title="鎖定繪圖（避免誤畫或清除）">🔓</button>
          <button type="button" class="tv-tool-btn" id="tv-eye-btn" title="隱藏／顯示所有繪圖">👁</button>
          <div class="tv-tool-sep"></div>
          <div class="tv-color-col" id="tv-color-col">
            ${DRAW_COLORS.map(c => `<button type="button" class="tv-color-dot ${c === activeColor ? 'active' : ''}" data-color="${c}" style="background:${c};" title="畫線顏色"></button>`).join('')}
          </div>
          <div class="tv-tool-sep"></div>
          <button type="button" class="tv-tool-btn" id="tv-clear-btn" title="清除本圖全部畫線" style="color:#fda4af;">🗑</button>
        </div>

        <!-- Chart Panes -->
        <div class="tv-chart-col" id="tv-chart-col">
          <!-- Main Candlestick Pane -->
          <div class="tv-pane tv-main-pane" id="tv-main-pane">
            <div class="tv-pane-legend" id="tv-main-legend">
              <span class="tv-legend-title">主圖指標：</span>
              <select id="tv-overlay-sel" class="tv-inline-select">
                <option value="ma" ${overlay === 'ma' ? 'selected' : ''}>均線 (5 / 20 / 60MA)</option>
                <option value="bb" ${overlay === 'bb' ? 'selected' : ''}>布林通道 (20, 2)</option>
                <option value="none" ${overlay === 'none' ? 'selected' : ''}>隱藏疊加指標</option>
              </select>
              <span id="tv-main-ind-vals" class="tv-ind-vals"></span>
            </div>
            <div id="tv-active-tool-pill" class="tv-active-tool-pill hidden"></div>
            <canvas id="tv-main-canvas"></canvas>

            <!-- TradingView-Style Price Scale Context Menu -->
            <div id="tv-scale-menu" class="tv-scale-menu hidden">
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

            <!-- Click-to-inspect Candle Detail Card -->
            <div id="tv-candle-card" class="tv-candle-card hidden"></div>
          </div>

          <!-- Draggable Horizontal Splitter -->
          <div class="tv-splitter" id="tv-splitter" title="上下拖曳調整 K 線與指標窗格高矮">
            <span class="tv-splitter-grip">⋯</span>
          </div>

          <!-- Indicator Sub Pane -->
          <div class="tv-pane tv-sub-pane" id="tv-sub-pane">
            <div class="tv-pane-legend" id="tv-sub-legend">
              <span class="tv-legend-title">副圖指標：</span>
              <select id="tv-sub-sel" class="tv-inline-select">
                <option value="kd" ${subType === 'kd' ? 'selected' : ''}>KD (9, 3, 3)</option>
                <option value="macd" ${subType === 'macd' ? 'selected' : ''}>MACD (12, 26, 9)</option>
                <option value="rsi" ${subType === 'rsi' ? 'selected' : ''}>RSI (14)</option>
                <option value="vol" ${subType === 'vol' ? 'selected' : ''}>成交量 (張)</option>
              </select>
              <span id="tv-sub-ind-vals" class="tv-ind-vals"></span>
            </div>
            <canvas id="tv-sub-canvas"></canvas>
          </div>
        </div>
      </div>

      <!-- Bottom Quick Range Bar + UTC+8 Clock + Scale Gear Button (TradingView Footer) -->
      <div class="tv-footer">
        <div class="tv-range-group">
          ${QUICK_RANGES.map(r => `<button type="button" class="tv-range-btn" data-range="${r.id}">${r.label}</button>`).join('')}
        </div>
        <div class="tv-footer-right">
          <span id="tv-scale-badge" class="tv-scale-badge">常規</span>
          <span id="tv-clock" class="tv-clock"></span>
          <button type="button" id="tv-scale-gear-btn" class="tv-gear-btn" title="價格座標設定（百分比/對數/基準100/翻轉/移至左側）">⚙</button>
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
  const scaleBadge = container.querySelector('#tv-scale-badge');
  const clockEl = container.querySelector('#tv-clock');
  const mainLegend = container.querySelector('#tv-main-legend');
  const subLegend = container.querySelector('#tv-sub-legend');

  // Update clock (Taiwan UTC+8)
  function updateClock() {
    if (!document.body.contains(clockEl)) return;
    const tw = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 19);
    clockEl.textContent = `${tw} UTC+8`;
  }
  updateClock();
  const clockTimer = setInterval(() => {
    if (!document.body.contains(root)) { clearInterval(clockTimer); return; }
    updateClock();
  }, 1000);

  function getViewRange() {
    const n = series.length;
    if (n === 0) return { start: 0, end: 0, len: 0 };
    const cnt = Math.max(15, Math.min(n, Math.round(visibleCount)));
    const end = Math.max(cnt, Math.min(n, Math.round(viewEnd)));
    return { start: end - cnt, end, len: cnt };
  }

  function layoutSizes() {
    const totalH = isFullscreen ? Math.max(420, window.innerHeight - 138) : 490;
    mainH = Math.round(totalH * mainRatio);
    subH = Math.max(100, totalH - mainH - 8);
    mainPane.style.height = `${mainH}px`;
    subPane.style.height = `${subH}px`;
    chartW = Math.max(300, Math.floor(chartCol.clientWidth || 780));

    // Move legend position cleanly when price axis is on the left
    const legendLeft = axisSide === 'left' ? AXIS_W + 8 : 10;
    mainLegend.style.left = `${legendLeft}px`;
    subLegend.style.left = `${legendLeft}px`;

    const dpr = window.devicePixelRatio || 1;
    for (const [cv, h] of [[mainCanvas, mainH], [subCanvas, subH]]) {
      cv.width = Math.round(chartW * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${chartW}px`;
      cv.style.height = `${h}px`;
      cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  // Price transformation supporting Normal / Log / Percent / Index100 + Invert Scale!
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
      const idxV = baseRefPrice > 0 ? (rawPrice / baseRefPrice) * 100 : 100;
      return idxV.toFixed(1);
    }
    return formatPrice(rawPrice);
  }

  function xForIdx(globalIdx, rng) {
    const plotW = chartW - getPadL() - getPadR();
    const step = plotW / Math.max(1, rng.len);
    return getPadL() + (globalIdx - rng.start + 0.5) * step;
  }

  function idxForX(x, rng) {
    const plotW = chartW - getPadL() - getPadR();
    const step = plotW / Math.max(1, rng.len);
    const local = Math.floor((x - getPadL()) / step);
    return Math.max(0, Math.min(series.length - 1, rng.start + local));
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
    const idx = pt.date != null ? findIdxByDate(pt.date) : pt.idx;
    return { x: xForIdx(idx, rng), y: yForPrice(pt.price), idx, price: pt.price };
  }

  function pixelToDataPoint(x, y, rng) {
    const idx = idxForX(x, rng);
    const clampedY = Math.max(MAIN_PAD_T, Math.min(mainH - MAIN_PAD_B, y));
    let price = priceForY(clampedY);

    // Magnet mode: snap cleanly to nearest OHLC of the bar under cursor!
    if (magnetOn && series[idx]) {
      const b = series[idx];
      const candidates = [b.open, b.high, b.low, b.close].filter(v => v != null && Number.isFinite(v));
      let best = price;
      let bestDist = Infinity;
      for (const c of candidates) {
        const d = Math.abs(yForPrice(c) - clampedY);
        if (d < bestDist) { bestDist = d; best = c; }
      }
      price = best;
    }

    return { date: series[idx]?.date || '', idx, price: Number(price.toFixed(2)) };
  }

  function drawArrowHead(ctx, x1, y1, x2, y2, size = 10, color = '#38bdf8') {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - size * Math.cos(ang - Math.PI / 6), y2 - size * Math.sin(ang - Math.PI / 6));
    ctx.lineTo(x2 - size * Math.cos(ang + Math.PI / 6), y2 - size * Math.sin(ang + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function renderSingleDrawing(ctx, d, rng, isDraft = false) {
    const pts = (d.points || []).map(p => pointToPixel(p, rng)).filter(Boolean);
    if (!pts.length) return;
    const color = d.type === 'measure' ? '#38bdf8' : (d.color || '#38bdf8');
    const padL = getPadL(), padR = getPadR(), axX = getAxisX();
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = d.type === 'highlighter' ? 12 : 2;
    ctx.globalAlpha = d.type === 'highlighter' ? 0.32 : (isDraft ? 0.8 : 0.95);
    if (isDraft) ctx.setLineDash([5, 4]);

    const p0 = pts[0];
    const p1 = pts[1];

    if (d.type === 'measure' && p1) {
      const rx = Math.min(p0.x, p1.x), ry = Math.min(p0.y, p1.y);
      const rw = Math.abs(p1.x - p0.x), rh = Math.abs(p1.y - p0.y);
      const diff = p1.price - p0.price;
      const pct = p0.price > 0 ? (diff / p0.price) * 100 : 0;
      const barsDiff = Math.abs(p1.idx - p0.idx);
      const boxCol = diff >= 0 ? '#fb7185' : '#34d399';
      ctx.fillStyle = diff >= 0 ? 'rgba(251,113,133,0.16)' : 'rgba(52,211,153,0.16)';
      ctx.strokeStyle = boxCol;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
      const label = `${diff >= 0 ? '+' : ''}${diff.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)｜${barsDiff} 根K棒`;
      ctx.setLineDash([]);
      ctx.font = 'bold 11.5px "Microsoft JhengHei", sans-serif';
      const tw = ctx.measureText(label).width + 14;
      const lx = Math.max(padL, Math.min(chartW - padR - tw, rx + rw / 2 - tw / 2));
      const ly = ry > 36 ? ry - 26 : ry + rh + 6;
      ctx.fillStyle = boxCol;
      ctx.fillRect(lx, ly, tw, 21);
      ctx.fillStyle = '#090e1a';
      ctx.fillText(label, lx + 7, ly + 15);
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
    } else if (d.type === 'infoline' && p1) {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      const diff = p1.price - p0.price;
      const pct = p0.price > 0 ? (diff / p0.price) * 100 : 0;
      const label = `${diff >= 0 ? '+' : ''}${diff.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) / ${Math.abs(p1.idx - p0.idx)}根`;
      ctx.setLineDash([]);
      ctx.font = 'bold 11.5px "Microsoft JhengHei", sans-serif';
      const tw = ctx.measureText(label).width + 12;
      const lx = (p0.x + p1.x) / 2 - tw / 2, ly = Math.min(p0.y, p1.y) - 24;
      ctx.fillStyle = 'rgba(15,23,42,0.92)'; ctx.fillRect(lx, ly, tw, 20); ctx.strokeRect(lx, ly, tw, 20);
      ctx.fillStyle = '#f8fafc'; ctx.fillText(label, lx + 6, ly + 14);
    } else if (d.type === 'angle' && p1) {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p0.x + 80, p0.y); ctx.stroke();
      const deg = (-Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180 / Math.PI).toFixed(1);
      ctx.setLineDash([]); ctx.font = 'bold 11.5px Consolas, monospace';
      ctx.fillText(`${deg}°`, p0.x + 42, p0.y - 8);
    } else if (d.type === 'hline') {
      ctx.beginPath(); ctx.moveTo(padL, p0.y); ctx.lineTo(chartW - padR, p0.y); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = color; ctx.fillRect(axX, p0.y - 9, AXIS_W - 2, 18);
      ctx.fillStyle = '#090e1a'; ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(formatAxisLabel(p0.price), axX + 5, p0.y + 4);
    } else if (d.type === 'hray') {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(chartW - padR, p0.y); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = color; ctx.fillRect(axX, p0.y - 9, AXIS_W - 2, 18);
      ctx.fillStyle = '#090e1a'; ctx.font = 'bold 11px Consolas, monospace';
      ctx.fillText(formatAxisLabel(p0.price), axX + 5, p0.y + 4);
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
        const projY = p0.y + (dx !== 0 ? ((p2.x - p0.x) / dx) * dy : 0);
        const offY = p2.y - projY;
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y + offY); ctx.lineTo(p1.x, p1.y + offY); ctx.stroke();
        ctx.globalAlpha = 0.14;
        ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p1.x, p1.y + offY); ctx.lineTo(p0.x, p0.y + offY); ctx.closePath(); ctx.fill();
      }
    } else if ((d.type === 'arrow' || d.type === 'arrowmark') && p1) {
      ctx.lineWidth = d.type === 'arrowmark' ? 3 : 2;
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
      drawArrowHead(ctx, p0.x, p0.y, p1.x, p1.y, d.type === 'arrowmark' ? 13 : 10, color);
    } else if (d.type === 'arrowup') {
      ctx.font = 'bold 22px sans-serif'; ctx.fillText('▲', p0.x - 10, p0.y + 8);
    } else if (d.type === 'arrowdown') {
      ctx.font = 'bold 22px sans-serif'; ctx.fillText('▼', p0.x - 10, p0.y + 8);
    } else if (d.type === 'rect' && p1) {
      const rx = Math.min(p0.x, p1.x), ry = Math.min(p0.y, p1.y);
      ctx.globalAlpha = 0.15; ctx.fillRect(rx, ry, Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
      ctx.globalAlpha = isDraft ? 0.8 : 0.95; ctx.strokeRect(rx, ry, Math.abs(p1.x - p0.x), Math.abs(p1.y - p0.y));
    } else if (d.type === 'circle' && p1) {
      const rad = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      ctx.beginPath(); ctx.arc(p0.x, p0.y, rad, 0, Math.PI * 2);
      ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = isDraft ? 0.8 : 0.95; ctx.stroke();
    } else if (d.type === 'ellipse' && p1) {
      ctx.beginPath();
      ctx.ellipse((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, Math.max(2, Math.abs(p1.x - p0.x) / 2), Math.max(2, Math.abs(p1.y - p0.y) / 2), 0, 0, Math.PI * 2);
      ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = isDraft ? 0.8 : 0.95; ctx.stroke();
    } else if (d.type === 'triangle' && p1) {
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
      if (pts[2]) ctx.lineTo(pts[2].x, pts[2].y);
      ctx.closePath(); ctx.globalAlpha = 0.14; ctx.fill(); ctx.globalAlpha = isDraft ? 0.8 : 0.95; ctx.stroke();
    } else if (d.type === 'text') {
      ctx.font = 'bold 13.5px "Microsoft JhengHei", sans-serif';
      ctx.fillText(d.text || '註記', p0.x, p0.y);
    } else if (d.type === 'note' || d.type === 'pricenote') {
      const msg = d.type === 'pricenote' ? `${formatPrice(p0.price)}｜${d.text || '價格筆記'}` : (d.text || '筆記');
      ctx.font = 'bold 12px "Microsoft JhengHei", sans-serif';
      const tw = ctx.measureText(msg).width + 14;
      ctx.fillStyle = 'rgba(15,23,42,0.92)'; ctx.fillRect(p0.x, p0.y - 24, tw, 24); ctx.strokeRect(p0.x, p0.y - 24, tw, 24);
      ctx.fillStyle = '#f8fafc'; ctx.fillText(msg, p0.x + 7, p0.y - 8);
      if (d.type === 'pricenote') { ctx.beginPath(); ctx.arc(p0.x, p0.y, 4, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); }
    }

    if (d.type !== 'brush' && d.type !== 'highlighter' && d.type !== 'measure') {
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      for (const pt of pts) { ctx.beginPath(); ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); }
    }
    ctx.restore();
  }

  function updateLegendAndOhlc(rng) {
    const idx = hoverIdx != null ? hoverIdx : (pinnedIdx != null ? pinnedIdx : Math.max(0, rng.end - 1));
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

    if (overlay === 'ma') {
      mainIndVals.innerHTML = `<span style="color:#38bdf8;">MA5 ${formatPrice(st.ma5)}</span> <span style="color:#fbbf24;">MA20 ${formatPrice(st.ma20)}</span> <span style="color:#c084fc;">MA60 ${formatPrice(st.ma60)}</span>`;
    } else if (overlay === 'bb') {
      mainIndVals.innerHTML = `<span style="color:#a78bfa;">上軌 ${formatPrice(st.bbUpper)}</span> <span style="color:#fbbf24;">中軌 ${formatPrice(st.ma20)}</span> <span style="color:#a78bfa;">下軌 ${formatPrice(st.bbLower)}</span>`;
    } else {
      mainIndVals.innerHTML = '';
    }

    if (subType === 'kd') subIndVals.innerHTML = `<span style="color:#38bdf8;">K ${fmtNum(st.k, 1, '—')}</span> <span style="color:#fbbf24;">D ${fmtNum(st.d, 1, '—')}</span>`;
    else if (subType === 'rsi') subIndVals.innerHTML = `<span style="color:#f472b6;">RSI14 ${fmtNum(st.rsi14, 1, '—')}</span>`;
    else if (subType === 'macd') subIndVals.innerHTML = `<span style="color:#38bdf8;">DIF ${fmtNum(st.dif, 2, '—')}</span> <span style="color:#fbbf24;">DEA ${fmtNum(st.dea, 2, '—')}</span> <span class="${(st.macdHist || 0) >= 0 ? 'up' : 'down'}">柱 ${fmtNum(st.macdHist, 2, '—')}</span>`;
    else subIndVals.innerHTML = `<span style="color:#cbd5e1;">${fmtInt(st.volumeLots)} 張</span>`;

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
    if (pinnedIdx == null || !series[pinnedIdx]) {
      candleCard.classList.add('hidden');
      return;
    }
    const st = calcBarStats(series, pinnedIdx);
    const cls = st.diff >= 0 ? 'up' : 'down';
    const sign = st.diff >= 0 ? '+' : '';
    candleCard.innerHTML = `
      <div class="tv-cc-head">
        <strong>${esc(st.date)}</strong>
        <button type="button" id="tv-cc-close" class="tv-cc-close" title="關閉">✕</button>
      </div>
      <div class="tv-cc-grid">
        <span>開盤</span><strong>${formatPrice(st.open)}</strong>
        <span>最高</span><strong class="up">${formatPrice(st.high)}</strong>
        <span>最低</span><strong class="down">${formatPrice(st.low)}</strong>
        <span>收盤</span><strong class="${cls}">${formatPrice(st.close)}</strong>
        <span>漲跌</span><strong class="${cls}">${sign}${st.diff.toFixed(2)}</strong>
        <span>漲跌幅</span><strong class="${cls}">${sign}${st.diffPct.toFixed(2)}%</strong>
        <span>當日振幅</span><strong style="color:#fbbf24;">${st.ampPct.toFixed(2)}%</strong>
        <span>成交量</span><strong>${fmtInt(st.volumeLots)} 張</strong>
        <span>MA5 / 20 / 60</span><strong>${formatPrice(st.ma5)} / ${formatPrice(st.ma20)} / ${formatPrice(st.ma60)}</strong>
        <span>KD / RSI14</span><strong>${fmtNum(st.k, 1, '—')}・${fmtNum(st.d, 1, '—')} / ${fmtNum(st.rsi14, 1, '—')}</strong>
      </div>
    `;
    candleCard.classList.remove('hidden');
    candleCard.querySelector('#tv-cc-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      pinnedIdx = null;
      candleCard.classList.add('hidden');
      renderAll();
    });
  }

  function renderAll() {
    const rng = getViewRange();
    if (rng.len === 0) return;

    const padL = getPadL(), padR = getPadR(), axX = getAxisX();
    baseRefPrice = series[rng.start]?.close || series[rng.start]?.open || 1;
    updateLegendAndOhlc(rng);

    const plotW = chartW - padL - padR;
    const step = plotW / Math.max(1, rng.len);
    const candleW = Math.max(2, Math.min(13, step * 0.68));

    // ---- 1. Main Canvas ----
    const ctx = mainCanvas.getContext('2d');
    ctx.clearRect(0, 0, chartW, mainH);

    // Price bounds
    if (autoScale || !manualPriceBounds) {
      let minP = Infinity, maxP = -Infinity;
      for (let i = rng.start; i < rng.end; i++) {
        const b = series[i];
        if (b.low < minP) minP = b.low;
        if (b.high > maxP) maxP = b.high;
        if (overlay === 'bb') {
          if (b.bbLower != null && b.bbLower < minP) minP = b.bbLower;
          if (b.bbUpper != null && b.bbUpper > maxP) maxP = b.bbUpper;
        } else if (overlay === 'ma') {
          for (const k of ['ma5', 'ma20', 'ma60']) {
            if (b[k] != null) { if (b[k] < minP) minP = b[k]; if (b[k] > maxP) maxP = b[k]; }
          }
        }
      }
      const padP = (maxP - minP) * 0.08 || 1;
      lastRawBounds = { minP: Math.max(0.01, minP - padP), maxP: maxP + padP };
    } else {
      lastRawBounds = manualPriceBounds;
    }

    // Gridlines & Price Axis
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px Consolas, monospace';
    for (let t = 0; t <= 4; t++) {
      const y = MAIN_PAD_T + ((mainH - MAIN_PAD_T - MAIN_PAD_B) * t) / 4;
      const pv = priceForY(y);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(chartW - padR, y); ctx.stroke();
      ctx.fillText(formatAxisLabel(pv), axX + 6, y + 4);
    }

    // Candlesticks
    for (let i = rng.start; i < rng.end; i++) {
      const b = series[i];
      const xc = xForIdx(i, rng);
      const isUp = b.close >= b.open;
      const color = isUp ? '#fb7185' : '#34d399';
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.2;
      const yH = yForPrice(b.high), yL = yForPrice(b.low);
      const yO = yForPrice(b.open), yC = yForPrice(b.close);
      ctx.beginPath(); ctx.moveTo(xc, yH); ctx.lineTo(xc, yL); ctx.stroke();
      ctx.fillRect(xc - candleW / 2, Math.min(yO, yC), candleW, Math.max(1.5, Math.abs(yC - yO)));
      if (i === pinnedIdx) {
        ctx.fillStyle = 'rgba(56,189,248,0.12)';
        ctx.fillRect(xc - step / 2, MAIN_PAD_T, step, mainH - MAIN_PAD_T - MAIN_PAD_B);
      }
    }

    // Latest price badge on price axis (TradingView signature green/red tag!)
    const lastBar = series[series.length - 1];
    if (lastBar) {
      const ly = yForPrice(lastBar.close);
      if (ly >= MAIN_PAD_T && ly <= mainH - MAIN_PAD_B) {
        const lCol = lastBar.close >= lastBar.open ? '#fb7185' : '#34d399';
        ctx.save();
        ctx.strokeStyle = lCol; ctx.setLineDash([2, 3]); ctx.globalAlpha = 0.55;
        ctx.beginPath(); ctx.moveTo(padL, ly); ctx.lineTo(chartW - padR, ly); ctx.stroke();
        ctx.setLineDash([]); ctx.globalAlpha = 1;
        ctx.fillStyle = lCol; ctx.fillRect(axX, ly - 9, AXIS_W - 2, 18);
        ctx.fillStyle = '#090e1a'; ctx.font = 'bold 11px Consolas, monospace';
        ctx.fillText(formatAxisLabel(lastBar.close), axX + 5, ly + 4);
        ctx.restore();
      }
    }

    // Overlay lines
    const drawOverlay = (key, color, dashed = false) => {
      ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = 1.6;
      if (dashed) ctx.setLineDash([4, 3]);
      ctx.beginPath(); let st = false;
      for (let i = rng.start; i < rng.end; i++) {
        const v = series[i][key]; if (v == null) continue;
        const x = xForIdx(i, rng), y = yForPrice(v);
        if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke(); ctx.restore();
    };
    if (overlay === 'ma') { drawOverlay('ma5', '#38bdf8'); drawOverlay('ma20', '#fbbf24'); drawOverlay('ma60', '#c084fc'); }
    else if (overlay === 'bb') { drawOverlay('bbUpper', '#a78bfa', true); drawOverlay('ma20', '#fbbf24'); drawOverlay('bbLower', '#a78bfa', true); }

    // Persisted drawings (respect eye hide toggle)
    if (!hideDrawings) {
      for (const d of drawings) renderSingleDrawing(ctx, d, rng, false);
    }

    // Draft preview
    if (draftPts.length > 0 && activeTool !== 'cursor') {
      const previewPts = [...draftPts];
      if (hoverIdx != null && hoverY != null && activeTool !== 'brush' && activeTool !== 'highlighter') {
        previewPts.push(pixelToDataPoint(xForIdx(hoverIdx, rng), hoverY, rng));
      }
      renderSingleDrawing(ctx, { type: activeTool, color: activeColor, points: previewPts }, rng, true);
    }

    // Crosshair on Main Canvas
    if (hoverIdx != null && hoverIdx >= rng.start && hoverIdx < rng.end) {
      const hx = xForIdx(hoverIdx, rng);
      ctx.save();
      ctx.strokeStyle = 'rgba(226,232,240,0.45)'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(hx, MAIN_PAD_T); ctx.lineTo(hx, mainH - MAIN_PAD_B); ctx.stroke();
      if (hoverPane === 'main' && hoverY != null && hoverY >= MAIN_PAD_T && hoverY <= mainH - MAIN_PAD_B) {
        ctx.beginPath(); ctx.moveTo(padL, hoverY); ctx.lineTo(chartW - padR, hoverY); ctx.stroke();
        ctx.setLineDash([]); ctx.fillStyle = '#38bdf8'; ctx.fillRect(axX, hoverY - 9, AXIS_W - 2, 18);
        ctx.fillStyle = '#090e1a'; ctx.font = 'bold 11px Consolas, monospace';
        ctx.fillText(formatAxisLabel(priceForY(hoverY)), axX + 5, hoverY + 4);
      }
      ctx.restore();
    }

    // Price axis separator border
    const sepX = axisSide === 'left' ? AXIS_W : chartW - AXIS_W;
    ctx.strokeStyle = '#23304f';
    ctx.beginPath(); ctx.moveTo(sepX, 0); ctx.lineTo(sepX, mainH); ctx.stroke();

    // ---- 2. Sub Indicator Canvas ----
    const sctx = subCanvas.getContext('2d');
    sctx.clearRect(0, 0, chartW, subH);
    const sPlotH = subH - SUB_PAD_T - SUB_PAD_B;

    if (subType === 'kd' || subType === 'rsi') {
      const ySub = (v) => SUB_PAD_T + sPlotH - (Math.max(0, Math.min(100, v)) / 100) * sPlotH;
      const levels = subType === 'kd' ? [20, 50, 80] : [30, 50, 70];
      sctx.font = '10.5px Consolas, monospace';
      for (const lv of levels) {
        const y = ySub(lv);
        sctx.strokeStyle = '#334155'; sctx.setLineDash([3, 3]);
        sctx.beginPath(); sctx.moveTo(padL, y); sctx.lineTo(chartW - padR, y); sctx.stroke();
        sctx.setLineDash([]); sctx.fillStyle = '#94a3b8'; sctx.fillText(String(lv), axX + 8, y + 4);
      }
      const drawSubLine = (key, color) => {
        sctx.strokeStyle = color; sctx.lineWidth = 1.7; sctx.beginPath(); let st = false;
        for (let i = rng.start; i < rng.end; i++) {
          const v = series[i][key]; if (v == null) continue;
          const x = xForIdx(i, rng), y = ySub(v);
          if (!st) { sctx.moveTo(x, y); st = true; } else sctx.lineTo(x, y);
        }
        sctx.stroke();
      };
      if (subType === 'kd') { drawSubLine('k', '#38bdf8'); drawSubLine('d', '#fbbf24'); }
      else drawSubLine('rsi14', '#f472b6');
    } else if (subType === 'macd') {
      let maxAbs = 0.5;
      for (let i = rng.start; i < rng.end; i++) {
        for (const k of ['dif', 'dea', 'macdHist']) if (series[i][k] != null && Math.abs(series[i][k]) > maxAbs) maxAbs = Math.abs(series[i][k]);
      }
      maxAbs *= 1.15;
      const ySub = (v) => SUB_PAD_T + sPlotH / 2 - (v / maxAbs) * (sPlotH / 2);
      const yZ = ySub(0);
      sctx.strokeStyle = '#475569'; sctx.beginPath(); sctx.moveTo(padL, yZ); sctx.lineTo(chartW - padR, yZ); sctx.stroke();
      for (let i = rng.start; i < rng.end; i++) {
        const h = series[i].macdHist; if (h == null) continue;
        const xc = xForIdx(i, rng), yh = ySub(h);
        sctx.fillStyle = h >= 0 ? 'rgba(251,113,133,0.85)' : 'rgba(52,211,153,0.85)';
        sctx.fillRect(xc - candleW / 2, Math.min(yZ, yh), candleW, Math.max(1, Math.abs(yh - yZ)));
      }
      const drawSubLine = (key, color) => {
        sctx.strokeStyle = color; sctx.lineWidth = 1.5; sctx.beginPath(); let st = false;
        for (let i = rng.start; i < rng.end; i++) {
          const v = series[i][key]; if (v == null) continue;
          const x = xForIdx(i, rng), y = ySub(v);
          if (!st) { sctx.moveTo(x, y); st = true; } else sctx.lineTo(x, y);
        }
        sctx.stroke();
      };
      drawSubLine('dif', '#38bdf8'); drawSubLine('dea', '#fbbf24');
      sctx.fillStyle = '#94a3b8'; sctx.font = '10.5px Consolas, monospace';
      sctx.fillText(maxAbs.toFixed(1), axX + 6, SUB_PAD_T + 8);
      sctx.fillText((-maxAbs).toFixed(1), axX + 6, SUB_PAD_T + sPlotH);
    } else {
      let maxV = 1;
      for (let i = rng.start; i < rng.end; i++) if ((series[i].volumeLots || 0) > maxV) maxV = series[i].volumeLots;
      const ySub = (v) => SUB_PAD_T + sPlotH - (v / maxV) * sPlotH;
      for (let i = rng.start; i < rng.end; i++) {
        const b = series[i];
        const xc = xForIdx(i, rng), yv = ySub(b.volumeLots || 0);
        sctx.fillStyle = b.close >= b.open ? 'rgba(251,113,133,0.78)' : 'rgba(52,211,153,0.78)';
        sctx.fillRect(xc - candleW / 2, yv, candleW, SUB_PAD_T + sPlotH - yv);
      }
      sctx.fillStyle = '#94a3b8'; sctx.font = '10.5px Consolas, monospace';
      sctx.fillText(fmtInt(maxV), axX + 6, SUB_PAD_T + 10);
    }

    // X-axis date ticks
    sctx.fillStyle = '#94a3b8'; sctx.font = '10.5px Consolas, monospace';
    const labelCount = Math.min(6, Math.max(3, Math.floor(plotW / 120)));
    for (let t = 0; t < labelCount; t++) {
      const idx = Math.min(rng.end - 1, rng.start + Math.round((t / Math.max(1, labelCount - 1)) * (rng.len - 1)));
      const x = xForIdx(idx, rng);
      const dtTxt = String(series[idx]?.date || '').slice(tf.endsWith('m') ? 5 : 0);
      sctx.textAlign = t === 0 ? 'left' : (t === labelCount - 1 ? 'right' : 'center');
      sctx.fillText(dtTxt, x, subH - 6);
    }
    sctx.textAlign = 'left';

    if (hoverIdx != null && hoverIdx >= rng.start && hoverIdx < rng.end) {
      const hx = xForIdx(hoverIdx, rng);
      sctx.save(); sctx.strokeStyle = 'rgba(226,232,240,0.45)'; sctx.setLineDash([4, 4]);
      sctx.beginPath(); sctx.moveTo(hx, 0); sctx.lineTo(hx, subH - SUB_PAD_B); sctx.stroke();
      sctx.setLineDash([]);
      const dtTxt = String(series[hoverIdx]?.date || '').slice(tf.endsWith('m') ? 5 : 0);
      const tw = sctx.measureText(dtTxt).width + 12;
      const bx = Math.max(padL, Math.min(chartW - padR - tw, hx - tw / 2));
      sctx.fillStyle = '#38bdf8'; sctx.fillRect(bx, subH - 19, tw, 17);
      sctx.fillStyle = '#090e1a'; sctx.font = 'bold 10.5px Consolas, monospace';
      sctx.fillText(dtTxt, bx + 6, subH - 7);
      sctx.restore();
    }

    sctx.strokeStyle = '#23304f';
    sctx.beginPath(); sctx.moveTo(sepX, 0); sctx.lineTo(sepX, subH); sctx.stroke();
  }

  function setTool(toolId) {
    if (lockDrawings && toolId !== 'cursor' && toolId !== 'measure') {
      showToast('目前已鎖定繪圖，請先點左側鎖頭解鎖');
      return;
    }
    activeTool = toolId;
    draftPts = [];
    isBrushing = false;
    openFlyoutId = null;
    root.querySelectorAll('.tv-flyout').forEach(f => f.classList.add('hidden'));
    root.querySelectorAll('.tv-tool-btn[data-tool], .tv-group-trigger').forEach(b => b.classList.remove('active'));
    if (toolId === 'cursor') {
      root.querySelector('[data-tool="cursor"]')?.classList.add('active');
      activeToolPill.classList.add('hidden');
      mainCanvas.style.cursor = 'crosshair';
    } else if (toolId === 'measure') {
      root.querySelector('[data-tool="measure"]')?.classList.add('active');
      activeToolPill.textContent = '測量尺模式：點選兩根 K 棒量測價差／漲跌%／根數（Esc 退出）';
      activeToolPill.classList.remove('hidden');
      mainCanvas.style.cursor = 'crosshair';
    } else {
      const grp = TOOL_GROUPS.find(g => g.tools.some(t => t.id === toolId));
      if (grp) root.querySelector(`[data-group-btn="${grp.id}"]`)?.classList.add('active');
      activeToolPill.textContent = `繪圖中：${TOOL_META[toolId]?.name || toolId}（點圖繪製，按 Esc 切回游標）`;
      activeToolPill.classList.remove('hidden');
      mainCanvas.style.cursor = 'cell';
    }
    renderAll();
  }

  function resetScaleAndView() {
    autoScale = true;
    manualPriceBounds = null;
    scaleMode = 'normal';
    invertScale = false;
    visibleCount = Math.min(90, Math.max(20, series.length));
    viewEnd = series.length;
    pinnedIdx = null;
    candleCard.classList.add('hidden');
    syncScaleMenuChecks();
    renderAll();
  }

  function toggleScaleMenu(showAtEvent = null) {
    syncScaleMenuChecks();
    if (showAtEvent === false) {
      scaleMenu.classList.add('hidden');
      return;
    }
    if (showAtEvent === null) {
      scaleMenu.classList.toggle('hidden');
    } else {
      scaleMenu.classList.remove('hidden');
    }
    if (!scaleMenu.classList.contains('hidden')) {
      scaleMenu.style.right = axisSide === 'right' ? `${AXIS_W + 4}px` : 'auto';
      scaleMenu.style.left = axisSide === 'left' ? `${AXIS_W + 4}px` : 'auto';
      scaleMenu.style.bottom = '8px';
    }
  }

  // ---- Timeframe & Quick Range ----
  async function switchTimeframe(nextTf) {
    tf = nextTf;
    root.querySelectorAll('.tv-tf-btn').forEach(b => b.classList.toggle('active', b.dataset.tf === tf));
    drawKey = `${code}_${tf}`;
    drawings = loadDrawings(drawKey);
    redoStack = [];
    draftPts = [];
    pinnedIdx = null;
    candleCard.classList.add('hidden');
    const cacheKey = `${code}_${tf}`;
    if (TF_SERIES_CACHE.has(cacheKey)) {
      const c = TF_SERIES_CACHE.get(cacheKey);
      series = c.series;
      noticeEl.textContent = c.notice || '';
    } else {
      noticeEl.textContent = '載入中…';
      try {
        const res = await apiGet(`/api/kline/${encodeURIComponent(code)}?tf=${encodeURIComponent(tf)}`);
        series = res.series || [];
        TF_SERIES_CACHE.set(cacheKey, { series, notice: res.notice || '' });
        noticeEl.textContent = res.notice || '';
      } catch (err) {
        noticeEl.textContent = err.message;
      }
    }
    autoScale = true; manualPriceBounds = null;
    visibleCount = Math.min(90, Math.max(20, series.length));
    viewEnd = series.length;
    layoutSizes();
    renderAll();
  }

  function applyQuickRange(rangeId) {
    if (!series.length) return;
    const lastDtStr = String(series[series.length - 1].date).slice(0, 10);
    const lastDt = new Date(`${lastDtStr}T00:00:00Z`);
    let targetStartStr = '1900-01-01';
    if (rangeId === 'ytd') {
      targetStartStr = `${lastDt.getUTCFullYear()}-01-01`;
    } else if (rangeId !== 'all') {
      const cfg = QUICK_RANGES.find(r => r.id === rangeId);
      const t = new Date(lastDt.getTime() - (cfg?.days || 180) * 86400000);
      targetStartStr = t.toISOString().slice(0, 10);
    }
    const idx = series.findIndex(b => String(b.date).slice(0, 10) >= targetStartStr);
    const count = idx >= 0 ? (series.length - idx) : series.length;
    visibleCount = Math.max(15, count);
    viewEnd = series.length;
    autoScale = true; manualPriceBounds = null;
    renderAll();
  }

  // ---- Canvas Mouse / ContextMenu / Wheel Handlers ----
  mainCanvas.addEventListener('contextmenu', (e) => {
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (isOnPriceAxis(x)) {
      e.preventDefault();
      toggleScaleMenu(true);
    }
  });

  mainCanvas.addEventListener('dblclick', (e) => {
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (isOnPriceAxis(x)) {
      autoScale = true; manualPriceBounds = null; renderAll();
      return;
    }
    if (activeTool === 'polyline' && draftPts.length >= 2) {
      drawings.push({ type: 'polyline', color: activeColor, points: draftPts });
      redoStack = [];
      saveDrawings(drawKey, drawings);
      draftPts = [];
      setTool('cursor');
    }
  });

  const handleWheel = (e) => {
    e.preventDefault();
    const rng = getViewRange();
    if (rng.len === 0) return;
    const rect = mainCanvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const frac = Math.max(0, Math.min(1, (mouseX - getPadL()) / Math.max(1, chartW - getPadL() - getPadR())));
    const anchorIdx = rng.start + frac * rng.len;
    const factor = e.deltaY < 0 ? 0.84 : 1.18;
    const nextCnt = Math.max(15, Math.min(series.length, Math.round(rng.len * factor)));
    visibleCount = nextCnt;
    viewEnd = Math.max(nextCnt, Math.min(series.length, Math.round(anchorIdx + (1 - frac) * nextCnt)));
    renderAll();
  };
  mainCanvas.addEventListener('wheel', handleWheel, { passive: false });
  subCanvas.addEventListener('wheel', handleWheel, { passive: false });

  mainCanvas.addEventListener('mousemove', (e) => {
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rng = getViewRange();
    hoverPane = 'main';
    hoverY = y;
    hoverIdx = idxForX(x, rng);

    if (isScalingY && scaleDragStartBounds) {
      const dy = y - scaleDragStartY;
      const factor = Math.exp(dy * 0.008);
      const mid = (scaleDragStartBounds.minP + scaleDragStartBounds.maxP) / 2;
      const half = Math.max(0.5, ((scaleDragStartBounds.maxP - scaleDragStartBounds.minP) / 2) * factor);
      autoScale = false;
      manualPriceBounds = { minP: Math.max(0.01, mid - half), maxP: mid + half };
      renderAll();
      return;
    }

    if (activeTool === 'cursor' && !isPanning) {
      mainCanvas.style.cursor = isOnPriceAxis(x) ? 'ns-resize' : 'crosshair';
    }

    if (isPanning && activeTool === 'cursor') {
      const dx = x - panStartX;
      if (Math.abs(dx) > 4) panMoved = true;
      const step = (chartW - getPadL() - getPadR()) / Math.max(1, rng.len);
      viewEnd = Math.max(rng.len, Math.min(series.length, panStartEnd - Math.round(dx / Math.max(1, step))));
    } else if (isBrushing && (activeTool === 'brush' || activeTool === 'highlighter')) {
      draftPts.push(pixelToDataPoint(x, y, rng));
    }
    renderAll();
  });

  subCanvas.addEventListener('mousemove', (e) => {
    const rect = subCanvas.getBoundingClientRect();
    hoverPane = 'sub';
    hoverIdx = idxForX(e.clientX - rect.left, getViewRange());
    renderAll();
  });

  const handleLeave = () => { hoverIdx = null; hoverY = null; isPanning = false; isScalingY = false; renderAll(); };
  mainCanvas.addEventListener('mouseleave', handleLeave);
  subCanvas.addEventListener('mouseleave', handleLeave);

  mainCanvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    toggleScaleMenu(false);
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Dragging price axis stretches/compresses Y scale!
    if (isOnPriceAxis(x)) {
      isScalingY = true;
      scaleDragStartY = y;
      scaleDragStartBounds = { ...lastRawBounds };
      return;
    }

    const rng = getViewRange();
    const pt = pixelToDataPoint(x, y, rng);

    if (activeTool === 'cursor') {
      isPanning = true; panStartX = x; panStartEnd = viewEnd; panMoved = false; return;
    }
    if (activeTool === 'brush' || activeTool === 'highlighter') {
      isBrushing = true; draftPts = [pt]; return;
    }
    const meta = TOOL_META[activeTool];
    if (!meta) return;

    if (meta.pts === 1) {
      let text = '';
      if (activeTool === 'text' || activeTool === 'note' || activeTool === 'pricenote') {
        const defaultTxt = activeTool === 'pricenote' ? '觀察價位' : (activeTool === 'note' ? '交易筆記' : '重點標記');
        text = window.prompt(`請輸入${meta.name}內容：`, defaultTxt) || '';
        if (!text.trim()) return;
      }
      drawings.push({ type: activeTool, color: activeColor, points: [pt], text });
      redoStack = [];
      saveDrawings(drawKey, drawings);
      draftPts = [];
      setTool('cursor');
      return;
    }

    draftPts.push(pt);
    if (meta.pts > 1 && draftPts.length >= meta.pts) {
      if (activeTool === 'measure') {
        // Keep measure as temporary overlay until cleared or next measure
        drawings.push({ type: 'measure', color: '#38bdf8', points: draftPts });
        draftPts = [];
        setTool('cursor');
      } else {
        drawings.push({ type: activeTool, color: activeColor, points: draftPts });
        redoStack = [];
        saveDrawings(drawKey, drawings);
        draftPts = [];
        setTool('cursor');
      }
    } else {
      renderAll();
    }
  });

  window.addEventListener('mouseup', () => {
    if (isBrushing) {
      isBrushing = false;
      if (draftPts.length >= 2) {
        drawings.push({ type: activeTool, color: activeColor, points: draftPts });
        redoStack = [];
        saveDrawings(drawKey, drawings);
      }
      draftPts = []; renderAll();
    }
    isPanning = false;
    isScalingY = false;
  });

  mainCanvas.addEventListener('click', (e) => {
    if (activeTool !== 'cursor' || panMoved) return;
    const rect = mainCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (isOnPriceAxis(x)) return;
    pinnedIdx = idxForX(x, getViewRange());
    renderCandlePopup();
    renderAll();
  });

  // ---- Splitter Drag ----
  let isSplitting = false;
  splitter.addEventListener('mousedown', (e) => { e.preventDefault(); isSplitting = true; document.body.style.userSelect = 'none'; });
  window.addEventListener('mousemove', (e) => {
    if (!isSplitting) return;
    const colRect = chartCol.getBoundingClientRect();
    mainRatio = Math.max(0.45, Math.min(0.85, (e.clientY - colRect.top) / Math.max(200, colRect.height)));
    localStorage.setItem(STORAGE_SPLIT_KEY, String(mainRatio.toFixed(2)));
    layoutSizes(); renderAll();
  });
  window.addEventListener('mouseup', () => { if (isSplitting) { isSplitting = false; document.body.style.userSelect = ''; } });

  // ---- Undo / Redo ----
  const doUndo = () => {
    if (drawings.length > 0) {
      redoStack.push(drawings.pop());
      saveDrawings(drawKey, drawings.filter(d => d.type !== 'measure'));
      renderAll();
    }
  };
  const doRedo = () => {
    if (redoStack.length > 0) {
      drawings.push(redoStack.pop());
      saveDrawings(drawKey, drawings.filter(d => d.type !== 'measure'));
      renderAll();
    }
  };

  root.querySelector('#tv-undo-top')?.addEventListener('click', doUndo);
  root.querySelector('#tv-redo-top')?.addEventListener('click', doRedo);

  // ---- Toolbar Buttons ----
  root.querySelectorAll('.tv-tf-btn').forEach(btn => btn.addEventListener('click', () => switchTimeframe(btn.dataset.tf)));
  root.querySelectorAll('.tv-range-btn').forEach(btn => btn.addEventListener('click', () => applyQuickRange(btn.dataset.range)));
  root.querySelector('[data-tool="cursor"]')?.addEventListener('click', () => setTool('cursor'));
  root.querySelector('[data-tool="measure"]')?.addEventListener('click', () => setTool('measure'));

  root.querySelector('#tv-magnet-btn')?.addEventListener('click', (e) => {
    magnetOn = !magnetOn;
    e.currentTarget.classList.toggle('active', magnetOn);
    showToast(magnetOn ? '磁鐵模式已開啟：畫線將自動吸附 K 棒開高低收' : '磁鐵模式已關閉');
  });
  root.querySelector('#tv-lock-btn')?.addEventListener('click', (e) => {
    lockDrawings = !lockDrawings;
    e.currentTarget.classList.toggle('active', lockDrawings);
    e.currentTarget.textContent = lockDrawings ? '🔒' : '🔓';
    showToast(lockDrawings ? '已鎖定繪圖，防止誤觸修改' : '已解除繪圖鎖定');
  });
  root.querySelector('#tv-eye-btn')?.addEventListener('click', (e) => {
    hideDrawings = !hideDrawings;
    e.currentTarget.classList.toggle('active', hideDrawings);
    renderAll();
  });

  root.querySelectorAll('.tv-group-trigger').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const gid = btn.dataset.groupBtn;
      openFlyoutId = openFlyoutId === gid ? null : gid;
      root.querySelectorAll('.tv-flyout').forEach(f => f.classList.toggle('hidden', f.dataset.flyout !== openFlyoutId));
    });
  });
  root.querySelectorAll('.tv-flyout-item').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); setTool(btn.dataset.tool); }));
  root.querySelectorAll('.tv-color-dot').forEach(dot => dot.addEventListener('click', () => {
    activeColor = dot.dataset.color;
    root.querySelectorAll('.tv-color-dot').forEach(d => d.classList.toggle('active', d === dot));
  }));
  root.querySelector('#tv-clear-btn')?.addEventListener('click', () => {
    if (lockDrawings) { showToast('目前已鎖定繪圖，請先解鎖'); return; }
    if (drawings.length > 0 && window.confirm('確定要清除這張圖表上的全部畫線與註記嗎？')) {
      drawings = []; redoStack = []; saveDrawings(drawKey, drawings); renderAll();
    }
  });

  // Scale menu actions
  root.querySelector('#tv-scale-gear-btn')?.addEventListener('click', (e) => { e.stopPropagation(); toggleScaleMenu(null); });
  scaleMenu.querySelectorAll('[data-sm-act]').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const act = btn.dataset.smAct;
    if (act === 'reset') resetScaleAndView();
    else if (act === 'auto') { autoScale = !autoScale; if (autoScale) manualPriceBounds = null; }
    else if (act === 'invert') invertScale = !invertScale;
    else if (act === 'axis-side') { axisSide = axisSide === 'right' ? 'left' : 'right'; layoutSizes(); }
    syncScaleMenuChecks(); renderAll(); toggleScaleMenu(false);
  }));
  scaleMenu.querySelectorAll('[data-sm-mode]').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    scaleMode = btn.dataset.smMode;
    autoScale = true; manualPriceBounds = null;
    syncScaleMenuChecks(); renderAll(); toggleScaleMenu(false);
  }));

  root.querySelector('#tv-overlay-sel')?.addEventListener('change', (e) => { overlay = e.target.value; renderAll(); });
  root.querySelector('#tv-sub-sel')?.addEventListener('change', (e) => { subType = e.target.value; renderAll(); });
  root.querySelector('#tv-reset-btn')?.addEventListener('click', resetScaleAndView);

  const fsBtn = root.querySelector('#tv-fs-btn');
  const toggleFullscreen = () => {
    isFullscreen = !isFullscreen;
    root.classList.toggle('tv-fullscreen', isFullscreen);
    document.body.style.overflow = isFullscreen ? 'hidden' : '';
    fsBtn.textContent = isFullscreen ? '✕ 退出全螢幕' : '⛶ 全螢幕';
    layoutSizes(); renderAll();
  };
  fsBtn?.addEventListener('click', toggleFullscreen);

  // TradingView Keyboard Shortcuts (Alt+R / Alt+I / Alt+P / Alt+L / Esc)
  document.addEventListener('keydown', (e) => {
    if (!document.body.contains(root)) return;
    if (e.key === 'Escape') {
      if (activeTool !== 'cursor') setTool('cursor');
      else if (isFullscreen) toggleFullscreen();
      else toggleScaleMenu(false);
    } else if (e.altKey && e.key.toLowerCase() === 'r') {
      e.preventDefault(); resetScaleAndView();
    } else if (e.altKey && e.key.toLowerCase() === 'i') {
      e.preventDefault(); invertScale = !invertScale; syncScaleMenuChecks(); renderAll();
    } else if (e.altKey && e.key.toLowerCase() === 'p') {
      e.preventDefault(); scaleMode = scaleMode === 'percent' ? 'normal' : 'percent'; syncScaleMenuChecks(); renderAll();
    } else if (e.altKey && e.key.toLowerCase() === 'l') {
      e.preventDefault(); scaleMode = scaleMode === 'log' ? 'normal' : 'log'; syncScaleMenuChecks(); renderAll();
    }
  });

  window.addEventListener('click', () => {
    if (openFlyoutId) {
      openFlyoutId = null;
      root.querySelectorAll('.tv-flyout').forEach(f => f.classList.add('hidden'));
    }
    toggleScaleMenu(false);
  });

  window.addEventListener('resize', () => { layoutSizes(); renderAll(); });

  layoutSizes();
  renderAll();
}
