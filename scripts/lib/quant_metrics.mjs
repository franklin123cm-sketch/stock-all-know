// Shared transparent quantitative & scoring formulas for Stock-All-Know v1.5.2

export function round(num, digits = 2) {
  if (num == null || !Number.isFinite(num)) return null;
  const f = 10 ** digits;
  return Math.round(num * f) / f;
}

export function calcSMA(arr, period) {
  if (!arr || arr.length < period) return null;
  let sum = 0;
  for (let i = arr.length - period; i < arr.length; i++) {
    if (arr[i] == null || !Number.isFinite(arr[i])) return null;
    sum += arr[i];
  }
  return sum / period;
}

export function calcRSI(closes, period = 14) {
  if (!closes || closes.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return round(100 - 100 / (1 + rs), 2);
}

/**
 * Parse Yahoo Finance v8 chart result into clean daily bars with BOTH:
 * - rawClose: unadjusted for dividends (split-continuous for MA charting, and raw pre-split if needed)
 * - adjClose: total-return series (dividend reinvested + split adjusted)
 */
export function parseYahooChart(chartResult) {
  if (!chartResult || !chartResult.timestamp || !chartResult.indicators?.quote?.[0]) {
    return null;
  }
  const ts = chartResult.timestamp;
  const q = chartResult.indicators.quote[0];
  const adjArr = chartResult.indicators.adjclose?.[0]?.adjclose || [];
  const splitsObj = chartResult.events?.splits || {};
  const divsObj = chartResult.events?.dividends || {};

  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const c = q.close?.[i];
    if (c == null || !Number.isFinite(c) || c <= 0) continue;
    // Convert UTC timestamp to Taiwan YYYY-MM-DD (UTC+8)
    const d = new Date((ts[i] + 8 * 3600) * 1000).toISOString().slice(0, 10);
    const adj = (adjArr[i] != null && Number.isFinite(adjArr[i]) && adjArr[i] > 0) ? adjArr[i] : c;
    bars.push({
      date: d,
      open: round(q.open?.[i] ?? c, 3),
      high: round(q.high?.[i] ?? c, 3),
      low: round(q.low?.[i] ?? c, 3),
      close: round(c, 3),
      adjClose: round(adj, 4),
      volume: Math.round(q.volume?.[i] ?? 0)
    });
  }

  // Deduplicate by date (keep latest entry per date)
  const byDate = new Map();
  for (const b of bars) byDate.set(b.date, b);
  const cleanBars = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));

  const splits = Object.values(splitsObj).map(s => ({
    date: new Date((s.date + 8 * 3600) * 1000).toISOString().slice(0, 10),
    numerator: s.numerator,
    denominator: s.denominator,
    ratio: s.splitRatio || `${s.numerator}:${s.denominator}`
  })).sort((a, b) => a.date.localeCompare(b.date));

  const dividends = Object.values(divsObj).map(dv => ({
    date: new Date((dv.date + 8 * 3600) * 1000).toISOString().slice(0, 10),
    amount: round(dv.amount, 4)
  })).sort((a, b) => a.date.localeCompare(b.date));

  return { bars: cleanBars, splits, dividends, hasAdjClose: adjArr.length > 0 };
}

/**
 * Compute multi-period Total Return (含息還原報酬 %) from cleanBars using adjClose.
 * If history does not reach target lookback date (within 12 calendar days tolerance), returns null ("資料不足/成立未滿").
 */
export function computeTotalReturns(bars) {
  if (!bars || bars.length < 2) {
    return { w1: null, m1: null, m3: null, m6: null, y1: null, y3: null, y5: null, y10: null, ytd: null };
  }
  const last = bars[bars.length - 1];
  const lastDate = new Date(last.date + 'T00:00:00Z');
  const firstDate = new Date(bars[0].date + 'T00:00:00Z');

  function findBarOnOrBefore(targetDateObj, toleranceDays = 15) {
    // If asset wasn't listed yet (firstDate is more than toleranceDays after targetDate), return null!
    if ((firstDate - targetDateObj) / 86400000 > toleranceDays) return null;
    const targetStr = targetDateObj.toISOString().slice(0, 10);
    // Binary or reverse scan for bar <= targetStr (or closest within tolerance)
    for (let i = bars.length - 1; i >= 0; i--) {
      if (bars[i].date <= targetStr) return bars[i];
    }
    return bars[0];
  }

  function calcPct(daysBack, yearsBack = 0, monthsBack = 0) {
    const dt = new Date(lastDate);
    if (yearsBack) dt.setUTCFullYear(dt.getUTCFullYear() - yearsBack);
    if (monthsBack) dt.setUTCMonth(dt.getUTCMonth() - monthsBack);
    if (daysBack) dt.setUTCDate(dt.getUTCDate() - daysBack);
    const ref = findBarOnOrBefore(dt);
    if (!ref || !ref.adjClose || ref.adjClose <= 0) return null;
    return round(((last.adjClose / ref.adjClose) - 1) * 100, 2);
  }

  // YTD: last trading day of previous calendar year
  const prevYearEnd = new Date(`${lastDate.getUTCFullYear() - 1}-12-31T00:00:00Z`);
  const ytdRef = findBarOnOrBefore(prevYearEnd, 10);
  const ytd = (ytdRef && ytdRef.adjClose > 0)
    ? round(((last.adjClose / ytdRef.adjClose) - 1) * 100, 2)
    : null;

  return {
    w1: calcPct(7, 0, 0),
    m1: calcPct(0, 0, 1),
    m3: calcPct(0, 0, 3),
    m6: calcPct(0, 0, 6),
    y1: calcPct(0, 1, 0),
    y3: calcPct(0, 3, 0),
    y5: calcPct(0, 5, 0),
    y10: calcPct(0, 10, 0),
    ytd
  };
}

export function computeRiskAndMA(bars) {
  if (!bars || bars.length === 0) return {};
  const closes = bars.map(b => b.close);
  const vols = bars.map(b => b.volume);

  const ma5 = round(calcSMA(closes, 5), 2);
  const ma10 = round(calcSMA(closes, 10), 2);
  const ma20 = round(calcSMA(closes, 20), 2);
  const ma60 = round(calcSMA(closes, 60), 2);
  const ma120 = round(calcSMA(closes, 120), 2);
  const ma240 = round(calcSMA(closes, 240), 2);
  const rsi14 = calcRSI(closes, 14);

  const lastClose = closes[closes.length - 1];
  // v1.5.2 rule: "收盤價低於 60 日均線（季線）時標「跌破季線」；站上季線不標，資料不足 60 日不標"
  const belowMa60 = (ma60 != null && bars.length >= 60) ? (lastClose < ma60) : false;

  const avgVol20Shares = calcSMA(vols, Math.min(20, vols.length));
  const avgVol20dLots = avgVol20Shares != null ? Math.round(avgVol20Shares / 1000) : null;

  // 1-Year annualized volatility (%) & Max Drawdown (%) using adjClose
  const slice1Y = bars.slice(-252);
  let volatility1Y = null;
  if (slice1Y.length >= 20) {
    const rets = [];
    for (let i = 1; i < slice1Y.length; i++) {
      if (slice1Y[i - 1].adjClose > 0) {
        rets.push(Math.log(slice1Y[i].adjClose / slice1Y[i - 1].adjClose));
      }
    }
    if (rets.length >= 15) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
      volatility1Y = round(Math.sqrt(variance * 252) * 100, 2);
    }
  }

  function calcWindowMDD(subBars) {
    if (!subBars || subBars.length < 5) return null;
    let peak = subBars[0].adjClose;
    let mdd = 0;
    for (const b of subBars) {
      if (b.adjClose > peak) peak = b.adjClose;
      const dd = (b.adjClose - peak) / peak;
      if (dd < mdd) mdd = dd;
    }
    return round(mdd * 100, 2); // negative percentage e.g. -24.5
  }

  const maxDrawdown1Y = calcWindowMDD(slice1Y);
  const maxDrawdown3Y = bars.length >= 500 ? calcWindowMDD(bars.slice(-756)) : null;
  const maxDrawdownAll = calcWindowMDD(bars);

  // Historical crisis window drawdowns (if asset existed in 2020 or 2022)
  const bars2020 = bars.filter(b => b.date >= '2020-01-01' && b.date <= '2020-04-30');
  const bars2022 = bars.filter(b => b.date >= '2022-01-01' && b.date <= '2022-11-15');
  const dd2020Covid = bars2020.length >= 30 ? calcWindowMDD(bars2020) : null;
  const dd2022RateHike = bars2022.length >= 100 ? calcWindowMDD(bars2022) : null;

  return {
    ma5, ma10, ma20, ma60, ma120, ma240,
    rsi14,
    belowMa60,
    has60d: bars.length >= 60,
    avgVol20dLots,
    volatility1Y,
    maxDrawdown1Y,
    maxDrawdown3Y,
    maxDrawdownAll,
    crisisDrawdowns: {
      covid2020: dd2020Covid,
      rateHike2022: dd2022RateHike
    }
  };
}

/**
 * Market Risk Thermometer (v1.2 + v1.4 15-indicator transparent scoring model, 0-100)
 * Zones: 0-20 冰冷 | 21-40 偏冷 | 41-60 中性 | 61-80 偏熱 | 81-100 過熱
 */
export function clampScore(val) {
  return Math.max(0, Math.min(100, Math.round(val)));
}

export function linearMap(val, coldVal, hotVal) {
  if (val == null || !Number.isFinite(val)) return null;
  if (hotVal === coldVal) return 50;
  const t = (val - coldVal) / (hotVal - coldVal);
  return clampScore(t * 100);
}

export function getThermometerZone(score) {
  if (score <= 20) {
    return {
      zone: '冰冷',
      color: '#3b82f6',
      summary: '市場跌深、恐慌情緒偏高，多數股票位於均線下方；歷史經驗顯示波動仍大，不代表已經落底，切忌盲目重押或開槓桿。'
    };
  }
  if (score <= 40) {
    return {
      zone: '偏冷',
      color: '#06b6d4',
      summary: '市場氣氛偏向保守觀望，籌碼與動能處於整理階段；留意自身部位的現金流與風險承受度，無須急於猜測轉折。'
    };
  }
  if (score <= 60) {
    return {
      zone: '中性',
      color: '#10b981',
      summary: '市場多空力道相對均衡，指數與多數指標處於常態波動區間；適合檢視手中持股分散度與基本面體質。'
    };
  }
  if (score <= 80) {
    return {
      zone: '偏熱',
      color: '#f59e0b',
      summary: '市場樂觀情緒升溫，指數與均線正乖離擴大、資金交投活絡；留意追高風險與單一題材過度集中的波動。'
    };
  }
  return {
    zone: '過熱',
    color: '#ef4444',
    summary: '市場處於高度亢奮區，短中期正乖離與交易熱度皆高；歷史上高溫區波動風險顯著累積，不代表明天就會下跌，但應嚴控槓桿與部位風險。'
  };
}
