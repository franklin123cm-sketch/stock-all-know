import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { fetchText, fetchJson } from '../scripts/lib/sitca_and_isin.mjs';
import { round, parseYahooChart, computeTotalReturns, computeRiskAndMA } from '../scripts/lib/quant_metrics.mjs';
import {
  computeTechnicalSeries,
  aggregateBars,
  runMaBacktest,
  buildEtfComparison,
  analyzePortfolioXRay,
  simulateSingleDCA,
  evaluateTransparentRules
} from './analytics.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const HIST_DIR = path.join(DATA_DIR, 'history');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const PORT = Number(process.env.PORT) || 3088;

// In-memory store hot-reloadable after daily post-market update
let DB = {
  meta: {},
  securities: [],
  secMap: new Map(),
  etfsPayload: { dataDate: '', count: 0, categoryGroups: [], etfs: [] },
  etfMap: new Map(),
  navHistory: {},
  inst20d: { dataDate: '', dates: [], records: {} },
  tdcc: { tdccDate: '', records: {} },
  fundamentals: { updatedDate: '', records: {} },
  dividendCalendar: { dataDate: '', announcedUpcoming: [], estimatedProjections: [] },
  thermometer: {}
};

const newsCache = new Map(); // code -> { ts, items }
const intradayKlineCache = new Map(); // `${code}_${tf}` -> { ts, payload }

async function fetchIntradayBars(sec, tf) {
  const key = `${sec.code}_${tf}`;
  const cached = intradayKlineCache.get(key);
  if (cached && Date.now() - cached.ts < 10 * 60 * 1000) return cached.payload;

  const yahooSym = `${sec.code}.${sec.market === '上市' ? 'TW' : 'TWO'}`;
  const rangeMap = { '15m': '60d', '30m': '60d', '60m': '730d' };
  const labelMap = { '15m': '近 60 日（免費資料源上限）', '30m': '近 60 日（免費資料源上限）', '60m': '近 2 年（730 日）' };
  const range = rangeMap[tf] || '60d';
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=${range}&interval=${encodeURIComponent(tf)}`;
  try {
    const json = await fetchJson(url, { timeout: 12000 });
    const res = json?.chart?.result?.[0];
    const ts = res?.timestamp || [];
    const q = res?.indicators?.quote?.[0] || {};
    const bars = [];
    for (let i = 0; i < ts.length; i++) {
      const c = q.close?.[i];
      if (c == null || !Number.isFinite(c) || c <= 0) continue;
      // Convert UTC timestamp to Taiwan local datetime YYYY-MM-DD HH:mm
      const dt = new Date((ts[i] + 8 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');
      bars.push({
        date: dt,
        open: round(q.open?.[i] ?? c, 2),
        high: round(q.high?.[i] ?? c, 2),
        low: round(q.low?.[i] ?? c, 2),
        close: round(c, 2),
        adjClose: round(c, 2),
        volume: Math.round(q.volume?.[i] ?? 0)
      });
    }
    const payload = { bars, notice: bars.length > 0 ? `盤中歷史分 K（${tf}）資料來自公開行情（${labelMap[tf] || '延遲/收盤參考'}）` : null };
    intradayKlineCache.set(key, { ts: Date.now(), payload });
    return payload;
  } catch {
    return { bars: [], notice: `目前無法取得 ${sec.code} 的 ${tf} 分 K 公開資料` };
  }
}

async function loadDatabase() {
  const readJson = async (fname, fallback = {}) => {
    try {
      return JSON.parse(await fs.readFile(path.join(DATA_DIR, fname), 'utf-8'));
    } catch {
      return fallback;
    }
  };

  const [meta, securities, etfsPayload, navHistory, inst20d, margin20d, tdcc, fundamentals, dividendCalendar, thermometer] = await Promise.all([
    readJson('meta.json', {}),
    readJson('securities.json', []),
    readJson('etfs.json', { count: 0, categoryGroups: [], etfs: [] }),
    readJson('nav_history.json', {}),
    readJson('institutional_20d.json', { dates: [], records: {} }),
    readJson('margin_20d.json', { dates: [], records: {} }),
    readJson('tdcc_holdings.json', { records: {} }),
    readJson('fundamentals_cache.json', { records: {} }),
    readJson('dividend_calendar.json', { announcedUpcoming: [], estimatedProjections: [] }),
    readJson('market_thermometer.json', {})
  ]);

  DB = {
    meta,
    securities,
    secMap: new Map(securities.map(s => [s.code, s])),
    etfsPayload,
    etfMap: new Map((etfsPayload.etfs || []).map(e => [e.code, e])),
    navHistory,
    inst20d,
    margin20d,
    tdcc,
    fundamentals,
    dividendCalendar,
    thermometer
  };
  console.log(`[DB Loaded] dataDate=${meta.dataDate} | securities=${securities.length} | ETFs=${etfsPayload.count}`);
}

/**
 * Load 10Y daily bar history for any code; if not yet cached in data/history/<CODE>.json, fetch on demand from Yahoo Finance and cache!
 */
async function getOrFetchHistory(code) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const histPath = path.join(HIST_DIR, `${cleanCode}.json`);
  try {
    const raw = await fs.readFile(histPath, 'utf-8');
    return JSON.parse(raw);
  } catch {}

  const sec = DB.secMap.get(cleanCode);
  if (!sec) return null;

  const yahooSym = `${cleanCode}.${sec.market === '上市' ? 'TW' : 'TWO'}`;
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=10y&interval=1d&events=div%2Csplit`;
    const json = await fetchJson(url, { timeout: 12000 });
    const parsed = parseYahooChart(json?.chart?.result?.[0]);
    if (parsed && parsed.bars.length > 0) {
      const payload = {
        code: sec.code,
        name: sec.name,
        market: sec.market,
        isEtf: sec.isEtf,
        updatedDate: sec.dataDate,
        splits: parsed.splits,
        dividends: parsed.dividends,
        bars: parsed.bars
      };
      await fs.writeFile(histPath, JSON.stringify(payload)).catch(() => {});
      return payload;
    }
  } catch {}

  return null;
}

/**
 * Ensure fundamental 5Y Revenue CAGR & Free Cash Flow are queried from FinMind if not yet cached (Honest rule: null -> "無資料")
 */
async function getOrFetchFundamentals(code, finmindToken = '') {
  const sec = DB.secMap.get(code);
  if (!sec || sec.isEtf) return null;
  let rec = DB.fundamentals.records[code] || { code };

  if (!rec._finmindChecked && (rec.fcfBillion === undefined || rec.revCagr5yPct === undefined)) {
    rec._finmindChecked = true;
    const tokenParam = finmindToken ? `&token=${encodeURIComponent(finmindToken)}` : (process.env.FINMIND_TOKEN ? `&token=${encodeURIComponent(process.env.FINMIND_TOKEN)}` : '');
    try {
      const [revRes, cfRes] = await Promise.all([
        fetchJson(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue&data_id=${code}&start_date=2020-01-01${tokenParam}`, { timeout: 9000 }).catch(() => null),
        fetchJson(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockCashFlowsStatement&data_id=${code}&start_date=2024-01-01${tokenParam}`, { timeout: 9000 }).catch(() => null)
      ]);
      if (Array.isArray(revRes?.data) && revRes.data.length > 0) {
        const sortedMonthly = revRes.data.slice().sort((a, b) => (a.revenue_year * 100 + a.revenue_month) - (b.revenue_year * 100 + b.revenue_month));
        rec.recentMonthlyRevs = sortedMonthly.slice(-24).map(x => ({
          ym: `${x.revenue_year}-${String(x.revenue_month).padStart(2, '0')}`,
          revB: round(Number(x.revenue) / 1e8, 2)
        }));
        if (sortedMonthly.length >= 60) {
          const ttmNow = sortedMonthly.slice(-12).reduce((s, x) => s + Number(x.revenue || 0), 0);
          const ttm5yAgo = sortedMonthly.slice(-72, -60).length === 12
            ? sortedMonthly.slice(-72, -60).reduce((s, x) => s + Number(x.revenue || 0), 0)
            : sortedMonthly.slice(0, 12).reduce((s, x) => s + Number(x.revenue || 0), 0);
          const yearsSpan = sortedMonthly.slice(-72, -60).length === 12 ? 5 : ((sortedMonthly.length - 12) / 12);
          if (ttm5yAgo > 0 && ttmNow > 0 && yearsSpan >= 4) {
            rec.revCagr5yPct = round(((ttmNow / ttm5yAgo) ** (1 / yearsSpan) - 1) * 100, 2);
            rec.revCagrNote = `近 12 個月累計營收對比 ${round(yearsSpan, 1)} 年前同期年複合增長率`;
          }
        }
      }
      if (Array.isArray(cfRes?.data) && cfRes.data.length > 0) {
        const dates = [...new Set(cfRes.data.map(x => x.date))].sort();
        const latestDt = dates[dates.length - 1];
        const rows = cfRes.data.filter(x => x.date === latestDt);
        const ocfRow = rows.find(x => x.type === 'CashFlowsFromOperatingActivities' || (x.origin_name || '').includes('營業活動之淨現金流入'));
        const capexRow = rows.find(x => x.type === 'PropertyAndPlantAndEquipment' || (x.origin_name || '').includes('取得不動產、廠房及設備'));
        if (ocfRow) {
          const ocf = Number(ocfRow.value) || 0;
          const capex = capexRow ? Math.abs(Number(capexRow.value) || 0) : 0;
          rec.fcfBillion = round((ocf - capex) / 1e8, 2);
          rec.ocfBillion = round(ocf / 1e8, 2);
          rec.capexBillion = round(capex / 1e8, 2);
          rec.fcfPeriod = latestDt;
        }
      }
      DB.fundamentals.records[code] = rec;
      // Persist asynchronously
      fs.writeFile(path.join(DATA_DIR, 'fundamentals_cache.json'), JSON.stringify(DB.fundamentals)).catch(() => {});
    } catch {}
  }

  return rec;
}

/**
 * Fetch related Taiwan stock financial news via Google News RSS (cached 30 min)
 */
async function fetchStockNews(code, name) {
  const cached = newsCache.get(code);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) return cached.items;
  try {
    const q = encodeURIComponent(`${code} ${name} 台股`);
    const rssUrl = `https://news.google.com/rss/search?q=${q}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`;
    const xml = await fetchText(rssUrl, 'utf-8', { timeout: 7000 });
    const items = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let m;
    while ((m = itemRe.exec(xml)) !== null && items.length < 10) {
      const blk = m[1];
      const rawTitle = (blk.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
      const link = (blk.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
      const pubDate = (blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
      const source = (blk.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '財經新聞').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
      const cleanTitle = rawTitle.replace(/\s*-\s*[^-]+$/, '').trim() || rawTitle;
      if (cleanTitle) {
        items.push({
          title: cleanTitle,
          source,
          date: pubDate ? new Date(pubDate).toISOString().slice(0, 16).replace('T', ' ') : '',
          link
        });
      }
    }
    newsCache.set(code, { ts: Date.now(), items });
    return items;
  } catch {
    return [];
  }
}

/**
 * Build Industry Star-Chain (產業星鏈) & Peer Comparison (產業比較) from real Taiwan stocks
 */
const SUPPLY_CHAIN_MAP = {
  '半導體業': {
    upstream: [{ role: 'IC設計與IP', codes: ['2454', '3034', '2379', '3443', '3661'] }],
    midstream: [{ role: '晶圓代工與矽晶圓', codes: ['2330', '2303', '5347', '6488'] }],
    downstream: [{ role: '封裝測試與設備通路', codes: ['3711', '2449', '6239', '3702'] }]
  },
  '電腦及週邊設備業': {
    upstream: [{ role: '晶片與零組件供應', codes: ['2330', '2308', '3017', '2383'] }],
    midstream: [{ role: 'AI伺服器與品牌代工', codes: ['2382', '3231', '6669', '2357', '2356'] }],
    downstream: [{ role: '系統整合與企業雲端', codes: ['2317', '4938', '2353'] }]
  },
  '金融保險業': {
    upstream: [{ role: '央行利率與資本市場環境', codes: ['00679B', '0055'] }],
    midstream: [{ role: '大型壽險型金控', codes: ['2881', '2882', '2891', '2883'] }],
    downstream: [{ role: '官股與銀行證券型金控', codes: ['2886', '2884', '2892', '5880', '2880'] }]
  },
  '航運業': {
    upstream: [{ role: '造船與燃油原物料', codes: ['2208', '6505'] }],
    midstream: [{ role: '貨櫃與散裝航運', codes: ['2603', '2609', '2615', '2606'] }],
    downstream: [{ role: '航空客貨運與物流倉儲', codes: ['2618', '2610', '2637'] }]
  }
};

function buildIndustryChainAndPeers(sec) {
  const ind = sec.industry || '其他';
  const sameIndStocks = DB.securities
    .filter(s => !s.isEtf && s.industry === ind && s.close != null)
    .sort((a, b) => (b.tradeValue || 0) - (a.tradeValue || 0));

  // Peers table: current stock + top 7 peers in same industry
  const peerList = [sec, ...sameIndStocks.filter(s => s.code !== sec.code).slice(0, 7)];

  // Star-chain nodes
  let chain = SUPPLY_CHAIN_MAP[ind];
  let chainNodes = null;
  if (chain) {
    const hydrate = (arr) => arr.map(g => ({
      role: g.role,
      stocks: g.codes.map(c => DB.secMap.get(c)).filter(Boolean).map(s => ({
        code: s.code, name: s.name, close: s.close, changePct: s.changePct
      }))
    }));
    chainNodes = {
      industry: ind,
      upstream: hydrate(chain.upstream),
      midstream: hydrate(chain.midstream),
      downstream: hydrate(chain.downstream)
    };
  } else if (sec.isEtf) {
    const etf = DB.etfMap.get(sec.code);
    const topHoldings = (etf?.top10Holdings || []).slice(0, 8).map(h => {
      const hs = DB.secMap.get(h.code);
      return {
        code: h.code,
        name: h.name,
        weight: h.weight,
        industry: h.industry,
        close: hs?.close ?? null,
        changePct: hs?.changePct ?? null,
        isTwStock: Boolean(hs)
      };
    });
    chainNodes = {
      industry: `ETF 核心成分股星鏈（${etf?.benchmark || sec.name}）`,
      isEtfHoldingsChain: true,
      topHoldings
    };
  } else {
    const topPeers = sameIndStocks.filter(s => s.code !== sec.code);
    chainNodes = {
      industry: ind,
      upstream: [{ role: `${ind} 指標龍頭與高量群`, stocks: topPeers.slice(0, 4).map(s => ({ code: s.code, name: s.name, close: s.close, changePct: s.changePct })) }],
      midstream: [{ role: '當前分析標的', stocks: [{ code: sec.code, name: sec.name, close: sec.close, changePct: sec.changePct }] }],
      downstream: [{ role: `${ind} 同族群關聯公司`, stocks: topPeers.slice(4, 8).map(s => ({ code: s.code, name: s.name, close: s.close, changePct: s.changePct })) }]
    };
  }

  return {
    industry: ind,
    chainNodes,
    peers: peerList.map(p => ({
      code: p.code,
      name: p.name,
      market: p.market,
      close: p.close,
      changePct: p.changePct,
      pe: p.isEtf ? null : p.pe,
      pb: p.pb,
      dividendYield: p.dividendYield,
      ret1m: p.returns?.m1 ?? null,
      ret1y: p.returns?.y1 ?? null,
      foreign5dLots: p.foreign5dLots ?? 0,
      belowMa60: p.belowMa60,
      has60d: p.has60d
    }))
  };
}

/**
 * v1.4 AI Investment Advisor (Educational Simulation - 教育試算、非投資建議、不保證獲利)
 * Core / Satellite / Bond / Cash strictly sums to 100%!
 */
function runAdvisorEducationSim(body) {
  const age = Math.min(90, Math.max(18, Number(body.age) || 35));
  const retireAge = Math.min(95, Math.max(age + 1, Number(body.retireAge) || 65));
  const monthlyInvest = Math.max(0, Number(body.monthlyInvest) || 20000);
  const currentCapital = Math.max(0, Number(body.currentCapital) || 300000);
  const riskProfile = ['conservative', 'moderate', 'growth', 'aggressive'].includes(body.riskProfile) ? body.riskProfile : 'moderate';
  const targetMonthlyCashflow = Math.max(5000, Number(body.targetMonthlyCashflow) || 50000);

  // Distinct 4-tier risk profile allocation rules (each strictly sums to 100%, with sharp progressive steps and 0% bonds for 積極型!)
  const PROFILE_TABLE = {
    conservative: { label: '保守型', core: 25, satellite: 5, bond: 50, cash: 20, note: '以債券與高比例預備金為主，嚴控波動回撤' },
    moderate:     { label: '穩健型', core: 45, satellite: 15, bond: 30, cash: 10, note: '股六債三現金一，兼顧成長與防禦緩衝' },
    growth:       { label: '成長型', core: 50, satellite: 30, bond: 15, cash: 5,  note: '提高股票與衛星成長部位，大幅降低債券比重' },
    aggressive:   { label: '積極型', core: 45, satellite: 50, bond: 0,  cash: 5,  note: '不配置債券，重押衛星主題與核心成長部位' }
  };

  const chosen = PROFILE_TABLE[riskProfile];
  const corePct = chosen.core;
  const satellitePct = chosen.satellite;
  const bondPct = chosen.bond;
  const cashPct = chosen.cash;
  // Exact 100% check: corePct + satellitePct + bondPct + cashPct === 100!

  const yearsToRetire = retireAge - age;

  // Five-stage annual return assumption scenarios: 悲觀 4.00% → 超乎預期 15.00% (equal +2.75% step per stage)
  const SCENARIO_RATES = {
    pessimistic: { label: '悲觀情境', rate: 4.00 },
    conservative: { label: '保守情境', rate: 6.75 },
    base: { label: '基準情境', rate: 9.50 },
    optimistic: { label: '樂觀情境', rate: 12.25 },
    outperform: { label: '超乎預期', rate: 15.00 }
  };
  const expectedAnnualRet = SCENARIO_RATES.base.rate;

  // Sustainable retirement cashflow yield / withdrawal rate assumption: 4.5% p.a. (education rule of thumb)
  const safeYieldRate = 0.045;
  const requiredNestEgg = Math.round((targetMonthlyCashflow * 12) / safeYieldRate);

  const projectCorpus = (annualPct) => {
    const rMonth = (annualPct / 100) / 12;
    const months = yearsToRetire * 12;
    let fv = currentCapital * ((1 + rMonth) ** months);
    if (rMonth > 0) {
      fv += monthlyInvest * (((1 + rMonth) ** months - 1) / rMonth);
    } else {
      fv += monthlyInvest * months;
    }
    const estMonthlyFlow = Math.round((fv * safeYieldRate) / 12);
    return {
      assumedAnnualReturnPct: round(annualPct, 2),
      projectedAsset: Math.round(fv),
      estMonthlyCashflow: estMonthlyFlow,
      monthlyGap: estMonthlyFlow - targetMonthlyCashflow // negative means shortfall, positive means surplus
    };
  };

  const pessimisticCase = projectCorpus(SCENARIO_RATES.pessimistic.rate);
  const conservativeCase = projectCorpus(SCENARIO_RATES.conservative.rate);
  const baseCase = projectCorpus(SCENARIO_RATES.base.rate);
  const optimisticCase = projectCorpus(SCENARIO_RATES.optimistic.rate);
  const outperformCase = projectCorpus(SCENARIO_RATES.outperform.rate);

  // Calculate how much additional monthly investment is needed to close shortfall in baseCase
  let extraMonthlyNeeded = 0;
  if (baseCase.projectedAsset < requiredNestEgg) {
    const assetShortfall = requiredNestEgg - baseCase.projectedAsset;
    const rM = (expectedAnnualRet / 100) / 12;
    const m = yearsToRetire * 12;
    const annuityFactor = rM > 0 ? (((1 + rM) ** m - 1) / rM) : m;
    extraMonthlyNeeded = annuityFactor > 0 ? Math.ceil(assetShortfall / annuityFactor / 100) * 100 : 0;
  }

  return {
    disclaimer: '【教育試算聲明】本工具僅供長期財務規劃與資產配置比例之數學教育試算，並非個人化投資建議，不推薦特定有價證券，亦不保證未來獲利或配息率。',
    inputs: { age, retireAge, yearsToRetire, monthlyInvest, currentCapital, riskProfile, targetMonthlyCashflow },
    allocation: [
      { key: 'core', label: '核心市值型資產', pct: corePct, desc: '廣泛分散的大盤市值型或全球核心指數部位，作為長期資產成長基底' },
      { key: 'satellite', label: '衛星主題／現金流資產', pct: satellitePct, desc: '依風險屬性配置產業趨勢、成長或高股息衛星部位（積極型提高至 50%）' },
      { key: 'bond', label: '債券與固定收益', pct: bondPct, desc: bondPct === 0 ? '積極型不配置債券，全數留給權益資產爭取長期彈性（波動亦明顯較高）' : '公債或投資等級債券，用於降低股市大跌時的整體組合波動與回撤' },
      { key: 'cash', label: '緊急預備金與現金', pct: cashPct, desc: '高流動性活存／定存備用金，避免股市低檔時被迫賣股變現' }
    ],
    allocationTotalPct: corePct + satellitePct + bondPct + cashPct,
    profileComparison: Object.entries(PROFILE_TABLE).map(([key, v]) => ({ key, ...v, equityTotal: v.core + v.satellite })),
    requiredNestEgg,
    safeYieldAssumptionPct: round(safeYieldRate * 100, 1),
    scenarios: {
      pessimistic: pessimisticCase,
      conservative: conservativeCase,
      base: baseCase,
      optimistic: optimisticCase,
      outperform: outperformCase
    },
    extraMonthlyNeeded,
    formulaNote: '配置規則：依四級風險承受度拉開明顯落差——保守型(股30/債50/現金20)、穩健型(股60/債30/現金10)、成長型(股80/債15/現金5)、積極型(股95/債0/現金5，其中衛星佔50%)，四項合計恆為 100%。報酬假設採五階段等距試算：悲觀 4.00% → 保守 6.75% → 基準 9.50% → 樂觀 12.25% → 超乎預期 15.00%。退休目標資產以「目標年現金流 ÷ 4.5% 參考提領殖利率」試算。'
  };
}

// Helper: parse JSON body
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const str = Buffer.concat(chunks).toString('utf-8');
  return str ? JSON.parse(str) : {};
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

// Daily Post-Market Auto-Update Scheduler (checks every 60s for 17:35 & 18:35 Taiwan time)
let isUpdatingNow = false;
let lastAutoUpdateTriggerKey = '';
function runBackgroundUpdate() {
  if (isUpdatingNow) return false;
  isUpdatingNow = true;
  console.log('[Auto-Update] 啟動每日盤後資料自動更新程序...');
  const child = spawn(process.execPath, [path.join(ROOT_DIR, 'scripts', 'update_all_data.mjs')], { cwd: ROOT_DIR, stdio: 'inherit' });
  child.on('exit', (code) => {
    if (code === 0) {
      const patch = spawn(process.execPath, [path.join(ROOT_DIR, 'scripts', 'patch_thermo_2_12.mjs')], { cwd: ROOT_DIR, stdio: 'inherit' });
      patch.on('exit', async () => {
        await loadDatabase().catch(() => {});
        isUpdatingNow = false;
        console.log('[Auto-Update] 盤後資料庫熱重載完成！');
      });
    } else {
      isUpdatingNow = false;
    }
  });
  return true;
}

setInterval(() => {
  const twNow = new Date(Date.now() + 8 * 3600 * 1000);
  const dayOfWeek = twNow.getUTCDay(); // 1..5 Mon..Fri
  if (dayOfWeek >= 1 && dayOfWeek <= 5) {
    const ymd = twNow.toISOString().slice(0, 10);
    const hm = twNow.toISOString().slice(11, 16);
    if ((hm === '17:35' || hm === '18:35') && lastAutoUpdateTriggerKey !== `${ymd}_${hm}`) {
      lastAutoUpdateTriggerKey = `${ymd}_${hm}`;
      runBackgroundUpdate();
    }
  }
}, 45000);

// Create HTTP server
const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    // API Routes
    if (pathname === '/api/bootstrap' && req.method === 'GET') {
      return sendJson(res, 200, {
        meta: DB.meta,
        isUpdatingNow,
        thermometerSummary: {
          score: DB.thermometer.score,
          zone: DB.thermometer.zone,
          zoneColor: DB.thermometer.zoneColor,
          summary: DB.thermometer.summary,
          taiexClose: DB.thermometer.taiexClose,
          taiexChangePct: DB.thermometer.taiexChangePct,
          taiexFromAthPct: DB.thermometer.taiexFromAthPct,
          dataDate: DB.thermometer.dataDate,
          version: DB.thermometer.version
        },
        securities: DB.securities
      });
    }

    if (pathname === '/api/etfs' && req.method === 'GET') {
      return sendJson(res, 200, DB.etfsPayload);
    }

    if (pathname.startsWith('/api/etf/') && pathname !== '/api/etf/compare' && req.method === 'GET') {
      const code = decodeURIComponent(pathname.slice('/api/etf/'.length)).trim().toUpperCase();
      const etf = DB.etfMap.get(code);
      if (!etf) return sendJson(res, 404, { error: `找不到 ETF 代號 ${code}` });
      const hist = await getOrFetchHistory(code);
      const inst = DB.inst20d.records[code] || null;
      const navHist = DB.navHistory[code] || [];
      return sendJson(res, 200, {
        etf,
        navHistory: navHist,
        navHistoryNote: '淨值與折溢價每日變化紀錄自本系統建置日起每日盤後累積，並標示官方盤後淨值日期。',
        institutional: inst,
        tdccDate: DB.tdcc.tdccDate,
        bars: (hist?.bars || []).slice(-260),
        splits: hist?.splits || []
      });
    }

    if (pathname === '/api/etf/compare' && req.method === 'POST') {
      const body = await readBody(req);
      const codes = [...new Set((body.codes || []).map(c => String(c).trim().toUpperCase()))].slice(0, 5);
      const etfs = codes.map(c => DB.etfMap.get(c)).filter(Boolean);
      if (etfs.length < 2) {
        return sendJson(res, 400, { error: '請至少選擇 2 檔有效 ETF 進行比較（最多 5 檔）' });
      }
      const historiesByCode = {};
      await Promise.all(etfs.map(async e => {
        historiesByCode[e.code] = await getOrFetchHistory(e.code);
      }));
      const comparison = buildEtfComparison(etfs, historiesByCode, body.period || '5y');
      return sendJson(res, 200, {
        dataDate: DB.meta.dataDate,
        etfs,
        ...comparison
      });
    }

    if (pathname === '/api/dividend-calendar' && req.method === 'GET') {
      // Include ETF dividend summaries for fill-dividend lookup & monthly cashflow builder
      const etfDivSummaries = (DB.etfsPayload.etfs || []).map(e => ({
        code: e.code,
        name: e.name,
        market: e.market,
        close: e.close,
        divFreqLabel: e.divFreqLabel,
        last12MDividend: e.last12MDividend,
        dividendYield: e.dividendYield,
        dividendHistory: (e.dividendHistory || []).slice(0, 16)
      }));
      return sendJson(res, 200, {
        ...DB.dividendCalendar,
        etfDivSummaries
      });
    }

    if (pathname === '/api/market-thermometer' && req.method === 'GET') {
      return sendJson(res, 200, DB.thermometer);
    }

    if (pathname === '/api/portfolio/xray' && req.method === 'POST') {
      const body = await readBody(req);
      const result = analyzePortfolioXRay(body.holdings || [], DB.secMap, DB.etfMap);
      return sendJson(res, 200, {
        dataDate: DB.meta.dataDate,
        ...result
      });
    }

    if (pathname === '/api/dca/simulate' && req.method === 'POST') {
      const body = await readBody(req);
      const codes = [...new Set((body.codes || []).map(c => String(c).trim().toUpperCase()))].slice(0, 3);
      if (codes.length === 0) return sendJson(res, 400, { error: '請選擇 1 至 3 檔 ETF 或個股' });
      const results = await Promise.all(codes.map(async code => {
        const hist = await getOrFetchHistory(code);
        if (!hist) return { code, error: '查無此標的歷史價格資料' };
        return simulateSingleDCA(hist, body);
      }));
      return sendJson(res, 200, {
        dataDate: DB.meta.dataDate,
        params: body,
        results,
        irrFormulaNote: '年化報酬率採內部報酬率（XIRR，資金加權年化報酬率）計算：將每月實際扣款日現金流出與期末總市值依實際天數折現求解 Σ [CF_t / (1 + IRR)^(days_t / 365.25)] = 0。',
        disclaimer: '歷史含息還原模擬僅供參考，過去績效不代表未來表現；本試算未計入個人股利綜合所得稅與二代健保補充保費。'
      });
    }

    if (pathname === '/api/advisor/simulate' && req.method === 'POST') {
      const body = await readBody(req);
      return sendJson(res, 200, runAdvisorEducationSim(body));
    }

    if (pathname === '/api/lightning-screener' && req.method === 'POST') {
      const body = await readBody(req);
      const scope = body.scope || 'all';
      const q = String(body.q || '').trim().toLowerCase();
      const sortBy = body.sortBy || 'ret5d';
      const sortDir = body.sortDir === 'asc' ? 1 : -1;
      const conditions = Array.isArray(body.conditions) ? body.conditions.slice(0, 4) : [];

      // Lazy per-dataDate cached feature computation for lightning-fast screening
      if (!globalThis.__lightningCache || globalThis.__lightningCache.dataDate !== DB.meta.dataDate) {
        const calcStreak = (dailyArr, key, sign) => {
          let cnt = 0;
          for (let i = dailyArr.length - 1; i >= 0; i--) {
            const v = Number(dailyArr[i]?.[key] || 0);
            if (sign > 0 ? v > 0 : v < 0) cnt++;
            else break;
          }
          return cnt;
        };
        const needDiskFallback = DB.securities.some(s => s.close != null && !s.screener);
        let histFileSet = new Set();
        const histMap = new Map();
        if (needDiskFallback && !DB.securities.some(s => s.screener)) {
          try { histFileSet = new Set(await fs.readdir(HIST_DIR)); } catch {}
          const toLoad = DB.securities.filter(s => histFileSet.has(`${s.code}.json`));
          const BATCH = 40;
          for (let bi = 0; bi < toLoad.length; bi += BATCH) {
            const chunk = toLoad.slice(bi, bi + BATCH);
            await Promise.all(chunk.map(async (s) => {
              try {
                const rawH = await fs.readFile(path.join(HIST_DIR, `${s.code}.json`), 'utf8');
                const parsed = JSON.parse(rawH);
                if (Array.isArray(parsed?.bars) && parsed.bars.length >= 25) {
                  histMap.set(s.code, parsed.bars);
                }
              } catch {}
            }));
          }
        }

        const map = new Map();
        for (const s of DB.securities) {
          if (s.close == null) continue;
          const feat = {
            ret5d: s.screener?.ret5d ?? s.returns?.w1 ?? null,
            ret10d: s.screener?.ret10d ?? null,
            ret15d: s.screener?.ret15d ?? null,
            ret1m: s.screener?.ret1m ?? s.returns?.m1 ?? null,
            ret3m: s.screener?.ret3m ?? s.returns?.m3 ?? null,
            bias20: (s.ma20 && s.ma20 > 0) ? round(((s.close - s.ma20) / s.ma20) * 100, 2) : null,
            rsi14: s.rsi14 ?? null,
            macdCross: s.screener?.macdCross ?? null,
            kdCross: s.screener?.kdCross ?? null,
            distHigh: s.screener?.distHigh ? { ...s.screener.distHigh } : {},
            distLow: s.screener?.distLow ? { ...s.screener.distLow } : {},
            volDiff: s.screener?.volDiff ? { ...s.screener.volDiff } : {},
            dayTradeRatio: s.dayTradeRatio ?? null,
            foreignBuyStreak: 0, foreignSellStreak: 0,
            trustBuyStreak: 0, trustSellStreak: 0,
            dealerBuyStreak: 0, dealerSellStreak: 0,
            marginIncStreak: DB.margin20d?.records?.[s.code]?.marginIncStreak ?? 0,
            marginDecStreak: DB.margin20d?.records?.[s.code]?.marginDecStreak ?? 0,
            shortIncStreak: DB.margin20d?.records?.[s.code]?.shortIncStreak ?? 0,
            shortDecStreak: DB.margin20d?.records?.[s.code]?.shortDecStreak ?? 0,
            hasHist: Boolean(s.screener)
          };

          // Institutional consecutive streaks from 20-day daily array
          const dailyInst = DB.inst20d.records?.[s.code]?.daily;
          if (Array.isArray(dailyInst) && dailyInst.length > 0) {
            feat.foreignBuyStreak = calcStreak(dailyInst, 'foreignLots', 1);
            feat.foreignSellStreak = calcStreak(dailyInst, 'foreignLots', -1);
            feat.trustBuyStreak = calcStreak(dailyInst, 'trustLots', 1);
            feat.trustSellStreak = calcStreak(dailyInst, 'trustLots', -1);
            feat.dealerBuyStreak = calcStreak(dailyInst, 'dealerLots', 1);
            feat.dealerSellStreak = calcStreak(dailyInst, 'dealerLots', -1);
          }

          // Only fall back to preloaded history bars if s.screener wasn't precomputed during daily update
          const bars = feat.hasHist ? null : histMap.get(s.code);
          if (bars) {
            feat.hasHist = true;
            const n = bars.length;
            const last = bars[n - 1];
            const pctFrom = (d) => {
              if (n <= d || !bars[n - 1 - d]?.adjClose) return null;
              return round(((last.adjClose / bars[n - 1 - d].adjClose) - 1) * 100, 2);
            };
            feat.ret5d = pctFrom(5);
            feat.ret10d = pctFrom(10);
            feat.ret15d = pctFrom(15);
            feat.ret1m = pctFrom(20);
            feat.ret3m = pctFrom(60);

            for (const w of [5, 10, 15, 20]) {
              if (n >= w) {
                let hi = -Infinity, lo = Infinity, vSum = 0;
                for (let i = n - w; i < n; i++) {
                  if (bars[i].high > hi) hi = bars[i].high;
                  if (bars[i].low < lo) lo = bars[i].low;
                  vSum += Math.round((bars[i].volume || 0) / 1000);
                }
                if (hi > 0) feat.distHigh[w] = round(((last.close - hi) / hi) * 100, 2);
                if (lo > 0) feat.distLow[w] = round(((last.close - lo) / lo) * 100, 2);
                const lastLots = Math.round((last.volume || 0) / 1000);
                feat.volDiff[w] = Math.round(lastLots - vSum / w);
              }
            }

            // MACD (12, 26, 9) cross detection on latest bar
            let emaF = null, emaS = null, dea = null;
            let prevDif = null, prevDea = null, curDif = null, curDea = null;
            const kF = 2 / 13, kS = 2 / 27, kSig = 2 / 10;
            for (let i = Math.max(0, n - 120); i < n; i++) {
              const c = bars[i].close;
              emaF = emaF == null ? c : c * kF + emaF * (1 - kF);
              emaS = emaS == null ? c : c * kS + emaS * (1 - kS);
              const dv = emaF - emaS;
              dea = dea == null ? dv : dv * kSig + dea * (1 - kSig);
              if (i === n - 2) { prevDif = dv; prevDea = dea; }
              if (i === n - 1) { curDif = dv; curDea = dea; }
            }
            if (prevDif != null && curDif != null) {
              if (prevDif <= prevDea && curDif > curDea) feat.macdCross = 'golden';
              else if (prevDif >= prevDea && curDif < curDea) feat.macdCross = 'death';
              else feat.macdCross = curDif >= curDea ? 'above' : 'below';
            }

            // KD (9, 3, 3) cross detection on latest bar
            let kVal = 50, dVal = 50, prevK = 50, prevD = 50;
            const startKd = Math.max(8, n - 90);
            for (let i = startKd; i < n; i++) {
              let hi = -Infinity, lo = Infinity;
              for (let j = i - 8; j <= i; j++) {
                if (bars[j].high > hi) hi = bars[j].high;
                if (bars[j].low < lo) lo = bars[j].low;
              }
              const rsv = hi > lo ? ((bars[i].close - lo) / (hi - lo)) * 100 : 50;
              prevK = kVal; prevD = dVal;
              kVal = (kVal * 2 + rsv) / 3;
              dVal = (dVal * 2 + kVal) / 3;
            }
            if (prevK <= prevD && kVal > dVal) feat.kdCross = 'golden';
            else if (prevK >= prevD && kVal < dVal) feat.kdCross = 'death';
            else feat.kdCross = kVal >= dVal ? 'above' : 'below';
          }

          // Fallback volume diff vs 20d avg if no history file
          if (feat.volDiff[20] == null && s.avgVol20dLots != null && s.volumeLots != null) {
            feat.volDiff[20] = Math.round(s.volumeLots - s.avgVol20dLots);
          }

          map.set(s.code, feat);
        }
        globalThis.__lightningCache = { dataDate: DB.meta.dataDate, map };
      }

      const fMap = globalThis.__lightningCache.map;
      let missingDataUsed = false;

      const evalCond = (s, f, cond) => {
        if (!cond || !cond.cat || cond.cat === 'none' || !cond.type) return true;
        const p = String(cond.param || '');
        switch (cond.type) {
          // === 1. 技術指標 ===
          case 'ma_bull': {
            const periods = (p || '5_20_60').split('_').map(Number).filter(Boolean);
            const vals = periods.map(x => s[`ma${x}`]);
            if (vals.some(v => v == null || v <= 0)) return false;
            if (!(s.close > vals[0])) return false;
            for (let i = 0; i < vals.length - 1; i++) if (!(vals[i] > vals[i + 1])) return false;
            return true;
          }
          case 'macd_cross':
            return f.macdCross === p;
          case 'kd_cross':
            return f.kdCross === p;
          case 'rsi_zone':
            if (f.rsi14 == null) return false;
            if (p === 'overbought70') return f.rsi14 >= 70;
            if (p === 'overbought80') return f.rsi14 >= 80;
            if (p === 'oversold30') return f.rsi14 <= 30;
            if (p === 'oversold20') return f.rsi14 <= 20;
            return false;
          case 'bias20':
            if (f.bias20 == null) return false;
            if (p === 'gt5') return f.bias20 > 5;
            if (p === 'gt10') return f.bias20 > 10;
            if (p === 'lt-5') return f.bias20 < -5;
            if (p === 'lt-10') return f.bias20 < -10;
            return false;
          // === 2. 價量指標 ===
          case 'close_gt_ma': {
            const ma = s[`ma${Number(p) || 5}`];
            return ma != null && s.close > ma;
          }
          case 'close_lt_ma': {
            const ma = s[`ma${Number(p) || 5}`];
            return ma != null && s.close < ma;
          }
          case 'ret_pos': {
            const k = p === '5' ? 'ret5d' : p === '10' ? 'ret10d' : p === '15' ? 'ret15d' : 'ret1m';
            return f[k] != null && f[k] > 0;
          }
          case 'ret_neg': {
            const k = p === '5' ? 'ret5d' : p === '10' ? 'ret10d' : p === '15' ? 'ret15d' : 'ret1m';
            return f[k] != null && f[k] < 0;
          }
          case 'near_high': {
            const dh = f.distHigh[Number(p) || 20];
            return dh != null && dh >= -3;
          }
          case 'near_low': {
            const dl = f.distLow[Number(p) || 20];
            return dl != null && dl <= 3;
          }
          case 'vol_inc': {
            const vd = f.volDiff[Number(p) || 20];
            return vd != null && vd > 0;
          }
          case 'vol_dec': {
            const vd = f.volDiff[Number(p) || 20];
            return vd != null && vd < 0;
          }
          case 'day_trade_gt':
            return f.dayTradeRatio != null && f.dayTradeRatio > (Number(p) || 20);
          // === 3. 籌碼指標 ===
          case 'foreign_buy': return f.foreignBuyStreak >= (Number(p) || 5);
          case 'foreign_sell': return f.foreignSellStreak >= (Number(p) || 5);
          case 'trust_buy': return f.trustBuyStreak >= (Number(p) || 5);
          case 'trust_sell': return f.trustSellStreak >= (Number(p) || 5);
          case 'dealer_buy': return f.dealerBuyStreak >= (Number(p) || 5);
          case 'dealer_sell': return f.dealerSellStreak >= (Number(p) || 5);
          case 'margin_inc': return f.marginIncStreak >= (Number(p) || 5);
          case 'margin_dec': return f.marginDecStreak >= (Number(p) || 5);
          case 'short_inc': return f.shortIncStreak >= (Number(p) || 5);
          case 'short_dec': return f.shortDecStreak >= (Number(p) || 5);
          default:
            return true;
        }
      };

      const matched = [];
      for (const s of DB.securities) {
        if (s.close == null) continue;
        if (scope === 'listed' && s.market !== '上市') continue;
        if (scope === 'otc' && s.market !== '上櫃') continue;
        if (scope === 'etf' && !s.isEtf) continue;
        if (scope === 'stock' && s.isEtf) continue;
        if (q && !s.code.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) continue;
        const f = fMap.get(s.code);
        if (!f) continue;

        let ok = true;
        for (const c of conditions) {
          if (!evalCond(s, f, c)) { ok = false; break; }
        }
        if (!ok) continue;

        const strengthPct = (s.ma5 && s.ma60 && s.ma60 > 0) ? round(((s.ma5 - s.ma60) / s.ma60) * 100, 2) : null;
        matched.push({
          code: s.code,
          name: s.name,
          market: s.market,
          isEtf: s.isEtf,
          close: s.close,
          changePct: s.changePct,
          ret5d: f.ret5d,
          ret15d: f.ret15d,
          ret1m: f.ret1m,
          ret3m: f.ret3m,
          dayTradeRatio: f.dayTradeRatio,
          volumeLots: s.volumeLots,
          strengthPct,
          rsi14: f.rsi14,
          foreignStreak: f.foreignBuyStreak > 0 ? f.foreignBuyStreak : -f.foreignSellStreak,
          trustStreak: f.trustBuyStreak > 0 ? f.trustBuyStreak : -f.trustSellStreak,
          dealerStreak: f.dealerBuyStreak > 0 ? f.dealerBuyStreak : -f.dealerSellStreak
        });
      }

      const getSortVal = (row) => {
        if (sortBy === 'code') return row.code;
        if (sortBy === 'volume') return row.volumeLots ?? -1e18;
        return row[sortBy] ?? -1e18;
      };
      matched.sort((a, b) => {
        if (sortBy === 'code') return a.code.localeCompare(b.code) * sortDir;
        return (getSortVal(b) - getSortVal(a)) * (sortDir === -1 ? 1 : -1);
      });

      return sendJson(res, 200, {
        dataDate: DB.meta.dataDate,
        totalMatched: matched.length,
        missingDataUsed,
        items: matched.slice(0, 300),
        note: '資料來源：證交所與櫃買中心每日盤後收盤行情、三大法人日報、現股當沖統計（TWTB4U／TPEx）及融資融券餘額（MI_MARGN／TPEx）。部分無開放當沖或信用交易之標的會顯示「無資料」；結果僅供研究參考，非投資買賣建議。'
      });
    }

    if (pathname === '/api/ma-screener' && req.method === 'GET') {
      const combo = urlObj.searchParams.get('combo') || '5_20_60';
      const scope = urlObj.searchParams.get('scope') || 'all'; // all | listed | otc | etf | stock
      const priceAboveShortest = urlObj.searchParams.get('aboveShortest') !== 'false';
      const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
      const sortBy = urlObj.searchParams.get('sortBy') || 'strength';

      const periods = combo.split('_').map(Number).filter(n => [5, 10, 20, 60, 120].includes(n));
      if (periods.length < 2) return sendJson(res, 400, { error: '無效的均線組合' });

      const matched = [];
      for (const s of DB.securities) {
        if (s.close == null) continue;
        if (scope === 'listed' && s.market !== '上市') continue;
        if (scope === 'otc' && s.market !== '上櫃') continue;
        if (scope === 'etf' && !s.isEtf) continue;
        if (scope === 'stock' && s.isEtf) continue;
        if (q && !s.code.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) continue;

        const maVals = periods.map(p => s[`ma${p}`]);
        if (maVals.some(v => v == null || v <= 0)) continue;

        if (priceAboveShortest && !(s.close > maVals[0])) continue;

        let isBullAligned = true;
        for (let i = 0; i < maVals.length - 1; i++) {
          if (!(maVals[i] > maVals[i + 1])) {
            isBullAligned = false;
            break;
          }
        }
        if (!isBullAligned) continue;

        // Alignment strength = spread % between shortest MA and longest MA
        const strengthPct = round(((maVals[0] - maVals[maVals.length - 1]) / maVals[maVals.length - 1]) * 100, 2);
        matched.push({
          code: s.code,
          name: s.name,
          market: s.market,
          isEtf: s.isEtf,
          industry: s.industry,
          close: s.close,
          changePct: s.changePct,
          volumeLots: s.volumeLots,
          ma5: s.ma5,
          ma10: s.ma10,
          ma20: s.ma20,
          ma60: s.ma60,
          ma120: s.ma120,
          strengthPct
        });
      }

      matched.sort((a, b) => {
        if (sortBy === 'changePct') return (b.changePct || 0) - (a.changePct || 0);
        if (sortBy === 'volume') return (b.volumeLots || 0) - (a.volumeLots || 0);
        if (sortBy === 'code') return a.code.localeCompare(b.code);
        return (b.strengthPct || 0) - (a.strengthPct || 0);
      });

      return sendJson(res, 200, {
        dataDate: DB.meta.dataDate,
        combo,
        periods,
        totalMatched: matched.length,
        items: matched.slice(0, 300),
        note: '資料來源：證交所＋櫃買中心每日盤後收盤行情（未還原除權息收盤價計算均線）。篩選結果僅供技術面均線排列狀態觀察，非投資買賣建議。'
      });
    }

    if (pathname === '/api/institutional-ranking' && req.method === 'GET') {
      const investor = urlObj.searchParams.get('investor') || 'foreign'; // foreign | trust | dealer | total
      const days = Number(urlObj.searchParams.get('days')) || 1; // 1 | 5 | 20
      const includeEtf = urlObj.searchParams.get('includeEtf') === 'true';

      const periodKey = days === 20 ? 'd20' : (days === 5 ? 'd5' : 'd1');
      const fieldMap = {
        foreign: 'foreignLots',
        trust: 'trustLots',
        dealer: 'dealerLots',
        total: 'totalLots'
      };
      const lotField = fieldMap[investor] || 'foreignLots';

      const rows = [];
      for (const [code, rec] of Object.entries(DB.inst20d.records)) {
        const sec = DB.secMap.get(code);
        if (!sec || sec.close == null) continue;
        if (!includeEtf && sec.isEtf) continue;
        const pObj = rec[periodKey];
        if (!pObj) continue;
        const netLots = pObj[lotField] || 0;
        if (netLots === 0) continue;
        // Estimated amount in Million TWD (張數 * 1000 股 * 最新收盤價 / 1e8 = 億元)
        const estAmountBillion = round((netLots * 1000 * sec.close) / 1e8, 2);
        rows.push({
          code: sec.code,
          name: sec.name,
          market: sec.market,
          isEtf: sec.isEtf,
          close: sec.close,
          change: sec.change,
          changePct: sec.changePct,
          netLots,
          estAmountBillion
        });
      }

      const topBuy = rows
        .filter(r => r.netLots > 0)
        .sort((a, b) => b.netLots - a.netLots)
        .slice(0, 30)
        .map((r, i) => ({ rank: i + 1, ...r }));

      const topSell = rows
        .filter(r => r.netLots < 0)
        .sort((a, b) => a.netLots - b.netLots)
        .slice(0, 30)
        .map((r, i) => ({ rank: i + 1, ...r }));

      return sendJson(res, 200, {
        dataDate: DB.inst20d.dataDate || DB.meta.dataDate,
        datesIncluded: (DB.inst20d.dates || []).slice(-days),
        investor,
        days,
        includeEtf,
        source: '臺灣證券交易所三大法人買賣超日報 (T86) ＋ 證券櫃檯買賣中心三大法人買賣明細（盤後資料）',
        disclaimer: '估算金額以買賣超股數 × 最新收盤價概算；排行僅供籌碼統計參考、非投資建議，亦不預測股價漲跌。',
        topBuy,
        topSell
      });
    }

    if (pathname === '/api/stock/compare' && req.method === 'POST') {
      const body = await readBody(req);
      const codeA = String(body.codeA || '2330').trim().toUpperCase();
      const codeB = String(body.codeB || '0050').trim().toUpperCase();
      const period = body.period || '1y';
      const [secA, secB, histA, histB] = await Promise.all([
        Promise.resolve(DB.secMap.get(codeA)),
        Promise.resolve(DB.secMap.get(codeB)),
        getOrFetchHistory(codeA),
        getOrFetchHistory(codeB)
      ]);
      if (!secA || !secB || !histA || !histB) {
        return sendJson(res, 404, { error: '找不到對比標的之歷史價格資料' });
      }

      const daysMap = { '3m': 92, '6m': 183, '1y': 366, '3y': 1096, '5y': 1826 };
      const lookback = daysMap[period] || 366;
      const endDt = histA.bars.at(-1)?.date || DB.meta.dataDate;
      let startDt = new Date(new Date(endDt + 'T00:00:00Z').getTime() - lookback * 86400000).toISOString().slice(0, 10);
      if (histA.bars[0].date > startDt) startDt = histA.bars[0].date;
      if (histB.bars[0].date > startDt) startDt = histB.bars[0].date;

      const barsA = histA.bars.filter(b => b.date >= startDt);
      const barsB = histB.bars.filter(b => b.date >= startDt);
      const mapB = new Map(barsB.map(b => [b.date, b]));
      const baseA = barsA[0]?.adjClose || 1;
      const baseB = barsB[0]?.adjClose || 1;

      const series = [];
      const retsA = [], retsB = [];
      let prevA = null, prevB = null;
      for (const bA of barsA) {
        const bB = mapB.get(bA.date);
        if (!bB) continue;
        series.push({
          date: bA.date,
          normA: round((bA.adjClose / baseA) * 100, 2),
          normB: round((bB.adjClose / baseB) * 100, 2)
        });
        if (prevA && prevB && prevA > 0 && prevB > 0) {
          retsA.push((bA.adjClose / prevA) - 1);
          retsB.push((bB.adjClose / prevB) - 1);
        }
        prevA = bA.adjClose;
        prevB = bB.adjClose;
      }

      // Daily return correlation
      let correlation = null;
      if (retsA.length >= 15) {
        const mA = retsA.reduce((s, v) => s + v, 0) / retsA.length;
        const mB = retsB.reduce((s, v) => s + v, 0) / retsB.length;
        let num = 0, dA = 0, dB = 0;
        for (let i = 0; i < retsA.length; i++) {
          num += (retsA[i] - mA) * (retsB[i] - mB);
          dA += (retsA[i] - mA) ** 2;
          dB += (retsB[i] - mB) ** 2;
        }
        if (dA > 0 && dB > 0) correlation = round(num / Math.sqrt(dA * dB), 2);
      }

      return sendJson(res, 200, {
        dataDate: DB.meta.dataDate,
        startDate: startDt,
        endDate: series.at(-1)?.date || endDt,
        correlation,
        note: '雙股對比走勢與各期報酬率統一採用「配息再投入＋分割還原」之含息還原口徑（共同起點 = 100）。',
        stockA: { ...secA, returns: computeTotalReturns(histA.bars), ...computeRiskAndMA(histA.bars) },
        stockB: { ...secB, returns: computeTotalReturns(histB.bars), ...computeRiskAndMA(histB.bars) },
        series
      });
    }

    if (pathname === '/api/stock/backtest' && req.method === 'POST') {
      const body = await readBody(req);
      const code = String(body.code || '2330').trim().toUpperCase();
      const hist = await getOrFetchHistory(code);
      if (!hist) return sendJson(res, 404, { error: `找不到 ${code} 的歷史日線資料` });
      const bt = runMaBacktest(hist.bars, body);
      return sendJson(res, 200, { code, name: hist.name, dataDate: DB.meta.dataDate, backtest: bt });
    }

    if (pathname.startsWith('/api/kline/') && req.method === 'GET') {
      const code = decodeURIComponent(pathname.slice('/api/kline/'.length)).trim().toUpperCase();
      const tfRaw = urlObj.searchParams.get('tf') || '1d';
      const allowedTf = new Set(['15m', '30m', '60m', '1d', '1w', '1M']);
      const tf = allowedTf.has(tfRaw) ? tfRaw : '1d';
      const sec = DB.secMap.get(code);
      if (!sec) return sendJson(res, 404, { error: `找不到代號「${code}」` });

      let sourceBars = [];
      let notice = null;
      if (tf === '15m' || tf === '30m' || tf === '60m') {
        const resIntraday = await fetchIntradayBars(sec, tf);
        sourceBars = resIntraday.bars || [];
        notice = resIntraday.notice;
        if (sourceBars.length === 0) {
          const hist = await getOrFetchHistory(code);
          sourceBars = hist?.bars || [];
          notice = `目前無法取得 ${sec.code} 的 ${tf} 分 K 資料，已暫時顯示日 K 線。`;
        }
      } else {
        const hist = await getOrFetchHistory(code);
        const dailyBars = hist?.bars || [];
        sourceBars = (tf === '1w' || tf === '1M') ? aggregateBars(dailyBars, tf) : dailyBars;
      }

      const tech = computeTechnicalSeries(sourceBars, 2600);
      return sendJson(res, 200, {
        code: sec.code,
        name: sec.name,
        timeframe: tf,
        dataDate: sec.dataDate || DB.meta.dataDate,
        notice,
        series: tech.series
      });
    }

    if (pathname.startsWith('/api/stock/') && req.method === 'GET') {
      const code = decodeURIComponent(pathname.slice('/api/stock/'.length)).trim().toUpperCase();
      const sec = DB.secMap.get(code);
      if (!sec) return sendJson(res, 404, { error: `查無代號「${code}」的上市櫃股票或 ETF` });

      const finmindToken = req.headers['x-finmind-token'] || '';
      const [hist, fund, news] = await Promise.all([
        getOrFetchHistory(code),
        getOrFetchFundamentals(code, finmindToken),
        fetchStockNews(code, sec.name)
      ]);

      const bars = hist?.bars || [];
      const fullReturns = bars.length >= 2 ? computeTotalReturns(bars) : (sec.returns || {});
      const riskMa = bars.length >= 5 ? computeRiskAndMA(bars) : {};
      const tech = computeTechnicalSeries(bars);
      const latestTechBar = tech.series[tech.series.length - 1] || {};
      const inst = DB.inst20d.records[code] || null;
      const tdcc = DB.tdcc.records[code] || null;
      const etfDetail = sec.isEtf ? (DB.etfMap.get(code) || null) : null;

      // Sync multi-year returns back to memory if newly fetched 10Y history
      sec.returns = { ...sec.returns, ...fullReturns };

      const aiEval = evaluateTransparentRules(sec, fund, inst, tdcc, latestTechBar);
      const backtestDefault = bars.length >= 30 ? runMaBacktest(bars, { shortPeriod: 5, longPeriod: 20, years: 3 }) : null;
      const industryData = buildIndustryChainAndPeers(sec);

      return sendJson(res, 200, {
        security: {
          ...sec,
          returns: fullReturns,
          maxDrawdown3Y: riskMa.maxDrawdown3Y ?? null,
          maxDrawdownAll: riskMa.maxDrawdownAll ?? null,
          etfNav: etfDetail?.nav ?? null,
          etfPremiumDiscountPct: etfDetail?.premiumDiscountPct ?? null,
          etfManagementFee: etfDetail?.managementFee ?? null,
          etfBenchmark: etfDetail?.benchmark ?? null
        },
        dataDate: sec.dataDate || DB.meta.dataDate,
        tdccDate: DB.tdcc.tdccDate,
        technical: {
          latest: latestTechBar,
          series: tech.series,
          volumeProfile: tech.volumeProfile,
          volatilityCone: tech.volatilityCone
        },
        institutional: inst,
        tdcc,
        fundamentals: fund,
        aiEval,
        backtest: backtestDefault,
        industryData,
        news,
        splits: hist?.splits || [],
        dividends: (etfDetail?.dividendHistory || hist?.dividends || []).slice(0, 20)
      });
    }

    if (pathname === '/api/admin/trigger-update' && req.method === 'POST') {
      const started = runBackgroundUpdate();
      return sendJson(res, 200, { started, isUpdatingNow });
    }

    // Serve static frontend files from PUBLIC_DIR (SPA fallback to index.html)
    let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    try {
      const stat = await fs.stat(filePath);
      if (stat.isDirectory()) filePath = path.join(filePath, 'index.html');
      const content = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache'
      });
      return res.end(content);
    } catch {
      // SPA Fallback
      try {
        const indexHtml = await fs.readFile(path.join(PUBLIC_DIR, 'index.html'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(indexHtml);
      } catch {
        res.writeHead(404);
        return res.end('Not Found');
      }
    }
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

import os from 'node:os';

await loadDatabase();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`股海萬事通 v1.5.2 Server running:`);
  console.log(`  - 電腦本機開啟: http://127.0.0.1:${PORT}`);
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of (addrs || [])) {
      if (a.family === 'IPv4' && !a.internal) {
        console.log(`  - 手機同 Wi-Fi 開啟: http://${a.address}:${PORT}`);
      }
    }
  }
});
