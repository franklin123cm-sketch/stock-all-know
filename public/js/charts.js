import { fmtNum, fmtPct, fmtInt, esc } from './state.js';

const LINE_COLORS = ['#38bdf8', '#fb7185', '#fbbf24', '#34d399', '#a78bfa'];

/**
 * Render clean responsive SVG Multi-Line Chart (Base 100 comparison, DCA growth, Thermometer 1Y history, Backtest)
 */
export function renderMultiLineSvg(series, lines, opts = {}) {
  if (!series || series.length < 2) {
    return `<div style="padding:24px;text-align:center;color:#94a3b8;">歷史序列資料不足，無法繪製曲線</div>`;
  }
  const W = opts.width || 760;
  const H = opts.height || 270;
  const padL = 56, padR = 18, padT = 22, padB = 32;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  let minY = opts.minY ?? Infinity;
  let maxY = opts.maxY ?? -Infinity;
  for (const pt of series) {
    for (const ln of lines) {
      const v = pt[ln.key];
      if (v != null && Number.isFinite(v)) {
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
      }
    }
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) { minY = 0; maxY = 100; }
  if (maxY === minY) { maxY += 10; minY -= 10; }
  const margin = (maxY - minY) * 0.08;
  if (opts.minY == null) minY -= margin;
  if (opts.maxY == null) maxY += margin;

  const xOf = (i) => padL + (i / (series.length - 1)) * plotW;
  const yOf = (v) => padT + plotH - ((v - minY) / (maxY - minY)) * plotH;

  // Grid lines (5 horizontal ticks)
  let gridSvg = '';
  for (let t = 0; t <= 4; t++) {
    const val = minY + ((maxY - minY) * t) / 4;
    const y = yOf(val);
    const label = opts.yFormat ? opts.yFormat(val) : (Math.abs(val) >= 1000 ? `${(val / 10000).toFixed(1)}萬` : val.toFixed(1));
    gridSvg += `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1e293b" stroke-width="1" />
      <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" fill="#94a3b8" font-size="11" text-anchor="end">${esc(label)}</text>
    `;
  }

  // Optional reference baseline (e.g. Base 100)
  if (opts.baseline != null && opts.baseline >= minY && opts.baseline <= maxY) {
    const by = yOf(opts.baseline);
    gridSvg += `<line x1="${padL}" y1="${by.toFixed(1)}" x2="${W - padR}" y2="${by.toFixed(1)}" stroke="#475569" stroke-dasharray="4 3" stroke-width="1.2" />`;
  }

  // X-axis date ticks (start, 25%, 50%, 75%, end)
  const tickIndices = [0, Math.floor(series.length * 0.25), Math.floor(series.length * 0.5), Math.floor(series.length * 0.75), series.length - 1];
  const uniqueIdx = [...new Set(tickIndices)];
  for (const idx of uniqueIdx) {
    const x = xOf(idx);
    const dt = series[idx]?.date || '';
    const anchor = idx === 0 ? 'start' : (idx === series.length - 1 ? 'end' : 'middle');
    gridSvg += `<text x="${x.toFixed(1)}" y="${H - 8}" fill="#94a3b8" font-size="11" text-anchor="${anchor}">${esc(dt)}</text>`;
  }

  // Paths
  let pathsSvg = '';
  lines.forEach((ln, lIdx) => {
    const color = ln.color || LINE_COLORS[lIdx % LINE_COLORS.length];
    let d = '';
    let lastPt = null;
    for (let i = 0; i < series.length; i++) {
      const v = series[i][ln.key];
      if (v == null || !Number.isFinite(v)) continue;
      const x = xOf(i).toFixed(1);
      const y = yOf(v).toFixed(1);
      d += (d === '' ? `M ${x} ${y}` : ` L ${x} ${y}`);
      lastPt = { x, y, v };
    }
    if (d) {
      pathsSvg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="${ln.dashed ? '1.8' : '2.3'}" ${ln.dashed ? 'stroke-dasharray="5 4"' : ''} />`;
      if (lastPt && opts.highlightEnd) {
        pathsSvg += `<circle cx="${lastPt.x}" cy="${lastPt.y}" r="4.5" fill="${color}" stroke="#090e1a" stroke-width="1.5" />`;
      }
    }
  });

  // Legend
  const legendHtml = `<div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:6px;font-size:12px;">
    ${lines.map((ln, idx) => {
      const c = ln.color || LINE_COLORS[idx % LINE_COLORS.length];
      const lastVal = [...series].reverse().find(p => p[ln.key] != null)?.[ln.key];
      const valTxt = lastVal != null ? (opts.yFormat ? opts.yFormat(lastVal) : fmtNum(lastVal, 2)) : '';
      return `<span style="display:inline-flex;align-items:center;gap:5px;">
        <span style="width:12px;height:3px;background:${c};display:inline-block;border-radius:2px;"></span>
        <span style="color:#e2e8f0;font-weight:600;">${esc(ln.label)}</span>
        ${valTxt ? `<strong style="color:${c};font-family:Consolas,monospace;">${esc(valTxt)}</strong>` : ''}
      </span>`;
    }).join('')}
  </div>`;

  return `
    ${legendHtml}
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      ${gridSvg}
      ${pathsSvg}
    </svg>
  `;
}

/**
 * Render K-Line Workbench (Candlesticks + MA/Bollinger + Sub-indicator: KD / MACD / RSI / Volume)
 */
export function renderKlineWorkbenchSvg(rawSeries, subType = 'kd', overlay = 'ma', barsCount = 90) {
  const series = (rawSeries || []).slice(-barsCount);
  if (series.length < 5) {
    return `<div style="padding:24px;text-align:center;color:#94a3b8;">K 線歷史資料不足</div>`;
  }
  const W = 820, H = 410;
  const padL = 58, padR = 16, topT = 18, mainH = 230, gapH = 26, subH = 104;
  const plotW = W - padL - padR;
  const subTop = topT + mainH + gapH;

  let minP = Infinity, maxP = -Infinity;
  for (const b of series) {
    if (b.low < minP) minP = b.low;
    if (b.high > maxP) maxP = b.high;
    if (overlay === 'bb') {
      if (b.bbLower != null && b.bbLower < minP) minP = b.bbLower;
      if (b.bbUpper != null && b.bbUpper > maxP) maxP = b.bbUpper;
    } else {
      for (const k of ['ma5', 'ma20', 'ma60']) {
        if (b[k] != null) {
          if (b[k] < minP) minP = b[k];
          if (b[k] > maxP) maxP = b[k];
        }
      }
    }
  }
  const padP = (maxP - minP) * 0.06 || 1;
  minP -= padP; maxP += padP;

  const stepX = plotW / series.length;
  const candleW = Math.max(2, Math.min(9, stepX * 0.68));
  const xCenter = (i) => padL + (i + 0.5) * stepX;
  const yPrice = (p) => topT + mainH - ((p - minP) / (maxP - minP)) * mainH;

  let svg = '';
  // Price grid
  for (let t = 0; t <= 4; t++) {
    const pv = minP + ((maxP - minP) * t) / 4;
    const y = yPrice(pv);
    svg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1e293b" stroke-width="1"/>
            <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" fill="#94a3b8" font-size="11" text-anchor="end">${pv.toFixed(pv >= 100 ? 1 : 2)}</text>`;
  }

  // Candlesticks (Taiwan Red = Close >= Open, Green = Close < Open)
  for (let i = 0; i < series.length; i++) {
    const b = series[i];
    const xc = xCenter(i);
    const isUp = b.close >= b.open;
    const color = isUp ? '#fb7185' : '#34d399';
    const yH = yPrice(b.high);
    const yL = yPrice(b.low);
    const yO = yPrice(b.open);
    const yC = yPrice(b.close);
    const bodyTop = Math.min(yO, yC);
    const bodyH = Math.max(1.4, Math.abs(yC - yO));
    svg += `<line x1="${xc.toFixed(1)}" y1="${yH.toFixed(1)}" x2="${xc.toFixed(1)}" y2="${yL.toFixed(1)}" stroke="${color}" stroke-width="1.1"/>`;
    svg += `<rect x="${(xc - candleW / 2).toFixed(1)}" y="${bodyTop.toFixed(1)}" width="${candleW.toFixed(1)}" height="${bodyH.toFixed(1)}" fill="${color}"/>`;
  }

  // Overlay lines
  const drawOverlayLine = (key, color, dashed = false) => {
    let d = '';
    for (let i = 0; i < series.length; i++) {
      const v = series[i][key];
      if (v == null) continue;
      d += (d ? ' L ' : 'M ') + `${xCenter(i).toFixed(1)} ${yPrice(v).toFixed(1)}`;
    }
    if (d) svg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.5" ${dashed ? 'stroke-dasharray="4 3"' : ''}/>`;
  };

  if (overlay === 'bb') {
    drawOverlayLine('bbUpper', '#a78bfa', true);
    drawOverlayLine('ma20', '#fbbf24', false);
    drawOverlayLine('bbLower', '#a78bfa', true);
  } else {
    drawOverlayLine('ma5', '#38bdf8');
    drawOverlayLine('ma20', '#fbbf24');
    drawOverlayLine('ma60', '#c084fc');
  }

  // Sub-chart frame
  svg += `<rect x="${padL}" y="${subTop}" width="${plotW}" height="${subH}" fill="rgba(15,23,42,0.4)" stroke="#1e293b"/>`;

  if (subType === 'kd') {
    const ySub = (v) => subTop + subH - (Math.max(0, Math.min(100, v)) / 100) * subH;
    for (const lv of [20, 50, 80]) {
      const y = ySub(lv);
      svg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#334155" stroke-dasharray="3 3"/>
              <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" fill="#94a3b8" font-size="10" text-anchor="end">${lv}</text>`;
    }
    let dK = '', dD = '';
    for (let i = 0; i < series.length; i++) {
      if (series[i].k != null) dK += (dK ? ' L ' : 'M ') + `${xCenter(i).toFixed(1)} ${ySub(series[i].k).toFixed(1)}`;
      if (series[i].d != null) dD += (dD ? ' L ' : 'M ') + `${xCenter(i).toFixed(1)} ${ySub(series[i].d).toFixed(1)}`;
    }
    svg += `<path d="${dK}" fill="none" stroke="#38bdf8" stroke-width="1.6"/>`;
    svg += `<path d="${dD}" fill="none" stroke="#fbbf24" stroke-width="1.6"/>`;
  } else if (subType === 'rsi') {
    const ySub = (v) => subTop + subH - (Math.max(0, Math.min(100, v)) / 100) * subH;
    for (const lv of [30, 50, 70]) {
      const y = ySub(lv);
      svg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#334155" stroke-dasharray="3 3"/>
              <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" fill="#94a3b8" font-size="10" text-anchor="end">${lv}</text>`;
    }
    let dR = '';
    for (let i = 0; i < series.length; i++) {
      if (series[i].rsi14 != null) dR += (dR ? ' L ' : 'M ') + `${xCenter(i).toFixed(1)} ${ySub(series[i].rsi14).toFixed(1)}`;
    }
    svg += `<path d="${dR}" fill="none" stroke="#f472b6" stroke-width="1.8"/>`;
  } else if (subType === 'macd') {
    let maxAbs = 0.5;
    for (const b of series) {
      for (const k of ['dif', 'dea', 'macdHist']) {
        if (b[k] != null && Math.abs(b[k]) > maxAbs) maxAbs = Math.abs(b[k]);
      }
    }
    maxAbs *= 1.1;
    const ySub = (v) => subTop + subH / 2 - (v / maxAbs) * (subH / 2);
    const yZero = ySub(0);
    svg += `<line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${W - padR}" y2="${yZero.toFixed(1)}" stroke="#475569"/>`;
    for (let i = 0; i < series.length; i++) {
      const h = series[i].macdHist;
      if (h == null) continue;
      const xc = xCenter(i);
      const yH = ySub(h);
      const top = Math.min(yZero, yH);
      const bh = Math.max(1, Math.abs(yH - yZero));
      svg += `<rect x="${(xc - candleW / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${candleW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${h >= 0 ? '#fb7185' : '#34d399'}" opacity="0.8"/>`;
    }
    let dDif = '', dDea = '';
    for (let i = 0; i < series.length; i++) {
      if (series[i].dif != null) dDif += (dDif ? ' L ' : 'M ') + `${xCenter(i).toFixed(1)} ${ySub(series[i].dif).toFixed(1)}`;
      if (series[i].dea != null) dDea += (dDea ? ' L ' : 'M ') + `${xCenter(i).toFixed(1)} ${ySub(series[i].dea).toFixed(1)}`;
    }
    svg += `<path d="${dDif}" fill="none" stroke="#38bdf8" stroke-width="1.5"/>`;
    svg += `<path d="${dDea}" fill="none" stroke="#fbbf24" stroke-width="1.5"/>`;
  } else {
    // Volume
    const maxV = Math.max(...series.map(b => b.volumeLots || 0), 1);
    const ySub = (v) => subTop + subH - (v / maxV) * (subH - 8);
    svg += `<text x="${padL - 6}" y="${subTop + 12}" fill="#94a3b8" font-size="10" text-anchor="end">${fmtInt(maxV)}張</text>`;
    for (let i = 0; i < series.length; i++) {
      const b = series[i];
      const xc = xCenter(i);
      const yV = ySub(b.volumeLots || 0);
      svg += `<rect x="${(xc - candleW / 2).toFixed(1)}" y="${yV.toFixed(1)}" width="${candleW.toFixed(1)}" height="${(subTop + subH - yV).toFixed(1)}" fill="${b.close >= b.open ? '#fb7185' : '#34d399'}" opacity="0.75"/>`;
    }
  }

  // Date ticks
  for (const idx of [0, Math.floor(series.length / 2), series.length - 1]) {
    const anchor = idx === 0 ? 'start' : (idx === series.length - 1 ? 'end' : 'middle');
    svg += `<text x="${xCenter(idx).toFixed(1)}" y="${H - 8}" fill="#94a3b8" font-size="11" text-anchor="${anchor}">${esc(series[idx].date)}</text>`;
  }

  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${svg}</svg>`;
}

/**
 * Render 0-100 5-Zone Market Risk Thermometer Semicircle Gauge SVG
 */
export function renderThermometerGaugeSvg(score, zone, zoneColor) {
  const s = Math.max(0, Math.min(100, Number(score) || 0));
  const cx = 180, cy = 155, r = 115;

  const polar = (deg, rad = r) => {
    const radAngle = (Math.PI * (180 - deg)) / 180;
    return {
      x: cx + rad * Math.cos(radAngle),
      y: cy - rad * Math.sin(radAngle)
    };
  };

  const arcSeg = (pStart, pEnd, color) => {
    const p1 = polar(pStart * 1.8);
    const p2 = polar(pEnd * 1.8);
    return `<path d="M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${r} ${r} 0 0 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}" fill="none" stroke="${color}" stroke-width="22" stroke-linecap="butt"/>`;
  };

  const zones = [
    { a: 0.4, b: 19.6, c: '#3b82f6', label: '冰冷', mid: 10 },
    { a: 20.4, b: 39.6, c: '#06b6d4', label: '偏冷', mid: 30 },
    { a: 40.4, b: 59.6, c: '#10b981', label: '中性', mid: 50 },
    { a: 60.4, b: 79.6, c: '#f59e0b', label: '偏熱', mid: 70 },
    { a: 80.4, b: 99.6, c: '#ef4444', label: '過熱', mid: 90 }
  ];

  const tip = polar(s * 1.8, r - 18);

  return `
    <svg viewBox="0 0 360 195" style="max-width:360px;margin:0 auto;display:block;">
      ${zones.map(z => arcSeg(z.a, z.b, z.c)).join('')}
      ${zones.map(z => {
        const lp = polar(z.mid * 1.8, r + 24);
        return `<text x="${lp.x.toFixed(1)}" y="${lp.y.toFixed(1)}" fill="${z.c}" font-size="11.5" font-weight="700" text-anchor="middle">${z.label}</text>`;
      }).join('')}
      <line x1="${cx}" y1="${cy}" x2="${tip.x.toFixed(1)}" y2="${tip.y.toFixed(1)}" stroke="#f8fafc" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="7" fill="#f8fafc"/>
      <text x="${cx}" y="${cy - 28}" fill="${zoneColor || '#f8fafc'}" font-size="34" font-weight="900" font-family="Consolas,monospace" text-anchor="middle">${s}</text>
      <text x="${cx}" y="${cy + 24}" fill="${zoneColor || '#f8fafc'}" font-size="15" font-weight="800" text-anchor="middle">目前區間：${esc(zone)}（0–100）</text>
    </svg>
  `;
}

/**
 * Render 5-Axis Rule Score Radar SVG
 */
export function renderRadarSvg(radar) {
  const axes = [
    { label: '技術趨勢', val: radar?.tech ?? 50 },
    { label: '法人籌碼', val: radar?.chip ?? 50 },
    { label: '基本面', val: radar?.fundamental ?? 50 },
    { label: '估值風控', val: radar?.valuationRisk ?? 50 },
    { label: '流動性', val: radar?.liquidity ?? 50 }
  ];
  const cx = 130, cy = 112, maxR = 72;
  const ptAt = (i, frac) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
    return {
      x: cx + maxR * frac * Math.cos(ang),
      y: cy + maxR * frac * Math.sin(ang)
    };
  };

  let grid = '';
  for (const lv of [0.33, 0.66, 1]) {
    const pts = axes.map((_, i) => {
      const p = ptAt(i, lv);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');
    grid += `<polygon points="${pts}" fill="none" stroke="#23304f" stroke-width="1"/>`;
  }
  axes.forEach((ax, i) => {
    const pEnd = ptAt(i, 1);
    const pLbl = ptAt(i, 1.27);
    grid += `<line x1="${cx}" y1="${cy}" x2="${pEnd.x.toFixed(1)}" y2="${pEnd.y.toFixed(1)}" stroke="#23304f"/>`;
    grid += `<text x="${pLbl.x.toFixed(1)}" y="${(pLbl.y + 4).toFixed(1)}" fill="#cbd5e1" font-size="11" text-anchor="middle">${ax.label}(${ax.val})</text>`;
  });

  const valPts = axes.map((ax, i) => {
    const p = ptAt(i, Math.max(0.1, Math.min(1, ax.val / 100)));
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(' ');

  return `
    <svg viewBox="0 0 260 220" style="max-width:250px;margin:0 auto;display:block;">
      ${grid}
      <polygon points="${valPts}" fill="rgba(56,189,248,0.25)" stroke="#38bdf8" stroke-width="2"/>
    </svg>
  `;
}

/**
 * Render 1-12 Monthly Cashflow Bar Chart SVG
 */
export function renderMonthlyBarSvg(months) {
  const W = 680, H = 210, padL = 52, padR = 16, padT = 20, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxVal = Math.max(...months.map(m => m.amount || 0), 100);

  let svg = '';
  for (let t = 0; t <= 3; t++) {
    const v = (maxVal * t) / 3;
    const y = padT + plotH - (v / maxVal) * plotH;
    svg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1e293b"/>
            <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" fill="#94a3b8" font-size="10.5" text-anchor="end">${fmtInt(v)}</text>`;
  }

  const slotW = plotW / 12;
  const barW = Math.min(32, slotW * 0.62);
  months.forEach((m, idx) => {
    const x = padL + idx * slotW + (slotW - barW) / 2;
    const bh = ((m.amount || 0) / maxVal) * plotH;
    const y = padT + plotH - bh;
    const hasPay = (m.amount || 0) > 0;
    svg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, bh).toFixed(1)}" rx="3" fill="${hasPay ? '#38bdf8' : '#1e293b'}"/>`;
    if (hasPay) {
      svg += `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 4).toFixed(1)}" fill="#7dd3fc" font-size="10" text-anchor="middle">${fmtInt(m.amount)}</text>`;
    }
    svg += `<text x="${(x + barW / 2).toFixed(1)}" y="${H - 8}" fill="#cbd5e1" font-size="11" text-anchor="middle">${esc(m.month)}</text>`;
  });

  return `<svg viewBox="0 0 ${W} ${H}">${svg}</svg>`;
}

/**
 * Task Report Exporters: PNG Canvas Card / CSV Data / Offline Standalone HTML
 */
export function exportTaskReportPng(stockPayload) {
  const s = stockPayload.security;
  const ai = stockPayload.aiEval;
  const fund = stockPayload.fundamentals;
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#090e1a';
  ctx.fillRect(0, 0, 960, 600);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, 928, 568);

  // Header
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 26px "Microsoft JhengHei", sans-serif';
  ctx.fillText('股海萬事通 v1.5.2 — 盤後量化研究任務報告', 40, 62);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px "Microsoft JhengHei", sans-serif';
  ctx.fillText(`${s.code} ${s.name}（${s.market}${s.isEtf ? ' ETF' : ''}）`, 40, 114);

  ctx.fillStyle = (s.changePct || 0) >= 0 ? '#fb7185' : '#34d399';
  ctx.font = 'bold 30px Consolas, monospace';
  ctx.fillText(`收盤 ${fmtNum(s.close, 2)} (${fmtPct(s.changePct)})`, 540, 114);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '15px "Microsoft JhengHei", sans-serif';
  ctx.fillText(`盤後資料日期：${stockPayload.dataDate} ｜ 來源：證交所／櫃買中心／集保／公開財報（報酬採含息還原口徑）`, 40, 148);

  // Key metrics boxes
  const rows = [
    [`規則綜合評分：${ai.totalScore} / 100`, `季線狀態：${s.belowMa60 ? '跌破季線 (收盤 < 60MA)' : '站上季線或無警示'}`, `60日季線：${fmtNum(s.ma60, 2)}`],
    [`近1月含息報酬：${fmtPct(s.returns?.m1)}`, `近3月含息報酬：${fmtPct(s.returns?.m3)}`, `近1年含息報酬：${fmtPct(s.returns?.y1)}`],
    [`本益比(PE)：${s.isEtf ? '—' : fmtNum(s.pe, 2)}`, `現金殖利率：${fmtPct(s.dividendYield)}`, `外資近5日累計：${fmtInt(s.foreign5dLots)} 張`],
    [`自由現金流：${s.isEtf ? '—' : (fund?.fcfBillion != null ? fund.fcfBillion + ' 億' : '無資料')}`, `資產負債比：${s.isEtf ? '—' : fmtPct(fund?.debtRatioPct)}`, `近5年營收CAGR：${s.isEtf ? '—' : fmtPct(fund?.revCagr5yPct)}`]
  ];

  let y = 195;
  ctx.font = 'bold 18px "Microsoft JhengHei", sans-serif';
  for (const r of rows) {
    ctx.fillStyle = '#121a2f';
    ctx.fillRect(40, y - 28, 880, 48);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(r[0], 56, y);
    ctx.fillText(r[1], 350, y);
    ctx.fillText(r[2], 660, y);
    y += 62;
  }

  ctx.fillStyle = '#fde68a';
  ctx.font = '16px "Microsoft JhengHei", sans-serif';
  ctx.fillText(`估值區間判定：${ai.valuationVerdict}`, 40, 468);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '14px "Microsoft JhengHei", sans-serif';
  ctx.fillText((ai.valuationBasis || '').slice(0, 58), 40, 494);
  if ((ai.valuationBasis || '').length > 58) {
    ctx.fillText((ai.valuationBasis || '').slice(58, 116), 40, 516);
  }

  ctx.fillStyle = '#64748b';
  ctx.font = '13px "Microsoft JhengHei", sans-serif';
  ctx.fillText('聲明：本報告由公開透明規則自動彙整盤後資料，不代表專有黑盒 AI 模型，僅供資訊參考，絕非買賣建議亦不預測漲跌。', 40, 558);

  const link = document.createElement('a');
  link.download = `股海萬事通_${s.code}_${stockPayload.dataDate}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function exportTaskReportCsv(stockPayload) {
  const s = stockPayload.security;
  const ai = stockPayload.aiEval;
  const fund = stockPayload.fundamentals;
  const pairs = [
    ['報告版本', '股海萬事通 v1.5.2'],
    ['資料日期', stockPayload.dataDate],
    ['資料來源', '臺灣證券交易所 / 證券櫃檯買賣中心 / 集保結算所 / 公開財報'],
    ['報酬口徑', '含息還原（配息再投入＋分割還原）'],
    ['代號', s.code],
    ['名稱', s.name],
    ['市場別', `${s.market}${s.isEtf ? ' ETF' : ''}`],
    ['收盤價', s.close ?? '無資料'],
    ['當日漲跌幅(%)', s.changePct ?? '無資料'],
    ['60日均線(季線)', s.ma60 ?? '無資料'],
    ['季線位置標籤', s.belowMa60 ? '跌破季線' : '未跌破季線'],
    ['本益比(PE)', s.isEtf ? '—' : (s.pe ?? '無資料')],
    ['股價淨值比(PB)', s.pb ?? '無資料'],
    ['殖利率(%)', s.dividendYield ?? '無資料'],
    ['外資近5日買賣超(張)', s.foreign5dLots ?? '無資料'],
    ['近1月含息報酬(%)', s.returns?.m1 ?? '資料不足'],
    ['近3月含息報酬(%)', s.returns?.m3 ?? '資料不足'],
    ['近6月含息報酬(%)', s.returns?.m6 ?? '資料不足'],
    ['近1年含息報酬(%)', s.returns?.y1 ?? '資料不足'],
    ['近3年含息報酬(%)', s.returns?.y3 ?? '資料不足'],
    ['近5年含息報酬(%)', s.returns?.y5 ?? '資料不足'],
    ['年化波動度(%)', s.volatility1Y ?? '無資料'],
    ['自由現金流(億元)', s.isEtf ? '不適用' : (fund?.fcfBillion ?? '無資料')],
    ['負債比(%)', s.isEtf ? '不適用' : (fund?.debtRatioPct ?? '無資料')],
    ['近5年營收成長CAGR(%)', s.isEtf ? '不適用' : (fund?.revCagr5yPct ?? '無資料')],
    ['估值結論', ai.valuationVerdict],
    ['透明規則總分', ai.totalScore],
    ['免責聲明', '僅供盤後參考，非投資買賣建議，不預測漲跌']
  ];
  const csv = '\uFEFF' + pairs.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.download = `股海萬事通_${s.code}_${stockPayload.dataDate}.csv`;
  link.href = URL.createObjectURL(blob);
  link.click();
}

export function exportTaskReportHtml(stockPayload) {
  const s = stockPayload.security;
  const ai = stockPayload.aiEval;
  const fund = stockPayload.fundamentals;
  const bt = stockPayload.backtest;
  const html = `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>股海萬事通 離線任務報告 — ${esc(s.code)} ${esc(s.name)}</title>
<style>
  body{font-family:"Microsoft JhengHei",sans-serif;background:#090e1a;color:#f1f5f9;max-width:880px;margin:24px auto;padding:20px;line-height:1.6;}
  .card{background:#121a2f;border:1px solid #23304f;border-radius:10px;padding:16px 20px;margin-bottom:16px;}
  h1,h2{margin-top:0;color:#38bdf8;}
  table{width:100%;border-collapse:collapse;}
  th,td{padding:8px 10px;border-bottom:1px solid #23304f;text-align:left;}
  th{color:#94a3b8;}
  .warn{background:rgba(245,158,11,0.14);border:1px solid rgba(245,158,11,0.4);padding:10px 14px;border-radius:8px;color:#fde68a;font-size:13px;}
</style>
</head>
<body>
  <div class="card">
    <h1>股海萬事通（台股與ETF AI分析 v1.5.2）離線研究報告</h1>
    <p><strong>標的：</strong>${esc(s.code)} ${esc(s.name)}（${esc(s.market)}${s.isEtf ? ' ETF' : ''}） ${s.belowMa60 ? '<strong style="color:#fbbf24;">[跌破季線]</strong>' : ''}</p>
    <p><strong>盤後資料日期：</strong>${esc(stockPayload.dataDate)} ｜ <strong>資料來源：</strong>證交所、櫃買中心、集保結算所與公開財報 ｜ <strong>績效口徑：</strong>全部報酬採配息再投入＋分割還原之<strong>含息口徑</strong></p>
  </div>
  <div class="card">
    <h2>核心價格、含息績效與估值籌碼</h2>
    <table>
      <tr><th>收盤價 / 漲跌幅</th><td>${fmtNum(s.close, 2)}（${fmtPct(s.changePct)}）</td><th>60日季線 (MA60)</th><td>${fmtNum(s.ma60, 2)}</td></tr>
      <tr><th>本益比 (PE)</th><td>${s.isEtf ? '—' : fmtNum(s.pe, 2)}</td><th>殖利率</th><td>${fmtPct(s.dividendYield)}</td></tr>
      <tr><th>近1月 / 3月含息報酬</th><td>${fmtPct(s.returns?.m1)} ／ ${fmtPct(s.returns?.m3)}</td><th>近1年 / 5年含息報酬</th><td>${fmtPct(s.returns?.y1)} ／ ${fmtPct(s.returns?.y5, 2, '資料不足/未滿5年')}</td></tr>
      <tr><th>外資近5日累計</th><td>${fmtInt(s.foreign5dLots)} 張</td><th>年化波動度</th><td>${fmtPct(s.volatility1Y)}</td></tr>
      <tr><th>自由現金流 (FCF)</th><td>${s.isEtf ? '—' : (fund?.fcfBillion != null ? fund.fcfBillion + ' 億元' : '無資料')}</td><th>資產負債比</th><td>${s.isEtf ? '—' : fmtPct(fund?.debtRatioPct)}</td></tr>
      <tr><th>近5年營收成長 (CAGR)</th><td>${s.isEtf ? '—' : fmtPct(fund?.revCagr5yPct)}</td><th>估值判斷</th><td>${esc(ai.valuationVerdict)}</td></tr>
    </table>
    <p style="color:#cbd5e1;font-size:13.5px;"><strong>估值依據：</strong>${esc(ai.valuationBasis)}</p>
  </div>
  ${bt && !bt.error ? `
  <div class="card">
    <h2>5MA × 20MA 策略回測 vs 一直抱著不動（含息口徑・每趟來回成本 0.585%）</h2>
    <p>期間：${esc(bt.actualStartDate)} ～ ${esc(bt.actualEndDate)}</p>
    <table>
      <tr><th>比較項目</th><th>均線策略（期初 5MA>20MA 即持有）</th><th>一直抱著不動（買進持有・含息）</th></tr>
      <tr><td>總報酬率（含息）</td><td>${fmtPct(bt.strategy.totalReturnPct)}</td><td>${fmtPct(bt.buyAndHold.totalReturnPct)}</td></tr>
      <tr><td>年化報酬率</td><td>${fmtPct(bt.strategy.cagrPct)}</td><td>${fmtPct(bt.buyAndHold.cagrPct)}</td></tr>
      <tr><td>最大回撤 (Max Drawdown)</td><td>${fmtPct(bt.strategy.maxDrawdownPct)}</td><td>${fmtPct(bt.buyAndHold.maxDrawdownPct)}</td></tr>
    </table>
  </div>` : ''}
  <div class="warn">
    <strong>誠實與免責聲明：</strong>${esc(ai.algorithmNote)} 過去歷史含息績效與回測數據不代表未來實際表現，本報告僅供教育與資訊整理參考，絕不構成任何買賣建議。
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const link = document.createElement('a');
  link.download = `股海萬事通_離線報告_${s.code}_${stockPayload.dataDate}.html`;
  link.href = URL.createObjectURL(blob);
  link.click();
}
