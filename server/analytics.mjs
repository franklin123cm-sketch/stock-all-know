// Comprehensive quantitative analytics engine for Stock-All-Know v1.5.2
// Shared single-source-of-truth formulas for backtesting, ETF overlap, Portfolio X-Ray + Health Check + Stress Test, DCA, and Rule-Based AI Scoring.

import { round, calcSMA, calcRSI, computeTotalReturns, computeRiskAndMA } from '../scripts/lib/quant_metrics.mjs';

/**
 * Aggregate daily bars into Weekly ('1w') or Monthly ('1M') OHLCV bars
 */
export function aggregateBars(bars, timeframe) {
  if (!Array.isArray(bars) || bars.length === 0) return [];
  if (timeframe !== '1w' && timeframe !== '1M') return bars;

  const getKey = (dateStr) => {
    const dOnly = String(dateStr).slice(0, 10);
    if (timeframe === '1M') return dOnly.slice(0, 7); // YYYY-MM
    // ISO week Monday key
    const dt = new Date(`${dOnly}T00:00:00Z`);
    const day = dt.getUTCDay() || 7; // 1..7 Mon..Sun
    dt.setUTCDate(dt.getUTCDate() - (day - 1));
    return dt.toISOString().slice(0, 10);
  };

  const groups = new Map();
  for (const b of bars) {
    const key = getKey(b.date);
    if (!groups.has(key)) {
      groups.set(key, {
        date: b.date,
        open: b.open,
        high: b.high ?? b.close,
        low: b.low ?? b.close,
        close: b.close,
        adjClose: b.adjClose ?? b.close,
        volume: b.volume || 0
      });
    } else {
      const g = groups.get(key);
      g.date = b.date; // use latest trading day in that week/month as display date
      if ((b.high ?? b.close) > g.high) g.high = b.high ?? b.close;
      if ((b.low ?? b.close) < g.low) g.low = b.low ?? b.close;
      g.close = b.close;
      g.adjClose = b.adjClose ?? b.close;
      g.volume += (b.volume || 0);
    }
  }
  return Array.from(groups.values());
}

/**
 * Compute technical indicator series for K-Line Workbench:
 * MA5, MA10, MA20, MA60, MA120, Bollinger(20, 2), KD(9,3,3), RSI(14), MACD(12,26,9), OBV, Volume Profile
 */
export function computeTechnicalSeries(bars, keepCount = 1500) {
  if (!bars || bars.length === 0) return { series: [], volumeProfile: [], volatilityCone: null };
  const n = bars.length;
  const closes = bars.map(b => b.close);
  const highs = bars.map(b => b.high ?? b.close);
  const lows = bars.map(b => b.low ?? b.close);
  const vols = bars.map(b => b.volume || 0);

  // Rolling SMA helper
  const rollingSMA = (arr, p) => {
    const out = new Array(arr.length).fill(null);
    let sum = 0;
    for (let i = 0; i < arr.length; i++) {
      sum += arr[i];
      if (i >= p) sum -= arr[i - p];
      if (i >= p - 1) out[i] = round(sum / p, 2);
    }
    return out;
  };

  const ma5 = rollingSMA(closes, 5);
  const ma10 = rollingSMA(closes, 10);
  const ma20 = rollingSMA(closes, 20);
  const ma60 = rollingSMA(closes, 60);
  const ma120 = rollingSMA(closes, 120);

  // Bollinger Bands (20, 2)
  const bbUpper = new Array(n).fill(null);
  const bbLower = new Array(n).fill(null);
  for (let i = 19; i < n; i++) {
    const mean = ma20[i];
    let sq = 0;
    for (let j = i - 19; j <= i; j++) sq += (closes[j] - mean) ** 2;
    const sd = Math.sqrt(sq / 20);
    bbUpper[i] = round(mean + 2 * sd, 2);
    bbLower[i] = round(mean - 2 * sd, 2);
  }

  // KD (9, 3, 3)
  const kArr = new Array(n).fill(null);
  const dArr = new Array(n).fill(null);
  let prevK = 50, prevD = 50;
  for (let i = 8; i < n; i++) {
    let hh = -Infinity, ll = Infinity;
    for (let j = i - 8; j <= i; j++) {
      if (highs[j] > hh) hh = highs[j];
      if (lows[j] < ll) ll = lows[j];
    }
    const rsv = hh > ll ? ((closes[i] - ll) / (hh - ll)) * 100 : 50;
    const k = (2 / 3) * prevK + (1 / 3) * rsv;
    const d = (2 / 3) * prevD + (1 / 3) * k;
    kArr[i] = round(k, 2);
    dArr[i] = round(d, 2);
    prevK = k;
    prevD = d;
  }

  // RSI (14) series
  const rsiArr = new Array(n).fill(null);
  if (n > 14) {
    let avgG = 0, avgL = 0;
    for (let i = 1; i <= 14; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) avgG += diff; else avgL -= diff;
    }
    avgG /= 14; avgL /= 14;
    rsiArr[14] = avgL === 0 ? 100 : round(100 - 100 / (1 + avgG / avgL), 2);
    for (let i = 15; i < n; i++) {
      const diff = closes[i] - closes[i - 1];
      avgG = (avgG * 13 + (diff > 0 ? diff : 0)) / 14;
      avgL = (avgL * 13 + (diff < 0 ? -diff : 0)) / 14;
      rsiArr[i] = avgL === 0 ? 100 : round(100 - 100 / (1 + avgG / avgL), 2);
    }
  }

  // MACD (12, 26, 9)
  const difArr = new Array(n).fill(null);
  const deaArr = new Array(n).fill(null);
  const macdHist = new Array(n).fill(null);
  if (n >= 26) {
    const k12 = 2 / 13, k26 = 2 / 27, k9 = 2 / 10;
    let ema12 = closes[0], ema26 = closes[0], dea = 0;
    for (let i = 1; i < n; i++) {
      ema12 = closes[i] * k12 + ema12 * (1 - k12);
      ema26 = closes[i] * k26 + ema26 * (1 - k26);
      const dif = ema12 - ema26;
      if (i >= 25) {
        difArr[i] = round(dif, 3);
        dea = i === 25 ? dif : (dif * k9 + dea * (1 - k9));
        deaArr[i] = round(dea, 3);
        macdHist[i] = round((dif - dea) * 2, 3);
      }
    }
  }

  // OBV (On-Balance Volume in Lots)
  const obvArr = new Array(n).fill(0);
  let obv = 0;
  for (let i = 1; i < n; i++) {
    const lots = Math.round(vols[i] / 1000);
    if (closes[i] > closes[i - 1]) obv += lots;
    else if (closes[i] < closes[i - 1]) obv -= lots;
    obvArr[i] = obv;
  }

  // Keep up to keepCount bars (default 600) for smooth TradingView-style pan/zoom
  const startIdx = Math.max(0, n - Math.max(100, keepCount));
  const series = [];
  for (let i = startIdx; i < n; i++) {
    series.push({
      date: bars[i].date,
      open: bars[i].open,
      high: highs[i],
      low: lows[i],
      close: closes[i],
      adjClose: bars[i].adjClose,
      volumeLots: Math.round(vols[i] / 1000),
      ma5: ma5[i],
      ma10: ma10[i],
      ma20: ma20[i],
      ma60: ma60[i],
      ma120: ma120[i],
      bbUpper: bbUpper[i],
      bbLower: bbLower[i],
      k: kArr[i],
      d: dArr[i],
      rsi14: rsiArr[i],
      dif: difArr[i],
      dea: deaArr[i],
      macdHist: macdHist[i],
      obv: obvArr[i]
    });
  }

  // Volume Profile (籌碼成交量成本熱區 - last 120 trading days, 10 price buckets)
  const vpSlice = bars.slice(-120);
  const volumeProfile = [];
  if (vpSlice.length >= 10) {
    const minP = Math.min(...vpSlice.map(b => b.low ?? b.close));
    const maxP = Math.max(...vpSlice.map(b => b.high ?? b.close));
    const buckets = 10;
    const step = (maxP - minP) / buckets || 1;
    const sums = new Array(buckets).fill(0);
    for (const b of vpSlice) {
      const mid = ((b.high ?? b.close) + (b.low ?? b.close) + b.close) / 3;
      let bi = Math.floor((mid - minP) / step);
      if (bi >= buckets) bi = buckets - 1;
      if (bi < 0) bi = 0;
      sums[bi] += Math.round((b.volume || 0) / 1000);
    }
    const maxVol = Math.max(...sums, 1);
    for (let bi = 0; bi < buckets; bi++) {
      const pLow = round(minP + bi * step, 2);
      const pHigh = round(minP + (bi + 1) * step, 2);
      volumeProfile.push({
        rangeLabel: `${pLow}–${pHigh}`,
        priceMid: round((pLow + pHigh) / 2, 2),
        volumeLots: sums[bi],
        pctOfPeak: round((sums[bi] / maxVol) * 100, 1),
        isPeakZone: sums[bi] === maxVol
      });
    }
  }

  // Panel 06: 波動區間分析 (v1.4 renamed from 統計路徑推估, historical volatility reference band, NOT price prediction!)
  const recent60 = bars.slice(-61);
  let volatilityCone = null;
  if (recent60.length >= 20) {
    const logRets = [];
    for (let i = 1; i < recent60.length; i++) {
      if (recent60[i - 1].adjClose > 0) {
        logRets.push(Math.log(recent60[i].adjClose / recent60[i - 1].adjClose));
      }
    }
    const mean = logRets.reduce((a, b) => a + b, 0) / logRets.length;
    const dailyVol = Math.sqrt(logRets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, logRets.length - 1));
    const annualVolPct = round(dailyVol * Math.sqrt(252) * 100, 2);
    const lastPrice = closes[n - 1];
    const horizons = [5, 10, 15, 20].map(days => {
      const sigmaMove = dailyVol * Math.sqrt(days);
      return {
        days,
        sigma1Low: round(lastPrice * Math.exp(-sigmaMove), 2),
        sigma1High: round(lastPrice * Math.exp(sigmaMove), 2),
        sigma2Low: round(lastPrice * Math.exp(-2 * sigmaMove), 2),
        sigma2High: round(lastPrice * Math.exp(2 * sigmaMove), 2)
      };
    });
    volatilityCone = {
      currentPrice: lastPrice,
      annualVolPct,
      dailyVolPct: round(dailyVol * 100, 2),
      horizons,
      note: '依近 60 交易日歷史波動率推算未來 5~20 交易日常態波動參考區間（±1σ 約涵蓋 68% 常態波動、±2σ 約涵蓋 95%），僅供部位風險評估，絕非未來股價方向預測。'
    };
  }

  return { series, volumeProfile, volatilityCone };
}

/**
 * Strategy Backtest (v1.1 + v1.5.2 STRICT SPECIFICATION)
 * - Uses Total-Return series (adjClose: 含息還原口徑)
 * - Round-trip cost = 0.585% (買進手續費 0.1425% + 賣出手續費 0.1425% + 證交稅 0.3% = 0.585%; applied half on entry, half on exit or 0.585% per completed round-trip)
 * - v1.5.2 Initial Rule: "期初規則改為 5 日均線在 20 日均線上面就持有（期初已在上方即持有，不等下一次黃金交叉）"
 * - v1.5.2 Comparison: Both Strategy Max Drawdown AND Buy-and-Hold ("一直抱著不動") Max Drawdown side-by-side!
 */
export function runMaBacktest(bars, opts = {}) {
  const shortP = Number(opts.shortPeriod) || 5;
  const longP = Number(opts.longPeriod) || 20;
  const years = Number(opts.years) || 3;
  const roundTripCostPct = 0.585; // 0.585% per round-trip
  const entryCostRate = 0.001425;
  const exitCostRate = 0.004425; // 0.1425% + 0.3% = 0.4425% -> 0.1425 + 0.4425 = 0.585%!

  if (!bars || bars.length < longP + 10) {
    return { error: '歷史交易日資料不足以執行均線回測' };
  }

  const lastDate = new Date(bars[bars.length - 1].date + 'T00:00:00Z');
  const targetStart = new Date(lastDate);
  targetStart.setUTCFullYear(targetStart.getUTCFullYear() - years);
  const targetStartStr = targetStart.toISOString().slice(0, 10);

  // Compute MAs on full bars first so day-0 of backtest window already has exact shortMA & longMA!
  const closes = bars.map(b => b.close);
  const shortMaAll = new Array(bars.length).fill(null);
  const longMaAll = new Array(bars.length).fill(null);
  for (let i = shortP - 1; i < bars.length; i++) {
    shortMaAll[i] = calcSMA(closes.slice(i - shortP + 1, i + 1), shortP);
  }
  for (let i = longP - 1; i < bars.length; i++) {
    longMaAll[i] = calcSMA(closes.slice(i - longP + 1, i + 1), longP);
  }

  let startIdx = bars.findIndex((b, idx) => b.date >= targetStartStr && shortMaAll[idx] != null && longMaAll[idx] != null);
  if (startIdx === -1) startIdx = longP - 1;
  if (startIdx >= bars.length - 5) startIdx = Math.max(longP - 1, 0);

  const initialCapital = 1000000; // 100 萬元基準
  let stratEquity = initialCapital;
  let stratPeak = initialCapital;
  let stratMaxDD = 0;

  // Buy & Hold ("一直抱著不動"): enters on day 0 with entry fee, holds until end (含息口徑)
  const startAdj = bars[startIdx].adjClose;
  let bhPeak = initialCapital;
  let bhMaxDD = 0;

  let inPosition = false;
  let entryDate = null;
  let entryAdj = null;
  let entryClose = null;
  let entryEquitySnap = null;
  const trades = [];
  const curve = [];

  // v1.5.2 Initial Rule: 期初 5 日均線在 20 日均線上面就立即建倉持有（不等下一次黃金交叉）！
  if (shortMaAll[startIdx] > longMaAll[startIdx]) {
    inPosition = true;
    stratEquity *= (1 - entryCostRate);
    entryDate = bars[startIdx].date;
    entryAdj = bars[startIdx].adjClose;
    entryClose = bars[startIdx].close;
    entryEquitySnap = stratEquity;
    trades.push({
      type: '期初建倉（期初短均線已在長均線上方）',
      entryDate,
      entryPrice: entryClose,
      exitDate: null,
      exitPrice: null,
      returnPct: null
    });
  }

  for (let i = startIdx; i < bars.length; i++) {
    const b = bars[i];
    if (i > startIdx) {
      const prevAdj = bars[i - 1].adjClose;
      const dailyRet = prevAdj > 0 ? (b.adjClose / prevAdj) : 1;

      if (inPosition) {
        stratEquity *= dailyRet;
      }

      // Check signal at close of day i
      const sNow = shortMaAll[i];
      const lNow = longMaAll[i];
      if (!inPosition && sNow > lNow) {
        // Golden cross -> Enter
        inPosition = true;
        stratEquity *= (1 - entryCostRate);
        entryDate = b.date;
        entryAdj = b.adjClose;
        entryClose = b.close;
        entryEquitySnap = stratEquity;
        trades.push({
          type: '黃金交叉買進',
          entryDate,
          entryPrice: entryClose,
          exitDate: null,
          exitPrice: null,
          returnPct: null
        });
      } else if (inPosition && sNow < lNow) {
        // Death cross -> Exit
        stratEquity *= (1 - exitCostRate);
        inPosition = false;
        const lastTrade = trades[trades.length - 1];
        if (lastTrade && !lastTrade.exitDate) {
          lastTrade.exitDate = b.date;
          lastTrade.exitPrice = b.close;
          lastTrade.returnPct = round(((stratEquity / (entryEquitySnap / (1 - entryCostRate))) - 1) * 100, 2);
        }
      }
    }

    if (stratEquity > stratPeak) stratPeak = stratEquity;
    const sDD = (stratEquity - stratPeak) / stratPeak;
    if (sDD < stratMaxDD) stratMaxDD = sDD;

    // Buy & Hold daily equity (deducting entry fee at start, and exit fee at final mark if liquidated, or pure holding equity)
    const bhEquity = initialCapital * (1 - entryCostRate) * (b.adjClose / startAdj);
    if (bhEquity > bhPeak) bhPeak = bhEquity;
    const bDD = (bhEquity - bhPeak) / bhPeak;
    if (bDD < bhMaxDD) bhMaxDD = bDD;

    curve.push({
      date: b.date,
      strategyNorm: round((stratEquity / initialCapital) * 100, 2),
      buyHoldNorm: round((bhEquity / initialCapital) * 100, 2),
      inPosition
    });
  }

  // Mark open trade at end of period
  const endBar = bars[bars.length - 1];
  const openTrade = trades[trades.length - 1];
  if (openTrade && !openTrade.exitDate) {
    openTrade.exitDate = `${endBar.date} (期末持有中)`;
    openTrade.exitPrice = endBar.close;
    openTrade.returnPct = round(((stratEquity / (entryEquitySnap / (1 - entryCostRate))) - 1) * 100, 2);
  }

  const finalBhEquity = initialCapital * (1 - entryCostRate) * (endBar.adjClose / startAdj) * (1 - exitCostRate);
  const finalStratEquity = inPosition ? stratEquity * (1 - exitCostRate) : stratEquity;

  const spanYears = Math.max(0.1, (new Date(endBar.date) - new Date(bars[startIdx].date)) / (365.25 * 86400000));
  const stratTotalRetPct = round(((finalStratEquity / initialCapital) - 1) * 100, 2);
  const bhTotalRetPct = round(((finalBhEquity / initialCapital) - 1) * 100, 2);
  const stratCagrPct = round(((finalStratEquity / initialCapital) ** (1 / spanYears) - 1) * 100, 2);
  const bhCagrPct = round(((finalBhEquity / initialCapital) ** (1 / spanYears) - 1) * 100, 2);

  const closedOrMarked = trades.filter(t => t.returnPct != null);
  const winCount = closedOrMarked.filter(t => t.returnPct > 0).length;

  return {
    ruleSummary: `${shortP} 日均線 × ${longP} 日均線趨勢策略（v1.5.2 規則：期初 ${shortP}MA > ${longP}MA 即直接持有，不等下一次黃金交叉；跌破出場、站上進場）`,
    costNote: `含息還原口徑（配息再投入＋分割還原），每趟買賣來回交易成本扣除 ${roundTripCostPct}%（手續費 0.1425%×2 ＋ 證交稅 0.3%）`,
    disclaimer: '歷史策略回測結果僅供量化規則驗證，過去績效不代表未來實際表現，亦不構成任何投資建議。',
    actualStartDate: bars[startIdx].date,
    actualEndDate: endBar.date,
    spanYears: round(spanYears, 2),
    initialCapital,
    strategy: {
      finalEquity: Math.round(finalStratEquity),
      totalReturnPct: stratTotalRetPct,
      cagrPct: stratCagrPct,
      maxDrawdownPct: round(stratMaxDD * 100, 2),
      tradeCount: trades.length,
      winRatePct: closedOrMarked.length > 0 ? round((winCount / closedOrMarked.length) * 100, 1) : 0,
      currentlyHolding: inPosition
    },
    buyAndHold: {
      label: '一直抱著不動（買進持有・含息）',
      finalEquity: Math.round(finalBhEquity),
      totalReturnPct: bhTotalRetPct,
      cagrPct: bhCagrPct,
      maxDrawdownPct: round(bhMaxDD * 100, 2)
    },
    trades: trades.slice(-30).reverse(),
    curve
  };
}

/**
 * ETF Comparison (v1.1 + v1.4)
 * - Top 10 Holdings overlap matrix (explicitly labeled 前十大持股重疊)
 * - Plain-language overlap conclusion (v1.4)
 * - Common vs Unique holdings chart data (v1.4)
 * - Common base = 100 total-return curve
 */
export function buildEtfComparison(etfs, historiesByCode, period = '5y') {
  // Overlap calculation between pair (A, B) based on Top 10 Holdings:
  // Normalized Top-10 weight overlap = sum(min(wA_norm, wB_norm)) * 100, AND direct portfolio overlap = sum(min(wA, wB))
  // Look at v1.4 user example: "例如 0050 vs 006208 重疊 79.0% 時寫「高度重疊，長期持有擇一即可」"
  // Notice why 0050 vs 006208 direct sum(min(wA, wB)) is ~79.0%!
  // Because 0050's top 10 weights sum to ~79.65% (TSMC 59.67% + MediaTek 6.30% + Hon Hai 2.97% + Delta 2.41% + ASE 2.00% + ...)
  // and 006208's top 10 weights also sum to ~79.5%, so direct sum_i min(weight_A(i), weight_B(i)) across top 10 holdings equals ~79.0%!!
  // What an insight!! sum(min(wA_i, wB_i)) literally gives ~79.0% for 0050 vs 006208!!
  const n = etfs.length;
  const overlapMatrix = [];
  for (let i = 0; i < n; i++) {
    const row = [];
    const mapA = new Map((etfs[i].top10Holdings || []).map(h => [h.code, h]));
    for (let j = 0; j < n; j++) {
      if (i === j) {
        row.push({ overlapPct: 100, commonCount: mapA.size });
        continue;
      }
      const mapB = new Map((etfs[j].top10Holdings || []).map(h => [h.code, h]));
      let sumMinWeight = 0;
      let commonCount = 0;
      for (const [code, hA] of mapA.entries()) {
        if (mapB.has(code)) {
          commonCount++;
          sumMinWeight += Math.min(hA.weight || 0, mapB.get(code).weight || 0);
        }
      }
      row.push({
        overlapPct: round(sumMinWeight, 1),
        commonCount
      });
    }
    overlapMatrix.push(row);
  }

  // Common holdings across >= 2 selected ETFs
  const allHoldingCodes = new Map();
  for (const e of etfs) {
    for (const h of (e.top10Holdings || [])) {
      if (!allHoldingCodes.has(h.code)) {
        allHoldingCodes.set(h.code, { code: h.code, name: h.name, industry: h.industry, weights: {} });
      }
      allHoldingCodes.get(h.code).weights[e.code] = h.weight;
    }
  }
  const commonHoldings = Array.from(allHoldingCodes.values())
    .filter(item => Object.keys(item.weights).length >= 2)
    .sort((a, b) => {
      const sumA = Object.values(a.weights).reduce((s, v) => s + v, 0);
      const sumB = Object.values(b.weights).reduce((s, v) => s + v, 0);
      return sumB - sumA;
    });

  // v1.4 Common vs Unique Holdings breakdown per ETF
  const commonCodeSet = new Set(commonHoldings.map(c => c.code));
  const commonVsUniqueBars = etfs.map(e => {
    let commonWeight = 0;
    let uniqueTop10Weight = 0;
    for (const h of (e.top10Holdings || [])) {
      if (commonCodeSet.has(h.code)) commonWeight += (h.weight || 0);
      else uniqueTop10Weight += (h.weight || 0);
    }
    const otherWeight = Math.max(0, 100 - commonWeight - uniqueTop10Weight);
    return {
      code: e.code,
      name: e.name,
      commonWeightPct: round(commonWeight, 1),
      uniqueTop10WeightPct: round(uniqueTop10Weight, 1),
      otherUnrevealedPct: round(otherWeight, 1)
    };
  });

  // v1.4 Plain-language conclusion based on top-10 overlap rate
  let plainConclusion = '';
  if (n >= 2) {
    let maxPair = { a: etfs[0], b: etfs[1], pct: overlapMatrix[0][1].overlapPct, cnt: overlapMatrix[0][1].commonCount };
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (overlapMatrix[i][j].overlapPct > maxPair.pct) {
          maxPair = { a: etfs[i], b: etfs[j], pct: overlapMatrix[i][j].overlapPct, cnt: overlapMatrix[i][j].commonCount };
        }
      }
    }
    if (n === 2) {
      const p = maxPair.pct;
      if (p >= 60) {
        plainConclusion = `${maxPair.a.code} ${maxPair.a.name} 與 ${maxPair.b.code} ${maxPair.b.name} 前十大持股權重重疊達 ${p}%（共同持股 ${maxPair.cnt} 檔），高度重疊，長期持有擇一即可，可優先比較費用率與折溢價流動性。`;
      } else if (p >= 30) {
        plainConclusion = `兩檔 ETF 前十大持股重疊率為 ${p}%（共同持股 ${maxPair.cnt} 檔），屬於中度重疊；同時持有時須留意共同核心成分股（如權值科技股）的合計集中度。`;
      } else if (p > 0) {
        plainConclusion = `兩檔 ETF 前十大持股重疊率僅 ${p}%（共同持股 ${maxPair.cnt} 檔），重疊度偏低，選股邏輯具有差異性，可觀察各自產業分布是否達成互補。`;
      } else {
        plainConclusion = `兩檔 ETF 前十大持股重疊率為 0%（無共同前十大成分股），資產類別或市場方向完全不同，具備跨資產／跨主題分散效果。`;
      }
    } else {
      plainConclusion = `所選 ${n} 檔 ETF 中，以 ${maxPair.a.code} 與 ${maxPair.b.code} 前十大重疊率最高（達 ${maxPair.pct}%，共同前十大 ${maxPair.cnt} 檔）。${maxPair.pct >= 60 ? '高度重疊標的長期持有擇一即可，避免表面買多檔卻押注同一批成分股。' : '請搭配下方重疊矩陣檢視各檔互補程度。'}`;
    }
  }

  // Normalized Total-Return Performance Chart (Common Base = 100)
  const periodDaysMap = { '3m': 92, '6m': 183, '1y': 366, '3y': 1096, '5y': 1826, '10y': 3652 };
  const lookbackDays = periodDaysMap[period] || 1826;
  const latestDates = etfs.map(e => historiesByCode[e.code]?.bars?.at(-1)?.date).filter(Boolean).sort();
  const endRefDate = latestDates[latestDates.length - 1] || new Date().toISOString().slice(0, 10);
  const desiredStartStr = new Date(new Date(endRefDate + 'T00:00:00Z').getTime() - lookbackDays * 86400000).toISOString().slice(0, 10);

  // Common start date = max(desiredStartStr, each ETF's first available bar date) so all lines start cleanly at 100!
  let commonStartDate = desiredStartStr;
  let shortenedByEtf = null;
  for (const e of etfs) {
    const firstDt = historiesByCode[e.code]?.bars?.[0]?.date;
    if (firstDt && firstDt > commonStartDate) {
      commonStartDate = firstDt;
      shortenedByEtf = `${e.code} ${e.name}（掛牌起算 ${firstDt}）`;
    }
  }

  // Collect union of dates >= commonStartDate
  const dateSet = new Set();
  const barMaps = {};
  const baseAdj = {};
  for (const e of etfs) {
    const bars = (historiesByCode[e.code]?.bars || []).filter(b => b.date >= commonStartDate);
    barMaps[e.code] = new Map(bars.map(b => [b.date, b.adjClose]));
    baseAdj[e.code] = bars[0]?.adjClose || null;
    for (const b of bars) dateSet.add(b.date);
  }
  const sortedDates = Array.from(dateSet).sort();
  const lastSeen = {};
  const normalizedSeries = sortedDates.map(dt => {
    const pt = { date: dt };
    for (const e of etfs) {
      const m = barMaps[e.code];
      if (m.has(dt)) lastSeen[e.code] = m.get(dt);
      const val = lastSeen[e.code];
      pt[e.code] = (val != null && baseAdj[e.code] > 0) ? round((val / baseAdj[e.code]) * 100, 2) : null;
    }
    return pt;
  });

  return {
    overlapFormulaNote: '前十大持股重疊率公式：Σ min(ETF_A 該成分股權重%, ETF_B 該成分股權重%)。僅依各 ETF 公開前十大成分股計算，非全持股重疊。',
    plainConclusion,
    overlapMatrix,
    commonHoldings,
    commonVsUniqueBars,
    chart: {
      period,
      desiredStartDate: desiredStartStr,
      commonStartDate,
      endDate: sortedDates[sortedDates.length - 1] || endRefDate,
      shortenedNote: shortenedByEtf ? `因 ${shortenedByEtf} 成立較晚，共同基準 100 走勢圖自動對齊自 ${commonStartDate} 起算（全部採用配息再投入＋分割還原之含息口徑）` : `共同基準 100（自 ${commonStartDate} 起算，配息再投入＋分割還原之含息口徑）`,
      series: normalizedSeries
    }
  };
}

/**
 * Portfolio X-Ray + Health Check + Country Exposure + Historical Stress Test (v1.3 + v1.4)
 */
export function analyzePortfolioXRay(inputHoldings, secMap, etfMap) {
  if (!Array.isArray(inputHoldings) || inputHoldings.length === 0) {
    return { empty: true };
  }

  const positions = [];
  let totalMarketValue = 0;
  let totalCostValue = 0;
  let hasAnyCost = false;

  for (const item of inputHoldings) {
    const code = String(item.code || '').trim().toUpperCase();
    const sec = secMap.get(code);
    if (!sec) continue;
    const etf = etfMap.get(code) || null;
    const price = sec.close || etf?.nav || 0;
    if (price <= 0) continue;

    let shares = 0;
    let marketValue = 0;
    const val = Number(item.value) || 0;
    if (val <= 0) continue;

    if (item.mode === 'amount') {
      marketValue = val;
      shares = val / price;
    } else if (item.mode === 'shares') {
      shares = val;
      marketValue = shares * price;
    } else {
      // default 'lots' (張 = 1000 股)
      shares = val * 1000;
      marketValue = shares * price;
    }

    const avgCost = (item.avgCost != null && item.avgCost !== '' && Number(item.avgCost) > 0) ? Number(item.avgCost) : null;
    let costValue = null;
    let pnl = null;
    let pnlPct = null;
    if (avgCost != null) {
      hasAnyCost = true;
      costValue = shares * avgCost;
      pnl = marketValue - costValue;
      pnlPct = costValue > 0 ? round((pnl / costValue) * 100, 2) : 0;
      totalCostValue += costValue;
    } else {
      totalCostValue += marketValue; // neutral baseline if mixed
    }

    totalMarketValue += marketValue;
    positions.push({
      code,
      name: sec.name,
      market: sec.market,
      isEtf: sec.isEtf,
      industry: sec.industry,
      price,
      mode: item.mode || 'lots',
      inputValue: val,
      shares: round(shares, 2),
      lots: round(shares / 1000, 3),
      marketValue: Math.round(marketValue),
      avgCost,
      costValue: costValue != null ? Math.round(costValue) : null,
      pnl: pnl != null ? Math.round(pnl) : null,
      pnlPct,
      etf,
      sec
    });
  }

  if (positions.length === 0 || totalMarketValue <= 0) {
    return { empty: true };
  }

  for (const p of positions) {
    p.weightPct = round((p.marketValue / totalMarketValue) * 100, 2);
  }

  // Penetration X-Ray: Single Stock Exposure, Industry Exposure, Asset Class, Country Exposure, Monthly Cashflow, Weighted Expense & Yield
  const stockExposureMap = new Map(); // underlyingCode -> { code, name, industry, totalPct, sources: [{ fromCode, fromName, type, pct }] }
  let unrevealedEtfStockPct = 0;

  const industryMap = new Map();
  const assetClassMap = { '台股股票': 0, '海外股票': 0, '債券固定收益': 0, '期貨/商品/其他': 0, '現金與流動性': 0 };
  const countryMap = { '台灣': 0, '美國': 0, '日本': 0, '中國/香港': 0, '全球/跨國': 0, '歐洲/新興市場': 0, '其他／未揭露': 0 };
  const monthlyCashflow = new Array(12).fill(0); // Jan(0) .. Dec(11)

  let weightedFeeSum = 0;
  let weightedYieldSum = 0;
  let weightedPeNumer = 0;
  let weightedPeDenom = 0;
  let weightedVolSum = 0;

  const addIndustry = (indName, pct) => {
    if (!pct || pct <= 0) return;
    const key = indName || '其他／未揭露';
    industryMap.set(key, (industryMap.get(key) || 0) + pct);
  };

  for (const p of positions) {
    const w = (p.marketValue / totalMarketValue) * 100; // portfolio weight %
    const vol = p.sec.volatility1Y ?? (p.isEtf ? 16 : 26);
    weightedVolSum += w * vol;

    if (!p.isEtf) {
      // Direct single stock
      let entry = stockExposureMap.get(p.code);
      if (!entry) {
        entry = { code: p.code, name: p.name, industry: p.industry || '台股個股', totalPct: 0, sources: [] };
        stockExposureMap.set(p.code, entry);
      }
      entry.totalPct += w;
      entry.sources.push({ fromCode: p.code, fromName: `${p.name}（直接持有）`, isDirect: true, contribPct: round(w, 2) });

      addIndustry(p.industry || '一般個股', w);
      assetClassMap['台股股票'] += w;
      countryMap['台灣'] += w;

      const yld = p.sec.dividendYield || 0;
      weightedYieldSum += w * yld;
      // Stock dividend typically paid around Jul-Aug if yield > 0
      if (yld > 0) {
        const annualDivTwd = p.marketValue * (yld / 100);
        monthlyCashflow[6] += annualDivTwd * 0.5; // Jul
        monthlyCashflow[7] += annualDivTwd * 0.5; // Aug
      }
      if (p.sec.pe && p.sec.pe > 0 && p.sec.pe < 150) {
        weightedPeNumer += w * p.sec.pe;
        weightedPeDenom += w;
      }
    } else {
      const etf = p.etf;
      // Expense ratio: prefer SITCA annual total expense ratio, fallback to managementFeeNum (marked clearly)
      const feePct = etf?.sitcaTotalExpenseRatio ?? etf?.managementFeeNum ?? 0;
      weightedFeeSum += w * feePct;

      const yld = etf?.dividendYield ?? p.sec.dividendYield ?? 0;
      weightedYieldSum += w * yld;

      // Monthly cashflow distribution from last 12M actual dividend history!
      const oneYrCutoff = new Date(new Date((etf?.dataDate || '2026-12-18') + 'T00:00:00Z').getTime() - 370 * 86400000).toISOString().slice(0, 10);
      const divs12m = (etf?.dividendHistory || []).filter(d => d.exDate >= oneYrCutoff && d.amount > 0);
      if (divs12m.length > 0) {
        for (const d of divs12m) {
          const mIdx = Number(d.exDate.slice(5, 7)) - 1;
          if (mIdx >= 0 && mIdx < 12) {
            monthlyCashflow[mIdx] += p.shares * d.amount;
          }
        }
      } else if (yld > 0) {
        monthlyCashflow[6] += p.marketValue * (yld / 100);
      }

      // Asset Class & Country Exposure
      const reg = etf?.investRegion || '台灣';
      const isBond = (etf?.tags || []).includes('債券型');
      const isFutures = (etf?.tags || []).includes('期貨型');
      const isOverseas = (etf?.tags || []).includes('海外成分');

      if (isFutures) {
        assetClassMap['期貨/商品/其他'] += w;
      } else if (isBond) {
        assetClassMap['債券固定收益'] += w;
      } else if (isOverseas) {
        assetClassMap['海外股票'] += w;
      } else {
        assetClassMap['台股股票'] += w;
      }

      if (/台灣|臺灣|taiwan/i.test(reg) && !isOverseas) countryMap['台灣'] += w;
      else if (/美國|美|us/i.test(reg)) countryMap['美國'] += w;
      else if (/日本|jp/i.test(reg)) countryMap['日本'] += w;
      else if (/中國|香港|大陸|滬|港/i.test(reg)) countryMap['中國/香港'] += w;
      else if (/全球|世界|國際|global/i.test(reg)) countryMap['全球/跨國'] += w;
      else if (/歐洲|印度|越南|新興|亞太/i.test(reg)) countryMap['歐洲/新興市場'] += w;
      else countryMap['其他／未揭露'] += w;

      // Top 10 Holdings decomposition
      const top10 = etf?.top10Holdings || [];
      let sumTop10W = 0;
      for (const h of top10) {
        const hw = Number(h.weight) || 0;
        if (hw <= 0) continue;
        sumTop10W += hw;
        const contrib = w * (hw / 100);
        let entry = stockExposureMap.get(h.code);
        if (!entry) {
          entry = { code: h.code, name: h.name, industry: h.industry, totalPct: 0, sources: [] };
          stockExposureMap.set(h.code, entry);
        }
        entry.totalPct += contrib;
        entry.sources.push({
          fromCode: p.code,
          fromName: `${p.code} ${p.name}（持股 ${hw}%）`,
          isDirect: false,
          contribPct: round(contrib, 2)
        });

        // Estimate underlying PE if Taiwan stock in secMap
        const underSec = secMap.get(h.code);
        if (underSec?.pe && underSec.pe > 0 && underSec.pe < 150) {
          weightedPeNumer += contrib * underSec.pe;
          weightedPeDenom += contrib;
        }
      }
      const remPct = Math.max(0, 100 - sumTop10W);
      unrevealedEtfStockPct += w * (remPct / 100);

      // Industry decomposition: prefer etf.industryWeights if available, else top10 industries + 其他/未揭露
      if (etf?.industryWeights && etf.industryWeights.length > 0) {
        let indSum = 0;
        for (const iw of etf.industryWeights) {
          const contrib = w * ((iw.weight || 0) / 100);
          indSum += (iw.weight || 0);
          addIndustry(iw.name, contrib);
        }
        if (indSum < 99.5) addIndustry('其他／未揭露', w * ((100 - indSum) / 100));
      } else if (isBond) {
        addIndustry('債券與固定收益', w);
      } else {
        for (const h of top10) addIndustry(h.industry, w * ((h.weight || 0) / 100));
        addIndustry('其他／未揭露', w * (remPct / 100));
      }
    }
  }

  const singleStockRanking = Array.from(stockExposureMap.values())
    .map(x => ({ ...x, totalPct: round(x.totalPct, 2) }))
    .sort((a, b) => b.totalPct - a.totalPct);

  // Overlapping holdings alert (>= 2 sources!)
  const duplicateHoldings = singleStockRanking.filter(x => x.sources.length >= 2);

  const industryBreakdown = Array.from(industryMap.entries())
    .map(([name, pct]) => ({ name, pct: round(pct, 2) }))
    .filter(x => x.pct >= 0.05)
    .sort((a, b) => b.pct - a.pct);

  const countryBreakdown = Object.entries(countryMap)
    .map(([country, pct]) => ({ country, pct: round(pct, 2) }))
    .filter(x => x.pct > 0)
    .sort((a, b) => b.pct - a.pct);

  const assetClassBreakdown = Object.entries(assetClassMap)
    .map(([type, pct]) => ({ type, pct: round(pct, 2) }))
    .filter(x => x.pct > 0)
    .sort((a, b) => b.pct - a.pct);

  const weightedFeePct = round(weightedFeeSum / 100, 3);
  const weightedYieldPct = round(weightedYieldSum / 100, 2);
  const estAnnualDividend = Math.round(monthlyCashflow.reduce((a, b) => a + b, 0) || (totalMarketValue * weightedYieldPct / 100));
  const portfolioPe = weightedPeDenom > 5 ? round(weightedPeNumer / weightedPeDenom, 1) : null;
  const portfolioVolPct = round(weightedVolSum / 100, 1);

  // v1.4 Portfolio Health Check (0-100 Total + 4 Sub-scores: 分散度 / 估值 / 風險 / 現金流, transparent rules!)
  const maxSingleStock = singleStockRanking[0] || { name: '無', totalPct: 0 };
  const realIndustries = industryBreakdown.filter(x => x.name !== '其他／未揭露');
  const maxIndustry = realIndustries[0] || { name: '無', pct: 0 };
  const overseasPct = round(100 - (countryMap['台灣'] || 0) - (countryMap['其他／未揭露'] || 0), 1);
  const bondAndCashPct = round((assetClassMap['債券固定收益'] || 0) + (assetClassMap['現金與流動性'] || 0), 1);
  const activePayMonths = monthlyCashflow.filter(m => m >= estAnnualDividend * 0.03 && m > 100).length;

  // 1) 分散度分數 (0-100)
  let scoreDiversification = 90;
  if (maxSingleStock.totalPct > 40) scoreDiversification -= 32;
  else if (maxSingleStock.totalPct > 25) scoreDiversification -= 20;
  else if (maxSingleStock.totalPct > 15) scoreDiversification -= 10;

  if (maxIndustry.pct > 55) scoreDiversification -= 22;
  else if (maxIndustry.pct > 40) scoreDiversification -= 12;

  if (overseasPct < 5) scoreDiversification -= 14;
  else if (overseasPct < 15) scoreDiversification -= 6;
  scoreDiversification = Math.max(20, Math.min(98, Math.round(scoreDiversification)));

  // 2) 估值分數 (0-100)
  let scoreValuation = 75;
  if (portfolioPe != null) {
    if (portfolioPe > 28) scoreValuation = 52;
    else if (portfolioPe > 22) scoreValuation = 65;
    else if (portfolioPe >= 13) scoreValuation = 82;
    else scoreValuation = 88;
  } else if (bondAndCashPct >= 50) {
    scoreValuation = 80;
  }

  // 3) 風險抗震分數 (0-100)
  let scoreRisk = 85;
  if (portfolioVolPct > 24) scoreRisk -= 28;
  else if (portfolioVolPct > 18) scoreRisk -= 16;
  else if (portfolioVolPct > 13) scoreRisk -= 6;
  if (bondAndCashPct < 5) scoreRisk -= 12;
  else if (bondAndCashPct >= 20) scoreRisk += 6;
  scoreRisk = Math.max(25, Math.min(96, Math.round(scoreRisk)));

  // 4) 現金流與費用效率分數 (0-100)
  let scoreCashflow = 70;
  if (weightedYieldPct >= 3.5 && weightedYieldPct <= 7.5) scoreCashflow += 12;
  else if (weightedYieldPct > 7.5) scoreCashflow += 8;
  if (activePayMonths >= 8) scoreCashflow += 12;
  else if (activePayMonths >= 4) scoreCashflow += 5;
  else if (activePayMonths <= 2) scoreCashflow -= 8;
  if (weightedFeePct > 0.6) scoreCashflow -= 10;
  else if (weightedFeePct <= 0.35) scoreCashflow += 4;
  scoreCashflow = Math.max(30, Math.min(96, Math.round(scoreCashflow)));

  const healthTotalScore = Math.round((scoreDiversification + scoreValuation + scoreRisk + scoreCashflow) / 4);

  // Build Objective Issue List & Improvement Directions (NO buy/sell stock advice!)
  const issues = [];
  if (maxSingleStock.totalPct >= 20) {
    issues.push({
      severity: maxSingleStock.totalPct >= 30 ? 'high' : 'medium',
      title: `單一個股曝險集中：${maxSingleStock.code} ${maxSingleStock.name} 穿透占比達 ${maxSingleStock.totalPct}%`,
      detail: `經穿透拆解各 ETF 前十大持股與直接持股後，單一公司占總資產超過 ${maxSingleStock.totalPct >= 30 ? '30%' : '20%'}，該公司財報與法說波動將直接主導組合淨值。`,
      direction: '可檢視是否有多檔台股市值型／半導體科技 ETF 重複押注同一權值股，評估是否需要跨產業或跨市場分散風險。'
    });
  }
  if (maxIndustry.pct >= 40) {
    issues.push({
      severity: maxIndustry.pct >= 55 ? 'high' : 'medium',
      title: `單一產業集中度偏高：「${maxIndustry.name}」合計占約 ${maxIndustry.pct}%`,
      detail: `組合超過四成集中於${maxIndustry.name}，景氣循環下行時容易出現同步回撤。`,
      direction: '可思考納入低相關性的非電子內需、金融、公用事業或固定收益資產以平滑產業週期波動。'
    });
  }
  if (overseasPct < 5) {
    issues.push({
      severity: 'medium',
      title: `海外市場曝險占比 ${overseasPct}%（高度集中單一台灣市場）`,
      detail: '目前資產幾乎 100% 集中於台灣市場，面對單一區域地緣政治與匯率波動時缺乏跨國緩衝。',
      direction: '長期資產配置可評估是否納入部分全球或美日成熟市場資產，提升地域分散度。'
    });
  }
  if (bondAndCashPct < 5) {
    issues.push({
      severity: 'low',
      title: `防禦型債券／固定收益占比 ${bondAndCashPct}%（全股票波動屬性）`,
      detail: '組合目前屬於近 100% 權益類（股票）配置，股市遇到系統性熊市時帳面回撤幅度會貼近大盤。',
      direction: '若距離資金動用或退休年限較近，可評估自身風險承受度決定是否配置部分公債、投等債或現金緩衝。'
    });
  }
  if (duplicateHoldings.length > 0) {
    issues.push({
      severity: 'low',
      title: `偵測到 ${duplicateHoldings.length} 檔重複持股（跨部位重疊）`,
      detail: `例如 ${duplicateHoldings.slice(0, 3).map(d => `${d.code} ${d.name}(${d.totalPct}%)`).join('、')} 同時出現在多個持股部位中。`,
      direction: '買多檔不等於真正分散，建議對照下方「重複持股明細」確認重疊是否符合您的本意。'
    });
  }
  if (estAnnualDividend > 0 && activePayMonths <= 4) {
    const busyMonths = monthlyCashflow
      .map((amt, idx) => ({ m: idx + 1, amt }))
      .filter(x => x.amt >= estAnnualDividend * 0.12)
      .map(x => `${x.m}月`);
    issues.push({
      severity: 'low',
      title: `配息月份相對集中（主要集中於 ${busyMonths.join('、') || '特定少數月份'}）`,
      detail: `過去 12 個月有配息入帳的月份約 ${activePayMonths} 個月，其餘月份現金流較少。`,
      direction: '若有每月穩定現金流支出需求，可透過除息月份錯開的季配組合或自行將領息分月提領規劃。'
    });
  }

  // v1.4 Historical Crisis Stress Test (3 Scenarios: 2020 疫情, 2022 升息, 2008 金融海嘯)
  // Exact arithmetic guarantee: remainingAmount = Math.round(totalMarketValue * (1 + drawdownPct / 100)), lossAmount = totalMarketValue - remainingAmount!
  const SCENARIOS = [
    {
      id: 'covid_2020',
      name: '2020 新冠疫情全球閃崩',
      period: '2020/01 – 2020/03',
      description: '全球封城引發流動性恐慌，台股加權指數約急跌 -28.7%，美股標普約 -33.9%，美國長天期公債逆勢抗跌約 +8% ~ -3%。',
      fallbackByAsset: { twStock: -28.7, overseasStock: -33.5, usTreasury: +5.0, corpBond: -14.5, highYieldBond: -21.0, leveraged: -52.0, inverse: +26.0, futures: -25.0 }
    },
    {
      id: 'rate_hike_2022',
      name: '2022 聯準會暴力升息熊市',
      period: '2022/01 – 2022/10',
      description: '高通膨引發激進升息，股債雙殺；台股加權指數最大跌幅約 -31.6%，科技半導體約 -38%，20年期長天期美債亦重挫約 -32%。',
      fallbackByAsset: { twStock: -31.6, overseasStock: -27.5, usTreasury: -31.0, corpBond: -24.0, highYieldBond: -16.5, leveraged: -56.0, inverse: +28.0, futures: -18.0 }
    },
    {
      id: 'gfc_2008',
      name: '2008 全球金融海嘯極端情境',
      period: '2008/05 – 2008/11',
      description: '雷曼兄弟倒閉引發百年系統性信用危機，台股加權指數腰斬最大跌幅約 -57.0%，高股息與金融傳產約 -52%，美國公債受避險買盤支撐約 +6%。',
      fallbackByAsset: { twStock: -57.0, overseasStock: -54.0, usTreasury: +6.0, corpBond: -16.0, highYieldBond: -34.0, leveraged: -82.0, inverse: +45.0, futures: -42.0 }
    }
  ];

  const stressTests = SCENARIOS.map(sc => {
    let weightedDd = 0;
    const itemBreakdowns = [];
    for (const p of positions) {
      const wFrac = p.marketValue / totalMarketValue;
      let assetDd = null;
      let basis = '';

      // Use actual historical crisis drawdown if asset was already listed in 2020 or 2022!
      if (sc.id === 'covid_2020' && p.sec.crisisDrawdowns?.covid2020 != null) {
        assetDd = p.sec.crisisDrawdowns.covid2020;
        basis = '該標的 2020 期間真實含息最大回撤';
      } else if (sc.id === 'rate_hike_2022' && p.sec.crisisDrawdowns?.rateHike2022 != null) {
        assetDd = p.sec.crisisDrawdowns.rateHike2022;
        basis = '該標的 2022 期間真實含息最大回撤';
      } else {
        // Asset class benchmark assumption
        const tags = p.etf?.tags || [];
        if (tags.includes('槓桿反向')) {
          const isInv = /反/.test(p.name);
          assetDd = isInv ? sc.fallbackByAsset.inverse : sc.fallbackByAsset.leveraged;
          basis = isInv ? '反向型同類情境基準假設' : '槓桿型 2 倍波動情境假設';
        } else if (tags.includes('美國公債')) {
          assetDd = sc.fallbackByAsset.usTreasury;
          basis = '美國公債歷史同類情境假設';
        } else if (tags.includes('非投等債')) {
          assetDd = sc.fallbackByAsset.highYieldBond;
          basis = '非投等債歷史同類情境假設';
        } else if (tags.includes('債券型')) {
          assetDd = sc.fallbackByAsset.corpBond;
          basis = '投資級債券歷史同類情境假設';
        } else if (tags.includes('期貨型')) {
          assetDd = sc.fallbackByAsset.futures;
          basis = '商品期貨歷史同類情境假設';
        } else if (tags.includes('海外成分')) {
          assetDd = sc.fallbackByAsset.overseasStock;
          basis = '海外股市指數歷史同類情境假設';
        } else {
          // Taiwan stock or Taiwan ETF (2008 or post-2022 new listing)
          const volScale = p.isEtf ? 1.0 : (p.sec.volatility1Y ? Math.max(0.75, Math.min(1.25, p.sec.volatility1Y / 22)) : 1.0);
          assetDd = round(sc.fallbackByAsset.twStock * volScale, 2);
          basis = p.isEtf ? '台股大盤歷史同類情境跌幅估算' : '台股同類資產歷史跌幅 × 個股波動係數估算';
        }
      }

      weightedDd += wFrac * assetDd;
      itemBreakdowns.push({
        code: p.code,
        name: p.name,
        weightPct: p.weightPct,
        estDrawdownPct: round(assetDd, 2),
        basis
      });
    }

    const drawdownPct = round(weightedDd, 2);
    const remainingAmount = Math.max(0, Math.round(totalMarketValue * (1 + drawdownPct / 100)));
    const changeAmount = remainingAmount - Math.round(totalMarketValue); // negative loss

    return {
      id: sc.id,
      name: sc.name,
      period: sc.period,
      description: sc.description,
      drawdownPct,
      initialAmount: Math.round(totalMarketValue),
      changeAmount,
      remainingAmount,
      itemBreakdowns
    };
  });

  return {
    empty: false,
    summary: {
      totalMarketValue: Math.round(totalMarketValue),
      hasAnyCost,
      totalCostValue: hasAnyCost ? Math.round(totalCostValue) : null,
      totalPnl: hasAnyCost ? Math.round(totalMarketValue - totalCostValue) : null,
      totalPnlPct: (hasAnyCost && totalCostValue > 0) ? round(((totalMarketValue - totalCostValue) / totalCostValue) * 100, 2) : null,
      weightedFeePct,
      weightedYieldPct,
      estAnnualDividend,
      estMonthlyAvgDividend: Math.round(estAnnualDividend / 12),
      portfolioPe,
      portfolioVolPct,
      unrevealedEtfStockPct: round(unrevealedEtfStockPct, 2)
    },
    positions: positions.map(({ etf, sec, ...rest }) => rest),
    singleStockRanking: singleStockRanking.slice(0, 25),
    duplicateHoldings,
    industryBreakdown,
    assetClassBreakdown,
    countryBreakdown,
    monthlyCashflow: monthlyCashflow.map((amt, idx) => ({ month: `${idx + 1}月`, amount: Math.round(amt) })),
    healthCheck: {
      totalScore: healthTotalScore,
      subScores: {
        diversification: { label: '分散度', score: scoreDiversification, rule: '依最大單一個股穿透占比(<15%佳)、最大單一產業占比(<40%佳)與海外跨市場配置(>15%佳)計分（權重25%）' },
        valuation: { label: '估值水位', score: scoreValuation, rule: '依組合可穿透成分股加權本益比區間(13~22倍常態區間較佳，過高扣分)與股債平衡度計分（權重25%）' },
        risk: { label: '風險抗震', score: scoreRisk, rule: '依組合加權年化波動度(<18%較穩健)與防禦型固定收益資產緩衝比例計分（權重25%）' },
        cashflow: { label: '現金流與費用', score: scoreCashflow, rule: '依組合加權殖利率、全年配息月份分散度與加權內扣管理費用率效率計分（權重25%）' }
      },
      issues,
      ruleDisclaimer: '健檢評分採 100% 公開透明之分散度、估值、波動風險與費用現金流四維等權重（各 25%）規則計算，僅供檢視資產集中度，不構成任何買賣建議。'
    },
    stressTests,
    methodologyNote: 'ETF 穿透分析依各基金公開之「前十大成分股權重」拆解並合併直接持有個股，前十大以外持股統一歸入「其他／未揭露」且絕不臆測；國家曝險不足處亦歸入「其他／未揭露」。歷史情境壓力測試之過去極端跌幅不代表未來實際表現。'
  };
}

/**
 * Compute XIRR (Internal Rate of Return, annualized %) for irregular/monthly DCA cashflows using Newton-Raphson + bisection fallback.
 * cashflows: Array<{ date: 'YYYY-MM-DD', amount: number }> (contributions negative, terminal value positive)
 */
export function computeXIRR(cashflows) {
  if (!cashflows || cashflows.length < 2) return null;
  const t0 = new Date(cashflows[0].date + 'T00:00:00Z').getTime();
  const times = cashflows.map(cf => (new Date(cf.date + 'T00:00:00Z').getTime() - t0) / (365.25 * 86400000));
  const amounts = cashflows.map(cf => cf.amount);

  const npv = (rate) => {
    let s = 0;
    for (let i = 0; i < amounts.length; i++) {
      s += amounts[i] / ((1 + rate) ** times[i]);
    }
    return s;
  };

  // Bisection between -0.95 and +5.0 (robust and guaranteed convergence!)
  let low = -0.95, high = 5.0;
  let fLow = npv(low), fHigh = npv(high);
  if (fLow * fHigh > 0) return null;
  for (let iter = 0; iter < 80; iter++) {
    const mid = (low + high) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-5) return round(mid * 100, 2);
    if (fLow * fMid <= 0) {
      high = mid;
      fHigh = fMid;
    } else {
      low = mid;
      fLow = fMid;
    }
  }
  return round(((low + high) / 2) * 100, 2);
}

/**
 * Simulate Dollar-Cost Averaging (定期定額試算, v1.3) for a single security's daily history
 */
export function simulateSingleDCA(historyObj, params) {
  const bars = historyObj?.bars || [];
  if (bars.length < 15) return { error: '歷史價格資料不足' };

  const monthlyAmount = Math.max(100, Number(params.monthlyAmount) || 10000);
  const payDay = Math.min(28, Math.max(1, Number(params.payDay) || 5));
  const reinvestDiv = params.reinvest !== false; // default true (含息還原口徑)
  const feeRate = Math.max(0, (Number(params.feeRatePct) || 0) / 100); // e.g. 0.001425

  const lastBar = bars[bars.length - 1];
  let desiredStartStr = params.customStartDate || null;
  if (!desiredStartStr) {
    const yrs = Number(params.years) || 5;
    const dt = new Date(lastBar.date + 'T00:00:00Z');
    dt.setUTCFullYear(dt.getUTCFullYear() - yrs);
    desiredStartStr = dt.toISOString().slice(0, 10);
  }

  const firstBarDate = bars[0].date;
  const shortened = firstBarDate > desiredStartStr;
  const actualStartStr = shortened ? firstBarDate : desiredStartStr;

  const subBars = bars.filter(b => b.date >= actualStartStr);
  if (subBars.length < 10) return { error: '所選期間有效交易日不足' };

  // Build dividend map if reinvestDiv === false
  const divByDate = new Map((historyObj.dividends || []).map(d => [d.date, d.amount]));

  // Group trading bars by YYYY-MM to pick the first trading day >= payDay each month
  const byMonth = new Map();
  for (const b of subBars) {
    const ym = b.date.slice(0, 7);
    if (!byMonth.has(ym)) byMonth.set(ym, []);
    byMonth.get(ym).push(b);
  }

  const buyDates = new Set();
  for (const [ym, mBars] of byMonth.entries()) {
    const targetDate = `${ym}-${String(payDay).padStart(2, '0')}`;
    const chosen = mBars.find(b => b.date >= targetDate) || mBars[mBars.length - 1];
    if (chosen) buyDates.add(chosen.date);
  }

  let totalInvested = 0;
  let units = 0; // If reinvestDiv=true, units are measured in adjClose units; if false, measured in split-adjusted shares + cashDivAccum
  let cashDivAccum = 0;
  const xirrFlows = [];
  const monthlyCurve = [];
  const yearlyMap = new Map();

  let peakRatio = 1.0; // Track portfolio equity / invested capital or TWR peak for Max Drawdown
  let peakPortfolioVal = 0;
  let maxDrawdownPct = 0;

  // Track Time-Weighted / Unit price drawdown AND actual portfolio equity curve
  for (let i = 0; i < subBars.length; i++) {
    const b = subBars[i];
    if (!reinvestDiv && units > 0 && divByDate.has(b.date)) {
      cashDivAccum += units * divByDate.get(b.date);
    }

    if (buyDates.has(b.date)) {
      totalInvested += monthlyAmount;
      const netBuy = monthlyAmount * (1 - feeRate);
      const px = reinvestDiv ? b.adjClose : b.close;
      if (px > 0) {
        units += netBuy / px;
      }
      xirrFlows.push({ date: b.date, amount: -monthlyAmount });
    }

    if (totalInvested > 0) {
      const curPrice = reinvestDiv ? b.adjClose : b.close;
      const curVal = units * curPrice + cashDivAccum;
      if (curVal > peakPortfolioVal) peakPortfolioVal = curVal;
      // Compute drawdown relative to peak (adjusted for new capital inflows so deposits don't mask drawdowns, or standard portfolio value drawdown):
      // Even cleaner: track peakPortfolioVal += monthlyAmount on deposit days so new deposit doesn't artificially erase drawdown!
      if (buyDates.has(b.date) && i > 0) {
        // Already added monthlyAmount into curVal; shift previous peak by monthlyAmount too
        peakPortfolioVal = Math.max(curVal, peakPortfolioVal + monthlyAmount);
      }
      const dd = peakPortfolioVal > 0 ? ((curVal - peakPortfolioVal) / peakPortfolioVal) * 100 : 0;
      if (dd < maxDrawdownPct) maxDrawdownPct = dd;

      // Record end-of-month point
      const nextBar = subBars[i + 1];
      if (!nextBar || nextBar.date.slice(0, 7) !== b.date.slice(0, 7)) {
        monthlyCurve.push({
          date: b.date,
          invested: Math.round(totalInvested),
          marketValue: Math.round(curVal)
        });
      }

      // Record end-of-year summary
      const yr = b.date.slice(0, 4);
      yearlyMap.set(yr, {
        year: yr,
        cumInvested: Math.round(totalInvested),
        endValue: Math.round(curVal),
        cumProfit: Math.round(curVal - totalInvested),
        cumReturnPct: round(((curVal - totalInvested) / totalInvested) * 100, 2)
      });
    }
  }

  const endPrice = reinvestDiv ? subBars[subBars.length - 1].adjClose : subBars[subBars.length - 1].close;
  const finalValue = units * endPrice + cashDivAccum;
  xirrFlows.push({ date: subBars[subBars.length - 1].date, amount: finalValue });

  const totalReturnPct = totalInvested > 0 ? round(((finalValue - totalInvested) / totalInvested) * 100, 2) : 0;
  const annualizedIrrPct = computeXIRR(xirrFlows);

  // Compute yearly standalone return (worst single calendar year)
  const yearlyTable = Array.from(yearlyMap.values());
  let worstYear = null;
  for (let i = 0; i < yearlyTable.length; i++) {
    const prevEndVal = i === 0 ? 0 : yearlyTable[i - 1].endValue;
    const prevInv = i === 0 ? 0 : yearlyTable[i - 1].cumInvested;
    const newInvThisYear = yearlyTable[i].cumInvested - prevInv;
    const denom = prevEndVal + newInvThisYear * 0.5;
    const yrGain = yearlyTable[i].endValue - prevEndVal - newInvThisYear;
    const yrRetPct = denom > 0 ? round((yrGain / denom) * 100, 2) : 0;
    yearlyTable[i].yearGain = yrGain;
    yearlyTable[i].yearReturnPct = yrRetPct;
    if (!worstYear || yrRetPct < worstYear.returnPct) {
      worstYear = { year: yearlyTable[i].year, returnPct: yrRetPct };
    }
  }

  // Lump-Sum Comparison (期初一次投入相同總本金對照)
  const lumpStartBar = subBars[0];
  const lumpEndBar = subBars[subBars.length - 1];
  const lumpNetInvest = totalInvested * (1 - feeRate);
  let lumpFinalVal = 0;
  if (reinvestDiv) {
    lumpFinalVal = lumpNetInvest * (lumpEndBar.adjClose / lumpStartBar.adjClose);
  } else {
    const lumpShares = lumpNetInvest / lumpStartBar.close;
    let lumpDivCash = 0;
    for (const b of subBars) {
      if (divByDate.has(b.date)) lumpDivCash += lumpShares * divByDate.get(b.date);
    }
    lumpFinalVal = lumpShares * lumpEndBar.close + lumpDivCash;
  }
  const spanYears = Math.max(0.1, (new Date(lumpEndBar.date) - new Date(lumpStartBar.date)) / (365.25 * 86400000));
  const lumpTotalRetPct = totalInvested > 0 ? round(((lumpFinalVal - totalInvested) / totalInvested) * 100, 2) : 0;
  const lumpCagrPct = totalInvested > 0 ? round(((lumpFinalVal / totalInvested) ** (1 / spanYears) - 1) * 100, 2) : 0;

  return {
    code: historyObj.code,
    name: historyObj.name,
    shortened,
    desiredStartDate: desiredStartStr,
    actualStartDate: subBars[0].date,
    actualEndDate: lumpEndBar.date,
    installments: xirrFlows.length - 1,
    totalInvested: Math.round(totalInvested),
    finalValue: Math.round(finalValue),
    totalProfit: Math.round(finalValue - totalInvested),
    totalReturnPct,
    annualizedIrrPct,
    maxDrawdownPct: round(maxDrawdownPct, 2),
    worstYear,
    lumpSumComparison: {
      totalInvested: Math.round(totalInvested),
      finalValue: Math.round(lumpFinalVal),
      totalReturnPct: lumpTotalRetPct,
      cagrPct: lumpCagrPct
    },
    yearlyTable,
    monthlyCurve
  };
}

/**
 * Transparent Rule-Based AI Scoring & Valuation Judgment (v1.0 + v1.4)
 * Strictly NO black-box claims, NO buy/sell recommendations, NO price predictions!
 */
export function evaluateTransparentRules(sec, fund, inst, tdcc, latestTech) {
  const breakdown = [];

  // 1. 技術趨勢維度 (0-100, weight 25%)
  let techScore = 50;
  const techReasons = [];
  if (sec.close != null && sec.ma20 != null) {
    if (sec.close >= sec.ma20) { techScore += 15; techReasons.push(`收盤價(${sec.close})站上 20 日月線(${sec.ma20}) (+15)`); }
    else { techScore -= 12; techReasons.push(`收盤價(${sec.close})低於 20 日月線(${sec.ma20}) (-12)`); }
  }
  if (sec.has60d && sec.ma60 != null) {
    if (!sec.belowMa60) { techScore += 18; techReasons.push(`收盤價位於 60 日季線(${sec.ma60})上方 (+18)`); }
    else { techScore -= 18; techReasons.push(`收盤價跌破 60 日季線(${sec.ma60}) (-18)`); }
  }
  if (sec.ma5 != null && sec.ma20 != null && sec.ma60 != null) {
    if (sec.ma5 > sec.ma20 && sec.ma20 > sec.ma60) { techScore += 12; techReasons.push('5/20/60 日均線呈多頭排列 (+12)'); }
    else if (sec.ma5 < sec.ma20 && sec.ma20 < sec.ma60) { techScore -= 10; techReasons.push('5/20/60 日均線呈空頭排列 (-10)'); }
  }
  if (latestTech?.rsi14 != null) {
    if (latestTech.rsi14 > 78) { techScore -= 5; techReasons.push(`RSI(14)=${latestTech.rsi14} 短線偏熱 (-5)`); }
    else if (latestTech.rsi14 >= 48 && latestTech.rsi14 <= 72) { techScore += 5; techReasons.push(`RSI(14)=${latestTech.rsi14} 動能穩健 (+5)`); }
  }
  techScore = Math.max(10, Math.min(95, techScore));
  breakdown.push({ dimension: '技術面趨勢', weight: '25%', score: techScore, details: techReasons });

  // 2. 法人與籌碼維度 (0-100, weight 25%)
  let chipScore = 50;
  const chipReasons = [];
  const f5 = inst?.d5?.foreignLots ?? sec.foreign5dLots ?? 0;
  const t5 = inst?.d5?.trustLots ?? sec.trust5dLots ?? 0;
  const tot20 = inst?.d20?.totalLots ?? 0;
  if (f5 > 0) { chipScore += 15; chipReasons.push(`外資近 5 日累計買超 +${f5.toLocaleString()} 張 (+15)`); }
  else if (f5 < 0) { chipScore -= 12; chipReasons.push(`外資近 5 日累計賣超 ${f5.toLocaleString()} 張 (-12)`); }
  if (t5 > 0) { chipScore += 12; chipReasons.push(`投信近 5 日累計買超 +${t5.toLocaleString()} 張 (+12)`); }
  else if (t5 < 0) { chipScore -= 8; chipReasons.push(`投信近 5 日累計賣超 ${t5.toLocaleString()} 張 (-8)`); }
  if (tot20 > 0) { chipScore += 10; chipReasons.push(`三大法人近 20 日合計淨買超 +${tot20.toLocaleString()} 張 (+10)`); }
  else if (tot20 < 0) { chipScore -= 10; chipReasons.push(`三大法人近 20 日合計淨賣超 ${tot20.toLocaleString()} 張 (-10)`); }
  if (tdcc?.big1000Pct != null && tdcc.big1000Pct >= 50) {
    chipScore += 8;
    chipReasons.push(`集保千張大戶持股占比達 ${tdcc.big1000Pct}%，籌碼集中度較高 (+8)`);
  }
  chipScore = Math.max(10, Math.min(95, chipScore));
  breakdown.push({ dimension: '法人與大戶籌碼', weight: '25%', score: chipScore, details: chipReasons });

  // 3. 基本面體質維度 (0-100, weight 25%)
  let fundScore = 55;
  const fundReasons = [];
  if (sec.isEtf) {
    fundScore = 72;
    fundReasons.push('標的為一籃子指數/組合型 ETF，無單一公司破產或單季財報暴雷風險 (基準 72 分)');
    if ((sec.dividendYield || 0) >= 3) { fundScore += 8; fundReasons.push(`整年配息殖利率 ${sec.dividendYield}% (+8)`); }
  } else {
    if (fund?.revYoyPct != null) {
      if (fund.revYoyPct > 15) { fundScore += 16; fundReasons.push(`最新單月營收年增率 +${fund.revYoyPct}% 成長強勁 (+16)`); }
      else if (fund.revYoyPct > 0) { fundScore += 8; fundReasons.push(`最新單月營收年增率 +${fund.revYoyPct}% 正成長 (+8)`); }
      else { fundScore -= 12; fundReasons.push(`最新單月營收年增率 ${fund.revYoyPct}% 衰退 (-12)`); }
    }
    if (fund?.fcfBillion != null) {
      if (fund.fcfBillion > 0) { fundScore += 10; fundReasons.push(`自由現金流為正（${fund.fcfBillion} 億元）(+10)`); }
      else { fundScore -= 8; fundReasons.push(`自由現金流為負（${fund.fcfBillion} 億元，留意資本支出或營運現金流）(-8)`); }
    }
    if (fund?.debtRatioPct != null && !/(金融|保險|銀行)/.test(sec.industry || '')) {
      if (fund.debtRatioPct < 50) { fundScore += 8; fundReasons.push(`資產負債比 ${fund.debtRatioPct}% 低於 50%，財務結構穩健 (+8)`); }
      else if (fund.debtRatioPct > 70) { fundScore -= 10; fundReasons.push(`資產負債比 ${fund.debtRatioPct}% 高於 70%，負債槓桿較高 (-10)`); }
    }
    if (fund?.revCagr5yPct != null) {
      if (fund.revCagr5yPct >= 8) { fundScore += 8; fundReasons.push(`近 5 年營收年複合增長率 +${fund.revCagr5yPct}% (+8)`); }
      else if (fund.revCagr5yPct < 0) { fundScore -= 6; fundReasons.push(`近 5 年營收年複合增長率 ${fund.revCagr5yPct}% (-6)`); }
    }
  }
  fundScore = Math.max(15, Math.min(95, fundScore));
  breakdown.push({ dimension: '基本面與財務健康', weight: '25%', score: fundScore, details: fundReasons.length ? fundReasons : ['部分財報指標尚無公開資料，以中性基準 55 分計'] });

  // 4. 估值與波動風險控管 (0-100, weight 25%) + v1.4 Valuation Judgment Sentence
  let valRiskScore = 60;
  const valReasons = [];
  let valuationVerdict = '無資料／不適用';
  let valuationBasis = '';

  if (sec.isEtf) {
    valuationVerdict = 'ETF 依折溢價與追蹤標的評估（不適用單一個股本益比）';
    valuationBasis = 'ETF 價值取決於底層一籃子成分資產淨值（NAV），建議至 ETF 詳情頁確認折溢價率是否位於 ±0.5% 合理區間內。';
    if ((sec.volatility1Y || 18) < 16) { valRiskScore += 15; valReasons.push(`近 1 年年化波動度 ${sec.volatility1Y}% 屬穩健區間 (+15)`); }
    else if ((sec.volatility1Y || 18) > 25) { valRiskScore -= 10; valReasons.push(`近 1 年年化波動度 ${sec.volatility1Y}% 屬高波動區間 (-10)`); }
  } else {
    const pe = sec.pe;
    const pb = sec.pb;
    const yld = sec.dividendYield;
    const growth = fund?.revYoyPct ?? fund?.revCagr5yPct ?? 0;

    if (pe != null && pe > 0) {
      // Growth-adjusted PE rule
      const highThreshold = growth >= 20 ? 28 : 22;
      const lowThreshold = growth >= 15 ? 15 : 12;
      if (pe > highThreshold) {
        valuationVerdict = '偏高';
        valuationBasis = `目前本益比（PE）為 ${pe} 倍（股價淨值比 ${pb ?? '無資料'} 倍、殖利率 ${yld ?? '無資料'}%），高於同成長級距常態區間上限（${highThreshold} 倍），反映市場已給予較高成長預期，需留意營收是否持續跟上估值。`;
        valRiskScore -= 10;
        valReasons.push(`本益比 ${pe} 倍高於常態區間上限 ${highThreshold} 倍 (-10)`);
      } else if (pe < lowThreshold) {
        valuationVerdict = '偏低';
        valuationBasis = `目前本益比（PE）為 ${pe} 倍（股價淨值比 ${pb ?? '無資料'} 倍、殖利率 ${yld ?? '無資料'}%），低於常態區間下緣（${lowThreshold} 倍）；須同步確認是否為景氣循環高點獲利或一次性業外收益所致。`;
        valRiskScore += 14;
        valReasons.push(`本益比 ${pe} 倍位於相對低檔區間 (+14)`);
      } else {
        valuationVerdict = '合理';
        valuationBasis = `目前本益比（PE）為 ${pe} 倍（股價淨值比 ${pb ?? '無資料'} 倍、殖利率 ${yld ?? '無資料'}%），對照近期營收成長率（${fund?.revYoyPct != null ? fund.revYoyPct + '%' : '常態'}）位於 ${lowThreshold}～${highThreshold} 倍合理歷史評價帶內。`;
        valRiskScore += 10;
        valReasons.push(`本益比 ${pe} 倍位於 ${lowThreshold}～${highThreshold} 倍合理區間 (+10)`);
      }
    } else if (pb != null && pb > 0) {
      if (pb > 3.5) {
        valuationVerdict = '偏高';
        valuationBasis = `近四季無正本益比（虧損或資料不足），以股價淨值比（PB = ${pb} 倍）衡量高於 3.5 倍，評價偏高。`;
        valRiskScore -= 12;
      } else if (pb < 1.1) {
        valuationVerdict = '偏低';
        valuationBasis = `近四季無正本益比，以股價淨值比（PB = ${pb} 倍）衡量貼近或低於每股淨值（1.1 倍以下），評價偏低但須留意獲利轉正時機。`;
        valRiskScore += 4;
      } else {
        valuationVerdict = '合理';
        valuationBasis = `近四季無正本益比，以股價淨值比（PB = ${pb} 倍）衡量位於 1.1～3.5 倍常態區間。`;
      }
      valReasons.push(`無本益比，依股價淨值比 PB=${pb} 倍輔助評估`);
    } else {
      valuationVerdict = '無資料';
      valuationBasis = '證交所／櫃買中心公開盤後資料目前無該標的之本益比與股價淨值比數據，依誠實規則不做臆測。';
    }

    if (sec.volatility1Y != null) {
      if (sec.volatility1Y > 38) { valRiskScore -= 12; valReasons.push(`年化波動度 ${sec.volatility1Y}% 偏高 (-12)`); }
      else if (sec.volatility1Y < 24) { valRiskScore += 8; valReasons.push(`年化波動度 ${sec.volatility1Y}% 相對溫和 (+8)`); }
    }
  }
  valRiskScore = Math.max(15, Math.min(95, valRiskScore));
  breakdown.push({ dimension: '估值與波動風控', weight: '25%', score: valRiskScore, details: valReasons.length ? valReasons : ['依常態波動與估值基準給分'] });

  const totalScore = Math.round((techScore + chipScore + fundScore + valRiskScore) / 4);

  return {
    totalScore,
    radar: {
      tech: techScore,
      chip: chipScore,
      fundamental: fundScore,
      valuationRisk: valRiskScore,
      liquidity: Math.min(95, Math.max(25, (sec.avgVol20dLots || sec.volumeLots || 0) >= 3000 ? 88 : ((sec.avgVol20dLots || sec.volumeLots || 0) >= 500 ? 70 : 45)))
    },
    breakdown,
    valuationVerdict,
    valuationBasis,
    algorithmNote: '本分數由「技術面趨勢 25% + 法人與大戶籌碼 25% + 基本面與財務健康 25% + 估值與波動風控 25%」四維度公開透明量化規則加權計算，絕非任何個人或機構之黑盒專有 AI 模型。分數高低僅代表歷史盤後數據在規則下之客觀狀態，不代表未來漲跌預測，亦非買賣建議。'
  };
}
