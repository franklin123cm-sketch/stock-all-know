import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchIsinMaster, fetchSitcaAnnualExpenseRatios, fetchText, fetchJson } from './lib/sitca_and_isin.mjs';
import { classifyEtfTags, ETF_CATEGORY_GROUPS, normalizeIssuerShort } from './lib/etf_classifier.mjs';
import {
  round,
  calcSMA,
  calcRSI,
  parseYahooChart,
  computeTotalReturns,
  computeRiskAndMA,
  linearMap,
  clampScore,
  getThermometerZone
} from './lib/quant_metrics.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const HIST_DIR = path.join(DATA_DIR, 'history');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Convert ROC date ("1151218", "115/12/18", "116年01月07日") or "20261218" / "2026/12/18" to "YYYY-MM-DD"
function toIsoDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = s.match(/^(\d{2,3})[年\/\-](\d{1,2})[月\/\-](\d{1,2})/);
  if (m && Number(m[1]) < 1900) {
    const y = Number(m[1]) + 1911;
    return `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  m = s.match(/^(\d{3})(\d{2})(\d{2})$/);
  if (m) {
    const y = Number(m[1]) + 1911;
    return `${y}-${m[2]}-${m[3]}`;
  }
  m = s.match(/^(\d{4})[\/\-]?(\d{2})[\/\-]?(\d{2})/);
  if (m) {
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return null;
}

function parseNum(v) {
  if (v == null) return null;
  const clean = String(v).replace(/,/g, '').replace(/%/g, '').replace(/\+/g, '').trim();
  if (!clean || clean === '-' || clean === '--' || clean === '---' || clean === 'N/A') return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const cur = idx++;
      if (cur >= items.length) break;
      try {
        results[cur] = await worker(items[cur], cur);
      } catch (e) {
        results[cur] = null;
      }
    }
  });
  await Promise.all(runners);
  return results;
}

// Foreign stock industry fallback dictionary for overseas ETFs
const OVERSEAS_INDUSTRY_HINTS = [
  { re: /(NVDA|NVIDIA|AMD|AVGO|BROADCOM|TSM|ASML|QCOM|INTC|MU|AMAT|LRCX|KLAC|ARM|MRVL|TXN|ADI|輝達|超微|博通|艾司摩爾|高通|美光|應材)/i, ind: '半導體業' },
  { re: /(AAPL|APPLE|MSFT|MICROSOFT|GOOG|ALPHABET|META|ORCL|CRM|ADBE|NOW|PLTR|PANW|CRWD|蘋果|微軟|谷歌|甲骨文)/i, ind: '科技與軟體服務' },
  { re: /(AMZN|AMAZON|TSLA|TESLA|COST|WMT|HD|MCD|NKE|SBUX|亞馬遜|特斯拉)/i, ind: '消費與電商電動車' },
  { re: /(LLY|UNH|JNJ|ABBV|MRK|TMO|ABT|NVO|PFE|AMGN|禮來|聯合健康|嬌生|默克)/i, ind: '醫療生技' },
  { re: /(BRK|JPM|V|MA|BAC|WFC|GS|MS|AXP|BLK|波克夏|摩根|萬事達|威士)/i, ind: '金融保險' },
  { re: /(US9128|TREASURY|GOVT|美國政府|公債|國庫)/i, ind: '政府公債' },
  { re: /(CORP|BOND|NOTE|公司債|金融債|電信債)/i, ind: '公司與金融債券' },
  { re: /(XOM|CVX|NEE|CEG|VST|GEV|DUK|SO|電力|能源)/i, ind: '能源與電力基建' },
  { re: /(LMT|RTX|BA|NOC|GD|航太|國防)/i, ind: '航太與國防' }
];

function inferHoldingIndustry(holdingCode, holdingName, secMap) {
  const cleanCode = String(holdingCode || '').replace(/\.(TW|TWO)$/i, '').trim();
  if (secMap.has(cleanCode)) {
    return secMap.get(cleanCode).industry || '台股成分';
  }
  const combined = `${cleanCode} ${holdingName || ''}`;
  for (const h of OVERSEAS_INDUSTRY_HINTS) {
    if (h.re.test(combined)) return h.ind;
  }
  if (/^\d{4}$/.test(cleanCode)) return '台股成分';
  if (/^US\d/i.test(cleanCode) || /%\s*\d{4}/.test(combined)) return '固定收益債券';
  return '海外/其他成分';
}

let yfHostToggle = 0;
async function fetchYahooChart(yahooSym, range = '1y') {
  const host = (yfHostToggle++ % 2 === 0) ? 'query1.finance.yahoo.com' : 'query2.finance.yahoo.com';
  const url = `https://${host}/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=${range}&interval=1d&events=div%2Csplit`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const json = await fetchJson(url, { timeout: 15000 });
      const res = json?.chart?.result?.[0];
      if (res) return parseYahooChart(res);
    } catch {
      if (attempt === 0) await sleep(250);
    }
  }
  return null;
}

function extractYahooRootApp(html) {
  const marker = 'root.App.main = ';
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const endIdx = html.indexOf(';\n}(this));', idx);
  if (endIdx === -1) return null;
  const raw = html.slice(idx + marker.length, endIdx).replace(/:\s*undefined\b/g, ':null');
  return JSON.parse(raw);
}

async function fetchTwseDailyQuotesPrimary() {
  try {
    const json = await fetchJson('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?response=json&type=ALLBUT0999', { timeout: 20000 });
    const tbl = (json?.tables || []).find(t => String(t?.title || '').includes('每日收盤行情') && Array.isArray(t?.data) && t.data.length > 100);
    if (json?.stat === 'OK' && tbl && /^\d{8}$/.test(String(json.date || ''))) {
      const ds = String(json.date);
      const iso = `${ds.slice(0, 4)}-${ds.slice(4, 6)}-${ds.slice(6, 8)}`;
      const rows = tbl.data.map(r => {
        const signRaw = String(r[9] || '');
        const isNeg = signRaw.includes('-') || signRaw.toLowerCase().includes('green');
        const mag = String(r[10] || '').replace(/,/g, '').trim();
        const chg = mag && !Number.isNaN(Number(mag)) ? (isNeg ? `-${mag}` : mag) : '0';
        return {
          Date: iso,
          Code: String(r[0] || '').trim(),
          Name: String(r[1] || '').trim(),
          TradeVolume: r[2],
          Transaction: r[3],
          TradeValue: r[4],
          OpeningPrice: r[5],
          HighestPrice: r[6],
          LowestPrice: r[7],
          ClosingPrice: r[8],
          Change: chg
        };
      }).filter(x => x.Code);
      if (rows.length > 100) {
        console.log(`  -> 使用證交所主站 MI_INDEX 收盤表（日期: ${iso}，共 ${rows.length} 檔）`);
        return rows;
      }
    }
  } catch (e) {
    console.warn('  [Warn] TWSE_MI_INDEX 失敗，改用 OpenAPI 備援:', e.message);
  }
  return fetchJson('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', { timeout: 20000 }).catch(e => {
    console.warn('  [Warn] TWSE_STOCK_DAY_ALL:', e.message);
    return [];
  });
}

async function main() {
  const startedAt = Date.now();
  console.log('=== 股海萬事通 v1.5.2 盤後資料建置與自動更新引擎啟動 ===');
  await fs.mkdir(HIST_DIR, { recursive: true });

  // 1. Fetch ISIN master + TWSE/TPEx daily quotes + PE/PB/Yield + all_etf.txt + TDCC (with resilient cloud fallbacks if overseas runner IP hits geo-timeout on specific gov endpoints)
  console.log('[1/8] 抓取證交所/櫃買 ISIN 掛牌主檔、當日收盤行情、本益比殖利率、ETF 淨值與集保股權分散表...');
  let prevSecurities = [];
  try {
    prevSecurities = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'securities.json'), 'utf-8'));
  } catch {}

  const [
    isinMapFetched,
    sitcaMap,
    twseQuotes,
    twseBwibbu,
    tpexQuotes,
    tpexPe,
    allEtfNavRaw,
    tdccCsv
  ] = await Promise.all([
    fetchIsinMaster().catch(e => { console.warn('  [Warn] ISIN fallback to cached master:', e.message); return new Map(); }),
    fetchSitcaAnnualExpenseRatios().catch(() => new Map()),
    fetchTwseDailyQuotesPrimary(),
    fetchJson('https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL', { timeout: 20000 }).catch(() => []),
    fetchJson('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes', { timeout: 20000 }).catch(e => { console.warn('  [Warn] TPEX_QUOTES:', e.message); return []; }),
    fetchJson('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis', { timeout: 20000 }).catch(() => []),
    fetchJson('https://mis.twse.com.tw/stock/data/all_etf.txt', { timeout: 20000 }).catch(() => ({})),
    fetchText('https://opendata.tdcc.com.tw/getOD.ashx?id=1-5', 'utf-8', { timeout: 25000 }).catch(() => '')
  ]);

  const isinMap = isinMapFetched.size > 0 ? isinMapFetched : new Map(prevSecurities.map(s => [s.code, {
    code: s.code,
    name: s.name,
    market: s.market,
    section: s.section || (s.isEtf ? 'ETF' : '股票'),
    isEtf: Boolean(s.isEtf),
    listingDate: s.listingDate,
    industry: s.industry
  }]));
  const prevSecByCode = new Map(prevSecurities.map(s => [s.code, s]));

  console.log(`  -> ISIN 總筆數: ${isinMap.size}, SITCA 匹配表筆數: ${sitcaMap.size}`);

  // Determine latest trading date from TWSE quotes
  let latestDataDate = toIsoDate(twseQuotes?.[0]?.Date) || toIsoDate(tpexQuotes?.[0]?.Date) || new Date().toISOString().slice(0, 10);
  console.log(`  -> 最新盤後資料交易日: ${latestDataDate}`);

  // Build unified security map
  const secMap = new Map();
  for (const [code, info] of isinMap.entries()) {
    // Exclude ETNs (020xxx) if any slipped in
    if (info.section === 'ETN' || /^020\d{3}/.test(code)) continue;
    const prevS = prevSecByCode.get(code);
    secMap.set(code, {
      code,
      name: info.name,
      market: info.market, // 上市 or 上櫃
      isEtf: info.isEtf,
      section: info.section,
      industry: info.industry,
      listingDate: info.listingDate || null,
      yahooSym: `${code}.${info.market === '上市' ? 'TW' : 'TWO'}`,
      dataDate: latestDataDate,
      open: null,
      high: null,
      low: null,
      close: null,
      change: null,
      changePct: null,
      volumeShares: 0,
      volumeLots: 0,
      tradeValue: 0,
      pe: prevS?.pe ?? null,
      pb: prevS?.pb ?? null,
      dividendYield: prevS?.dividendYield ?? null
    });
  }

  // Merge TWSE daily quotes
  for (const row of (twseQuotes || [])) {
    const code = String(row.Code || '').trim();
    if (!code) continue;
    // Only include securities in ISIN or genuine 00xxxx ETFs
    if (!secMap.has(code)) {
      if (/^00\d{2,4}[A-Z]?$/.test(code)) {
        secMap.set(code, {
          code,
          name: String(row.Name || '').trim(),
          market: '上市',
          isEtf: true,
          section: 'ETF',
          industry: 'ETF',
          listingDate: latestDataDate,
          yahooSym: `${code}.TW`,
          dataDate: toIsoDate(row.Date) || latestDataDate
        });
      } else {
        continue;
      }
    }
    const s = secMap.get(code);
    if (row.Name) s.name = String(row.Name).trim();
    s.open = parseNum(row.OpeningPrice);
    s.high = parseNum(row.HighestPrice);
    s.low = parseNum(row.LowestPrice);
    s.close = parseNum(row.ClosingPrice);
    s.change = parseNum(row.Change);
    if (s.close != null && s.change != null && (s.close - s.change) > 0) {
      s.changePct = round((s.change / (s.close - s.change)) * 100, 2);
    }
    s.volumeShares = parseNum(row.TradeVolume) || 0;
    s.volumeLots = Math.round(s.volumeShares / 1000);
    s.tradeValue = parseNum(row.TradeValue) || 0;
    s.dataDate = toIsoDate(row.Date) || latestDataDate;
  }

  // Merge TPEx daily quotes
  for (const row of (tpexQuotes || [])) {
    const code = String(row.SecuritiesCompanyCode || '').trim();
    if (!code) continue;
    if (!secMap.has(code)) {
      if (/^00\d{2,4}[A-Z]?$/.test(code)) {
        secMap.set(code, {
          code,
          name: String(row.CompanyName || '').trim(),
          market: '上櫃',
          isEtf: true,
          section: 'ETF',
          industry: 'ETF',
          listingDate: latestDataDate,
          yahooSym: `${code}.TWO`,
          dataDate: toIsoDate(row.Date) || latestDataDate
        });
      } else {
        continue;
      }
    }
    const s = secMap.get(code);
    if (row.CompanyName) s.name = String(row.CompanyName).trim();
    s.open = parseNum(row.Open);
    s.high = parseNum(row.High);
    s.low = parseNum(row.Low);
    s.close = parseNum(row.Close);
    s.change = parseNum(row.Change);
    if (s.close != null && s.change != null && (s.close - s.change) > 0) {
      s.changePct = round((s.change / (s.close - s.change)) * 100, 2);
    }
    s.volumeShares = parseNum(row.TradingShares) || 0;
    s.volumeLots = Math.round(s.volumeShares / 1000);
    s.tradeValue = parseNum(row.TransactionAmount) || 0;
    s.dataDate = toIsoDate(row.Date) || latestDataDate;
  }

  // Merge TWSE & TPEx PE / PB / DividendYield (Stocks only; v1.5.2: ETFs do NOT have PE -> null, displayed as "—")
  for (const row of (twseBwibbu || [])) {
    const s = secMap.get(String(row.Code || '').trim());
    if (!s || s.isEtf) continue;
    s.pe = parseNum(row.PEratio);
    s.pb = parseNum(row.PBratio);
    s.dividendYield = parseNum(row.DividendYield);
  }
  for (const row of (tpexPe || [])) {
    const s = secMap.get(String(row.SecuritiesCompanyCode || '').trim());
    if (!s || s.isEtf) continue;
    s.pe = parseNum(row.PriceEarningRatio);
    s.pb = parseNum(row.PriceBookRatio);
    s.dividendYield = parseNum(row.YieldRatio);
  }

  // Parse all_etf.txt (official NAV, market price, premium/discount %, issued units)
  const navMap = new Map();
  for (const grp of (allEtfNavRaw?.a1 || [])) {
    for (const item of (grp.msgArray || [])) {
      const code = String(item.a || '').trim();
      if (!code || /^020\d{3}/.test(code)) continue; // skip ETNs
      const units = parseNum(item.c);
      const mktPrice = parseNum(item.e);
      const nav = parseNum(item.f);
      const premPct = parseNum(item.g);
      const prevNav = parseNum(item.h);
      const navDate = toIsoDate(item.i) || latestDataDate;
      const aumBillion = (units && nav) ? round((units * nav) / 1e8, 2) : null;
      navMap.set(code, {
        code,
        fullNameFromMis: String(item.b || '').trim(),
        issuedUnits: units,
        marketPrice: mktPrice,
        nav,
        prevNav,
        navChange: (nav != null && prevNav != null && prevNav > 0) ? round(nav - prevNav, 4) : null,
        navChangePct: (nav != null && prevNav != null && prevNav > 0) ? round(((nav - prevNav) / prevNav) * 100, 2) : null,
        premiumDiscountPct: premPct,
        aumBillion,
        navDate
      });
      if (secMap.has(code)) {
        const s = secMap.get(code);
        s.isEtf = true;
        if (s.close == null && mktPrice != null && mktPrice > 0) s.close = mktPrice;
      }
    }
  }

  // Parse TDCC Shareholding Distribution CSV
  const tdccMap = new Map();
  let tdccDate = latestDataDate;
  if (tdccCsv && tdccCsv.length > 1000) {
    const lines = tdccCsv.split(/\r?\n/);
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = line.split(',');
      if (cols.length < 6) continue;
      const dt = toIsoDate(cols[0]);
      if (dt) tdccDate = dt;
      const code = cols[1].trim();
      const level = Number(cols[2]);
      const holders = Number(cols[3]) || 0;
      const shares = Number(cols[4]) || 0;
      const pct = Number(cols[5]) || 0;

      let rec = tdccMap.get(code);
      if (!rec) {
        rec = { date: tdccDate, totalHolders: 0, big1000Holders: 0, big1000Shares: 0, big1000Pct: 0, retailUnder10Holders: 0, retailUnder10Pct: 0, mid100To1000Pct: 0 };
        tdccMap.set(code, rec);
      }
      if (level >= 1 && level <= 9) {
        rec.retailUnder10Holders += holders;
        rec.retailUnder10Pct = round(rec.retailUnder10Pct + pct, 2);
      } else if (level >= 12 && level <= 14) {
        rec.mid100To1000Pct = round(rec.mid100To1000Pct + pct, 2);
      } else if (level === 15) {
        rec.big1000Holders = holders;
        rec.big1000Shares = shares;
        rec.big1000Pct = round(pct, 2);
      } else if (level === 17) {
        rec.totalHolders = holders;
      }
    }
    console.log(`  -> 集保千張大戶資料解析完成 (${tdccDate}): 共 ${tdccMap.size} 檔`);
  }

  if (tdccMap.size === 0) {
    try {
      const prevTdcc = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'tdcc_holdings.json'), 'utf-8'));
      if (prevTdcc?.tdccDate) tdccDate = prevTdcc.tdccDate;
      for (const [k, v] of Object.entries(prevTdcc?.records || {})) tdccMap.set(k, v);
      console.log(`  -> 沿用既有集保快取 (${tdccDate}): 共 ${tdccMap.size} 檔`);
    } catch {}
  }

  // 2. Fetch Benchmark Indices (^TWII, ^TWOII, ^VIX, ^IRX) to get exact last 20 trading dates + Market Thermometer series
  console.log('[2/8] 抓取加權指數(^TWII)、櫃買指數(^TWOII)、VIX恐慌指數(^VIX)與美國利率指標...');
  const [twiiChart, twoiiChart, vixChart, irxChart] = await Promise.all([
    fetchYahooChart('^TWII', '5y'),
    fetchYahooChart('^TWOII', '5y'),
    fetchYahooChart('^VIX', '2y'),
    fetchYahooChart('^IRX', '2y') // 13-week US Treasury Bill rate closely tracks Fed Funds target rate
  ]);

  const recent20Dates = (twiiChart?.bars || []).slice(-20).map(b => b.date);
  if (recent20Dates.length === 0 && (!twseQuotes || twseQuotes.length === 0)) {
    throw new Error('無外部網路連線（證交所與 Yahoo Finance 皆無法連線），中止更新以保護既有資料');
  }
  if ((!twseQuotes || twseQuotes.length === 0) && recent20Dates.length > 0) {
    latestDataDate = recent20Dates[recent20Dates.length - 1];
    for (const s of secMap.values()) s.dataDate = latestDataDate;
  }
  if (recent20Dates.length > 0 && !recent20Dates.includes(latestDataDate) && latestDataDate > recent20Dates[recent20Dates.length - 1]) {
    recent20Dates.push(latestDataDate);
    if (recent20Dates.length > 20) recent20Dates.shift();
  }
  console.log(`  -> 最近 20 個交易日區間: ${recent20Dates[0]} ~ ${recent20Dates[recent20Dates.length - 1]} (${recent20Dates.length} 日)`);

  // 3. Fetch last 20 trading days of TWSE T86 + TPEx 3Insti + BFI82U + MI_MARGN
  console.log('[3/8] 抓取最近 20 個交易日證交所 T86 與櫃買三大法人買賣超日報、大盤法人金額與融資餘額...');
  // instHistory: Map<code, Array<{date, foreignLots, trustLots, dealerLots, totalLots}>>
  const instByCode = new Map();
  const marginByCode = new Map(); // code -> Array<{date, marginBal, marginDiff, shortBal, shortDiff}>
  const marketBfi20d = []; // { date, foreignB, trustB, dealerB, totalB }
  const marketMargin20d = []; // { date, marginBalanceBillion }

  // Iterate sequentially with 220ms polite delay for TWSE/TPEx endpoints
  for (const isoDate of recent20Dates) {
    const ymd = isoDate.replace(/-/g, '');
    const slashYmd = isoDate.replace(/-/g, '/');

    const [t86Res, tpexInstRes, bfiRes, margnRes, tpexMargnRes] = await Promise.all([
      fetchJson(`https://www.twse.com.tw/rwd/zh/fund/T86?date=${ymd}&selectType=ALLBUT0999&response=json`).catch(() => null),
      fetchJson(`https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=AL&date=${slashYmd}&response=json`).catch(() => null),
      fetchJson(`https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=${ymd}&response=json`).catch(() => null),
      fetchJson(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${ymd}&selectType=ALL&response=json`).catch(() => null),
      fetchJson(`https://www.tpex.org.tw/www/zh-tw/margin/balance?date=${slashYmd}&response=json`).catch(() => null)
    ]);

    // Parse TWSE T86
    if (t86Res?.stat === 'OK' && Array.isArray(t86Res.data) && Array.isArray(t86Res.fields)) {
      const f = t86Res.fields;
      const idxCode = 0;
      const idxForeign1 = f.findIndex(x => x.includes('外陸資買賣超股數'));
      const idxForeign2 = f.findIndex(x => x.includes('外資自營商買賣超股數'));
      const idxTrust = f.findIndex(x => x.includes('投信買賣超股數'));
      const idxDealer = f.findIndex(x => x === '自營商買賣超股數' || (x.includes('自營商買賣超股數') && !x.includes('外資') && !x.includes('自行') && !x.includes('避險')));
      const idxTotal = f.findIndex(x => x.includes('三大法人買賣超股數'));

      for (const r of t86Res.data) {
        const code = String(r[idxCode] || '').trim();
        if (!secMap.has(code)) continue;
        const fShares = (parseNum(r[idxForeign1]) || 0) + (idxForeign2 >= 0 ? (parseNum(r[idxForeign2]) || 0) : 0);
        const tShares = idxTrust >= 0 ? (parseNum(r[idxTrust]) || 0) : 0;
        const dShares = idxDealer >= 0 ? (parseNum(r[idxDealer]) || 0) : 0;
        const totShares = idxTotal >= 0 ? (parseNum(r[idxTotal]) || 0) : (fShares + tShares + dShares);

        let arr = instByCode.get(code);
        if (!arr) { arr = []; instByCode.set(code, arr); }
        arr.push({
          date: isoDate,
          foreignShares: fShares,
          trustShares: tShares,
          dealerShares: dShares,
          totalShares: totShares
        });
      }
    }

    // Parse TPEx 3Insti
    const tpexTable = tpexInstRes?.tables?.[0];
    if (tpexTable && Array.isArray(tpexTable.data)) {
      for (const r of tpexTable.data) {
        const code = String(r[0] || '').trim();
        if (!secMap.has(code)) continue;
        // TPEx 24/25-column format:
        // If 24 cols: [0]code, [1]name, [2..4]外陸資不含自營, [5..7]外資自營, [8..10]外陸資合計(col 10 = net!), [11..13]投信(col 13 = net!), [14..16]自營自行, [17..19]自營避險, [20..22]自營合計(col 22 = net!), [23]三大法人買賣超合計
        let fShares = 0, tShares = 0, dShares = 0, totShares = 0;
        if (r.length >= 24) {
          fShares = parseNum(r[10]) || 0;
          tShares = parseNum(r[13]) || 0;
          dShares = parseNum(r[22]) || 0;
          totShares = parseNum(r[23]) ?? (fShares + tShares + dShares);
        } else if (r.length >= 16) {
          fShares = parseNum(r[4]) || 0;
          tShares = parseNum(r[7]) || 0;
          dShares = parseNum(r[10]) || 0;
          totShares = parseNum(r[r.length - 1]) ?? (fShares + tShares + dShares);
        }
        let arr = instByCode.get(code);
        if (!arr) { arr = []; instByCode.set(code, arr); }
        arr.push({
          date: isoDate,
          foreignShares: fShares,
          trustShares: tShares,
          dealerShares: dShares,
          totalShares: totShares
        });
      }
    }

    // Parse BFI82U (Market institutional net buy in TWD -> Billion TWD)
    if (bfiRes?.stat === 'OK' && Array.isArray(bfiRes.data)) {
      let fVal = 0, tVal = 0, dVal = 0, totVal = 0;
      for (const r of bfiRes.data) {
        const name = String(r[0] || '');
        const diff = parseNum(r[3]) || 0;
        if (name.includes('外資') || name.includes('外陸資')) fVal += diff;
        else if (name.includes('投信')) tVal += diff;
        else if (name.includes('自營商')) dVal += diff;
        else if (name.includes('合計')) totVal = diff;
      }
      if (!totVal) totVal = fVal + tVal + dVal;
      marketBfi20d.push({
        date: isoDate,
        foreignB: round(fVal / 1e8, 2),
        trustB: round(tVal / 1e8, 2),
        dealerB: round(dVal / 1e8, 2),
        totalB: round(totVal / 1e8, 2)
      });
    }

    // Parse MI_MARGN (融資金額(仟元) -> Billion TWD) + per-stock margin/short balances
    const margnTable = margnRes?.tables?.[0];
    if (margnTable && Array.isArray(margnTable.data)) {
      const moneyRow = margnTable.data.find(r => String(r[0] || '').includes('融資金額'));
      if (moneyRow) {
        // 今日餘額 (仟元) -> / 1e5 = 億元
        const todayK = parseNum(moneyRow[5]);
        if (todayK != null) {
          marketMargin20d.push({
            date: isoDate,
            balanceB: round(todayK / 1e5, 2)
          });
        }
      }
    }
    const margnStockTbl = margnRes?.tables?.find(t => String(t?.title || '').includes('融資融券彙總') && Array.isArray(t?.data));
    if (margnStockTbl) {
      for (const r of margnStockTbl.data) {
        const code = String(r[0] || '').trim();
        if (!secMap.has(code)) continue;
        const mPrev = parseNum(r[5]) || 0;
        const mToday = parseNum(r[6]) || 0;
        const sPrev = parseNum(r[11]) || 0;
        const sToday = parseNum(r[12]) || 0;
        let arr = marginByCode.get(code);
        if (!arr) { arr = []; marginByCode.set(code, arr); }
        arr.push({ date: isoDate, marginBal: mToday, marginDiff: mToday - mPrev, shortBal: sToday, shortDiff: sToday - sPrev });
      }
    }
    const tpexMargnTbl = tpexMargnRes?.tables?.[0];
    if (tpexMargnTbl && Array.isArray(tpexMargnTbl.data)) {
      for (const r of tpexMargnTbl.data) {
        const code = String(r[0] || '').trim();
        if (!secMap.has(code)) continue;
        const mPrev = parseNum(r[2]) || 0;
        const mToday = parseNum(r[6]) || 0;
        const sPrev = parseNum(r[10]) || 0;
        const sToday = parseNum(r[14]) || 0;
        let arr = marginByCode.get(code);
        if (!arr) { arr = []; marginByCode.set(code, arr); }
        arr.push({ date: isoDate, marginBal: mToday, marginDiff: mToday - mPrev, shortBal: sToday, shortDiff: sToday - sPrev });
      }
    }

    await sleep(220);
  }
  console.log(`  -> 三大法人 20 日累計完成: 涵蓋 ${instByCode.size} 檔證券, 個股融資融券 ${marginByCode.size} 檔, 大盤法人統計 ${marketBfi20d.length} 日, 融資統計 ${marketMargin20d.length} 日`);

  // Compute per-stock margin/short consecutive streaks
  const calcDiffStreak = (arr, field, sign) => {
    let cnt = 0;
    for (let i = arr.length - 1; i >= 0; i--) {
      const v = Number(arr[i]?.[field] || 0);
      if (sign > 0 ? v > 0 : v < 0) cnt++;
      else break;
    }
    return cnt;
  };
  const marginSummaryMap = new Map();
  for (const [code, arr] of marginByCode.entries()) {
    arr.sort((a, b) => a.date.localeCompare(b.date));
    const latest = arr[arr.length - 1];
    marginSummaryMap.set(code, {
      marginBal: latest.marginBal,
      marginDiff: latest.marginDiff,
      shortBal: latest.shortBal,
      shortDiff: latest.shortDiff,
      marginIncStreak: calcDiffStreak(arr, 'marginDiff', 1),
      marginDecStreak: calcDiffStreak(arr, 'marginDiff', -1),
      shortIncStreak: calcDiffStreak(arr, 'shortDiff', 1),
      shortDecStreak: calcDiffStreak(arr, 'shortDiff', -1)
    });
  }
  if (marginSummaryMap.size === 0) {
    try {
      const prevM = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'margin_20d.json'), 'utf-8'));
      for (const [k, v] of Object.entries(prevM?.records || {})) marginSummaryMap.set(k, v);
    } catch {}
  }

  // Fetch latest day-trading ratio (TWSE TWTB4U + TPEx intraday/stat)
  const latestYmd = latestDataDate.replace(/-/g, '');
  const latestSlash = `${latestDataDate.slice(0, 4)}/${latestDataDate.slice(5, 7)}/${latestDataDate.slice(8, 10)}`;
  const [twseDtRes, tpexDtRes] = await Promise.all([
    fetchJson(`https://www.twse.com.tw/rwd/zh/dayTrading/TWTB4U?response=json&date=${latestYmd}`, { timeout: 20000 }).catch(() => null),
    fetchJson(`https://www.tpex.org.tw/www/zh-tw/intraday/stat?type=Daily&date=${latestSlash}&response=json`, { timeout: 20000 }).catch(() => null)
  ]);
  let dtCount = 0;
  const applyDtRow = (code, dtSharesRaw) => {
    const s = secMap.get(code);
    if (!s) return;
    const dtShares = parseNum(dtSharesRaw);
    const totalShares = s.volumeShares || (s.volumeLots ? s.volumeLots * 1000 : 0);
    if (dtShares != null && totalShares > 0) {
      s.dayTradeRatio = round((dtShares / totalShares) * 100, 2);
      dtCount++;
    }
  };
  const twseDtTbl = (twseDtRes?.tables || []).find(t => Array.isArray(t?.data) && t.data.length > 100);
  if (twseDtTbl) for (const r of twseDtTbl.data) applyDtRow(String(r[0] || '').trim(), r[3]);
  const tpexDtTbl = (tpexDtRes?.tables || []).find(t => Array.isArray(t?.data) && t.data.length > 100);
  if (tpexDtTbl) for (const r of tpexDtTbl.data) applyDtRow(String(r[0] || '').trim(), r[3]);
  console.log(`  -> 現股當沖比例完成: 涵蓋 ${dtCount} 檔證券`);

  // Compute 1d / 5d / 20d institutional net lots for every security
  const instSummaryMap = new Map();
  if (instByCode.size === 0) {
    try {
      const prevInst = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'institutional_20d.json'), 'utf-8'));
      for (const [k, v] of Object.entries(prevInst?.records || {})) {
        instSummaryMap.set(k, v);
        const sec = secMap.get(k);
        if (sec) {
          sec.foreign5dLots = v.d5?.foreignLots ?? null;
          sec.foreign1dLots = v.d1?.foreignLots ?? null;
          sec.trust5dLots = v.d5?.trustLots ?? null;
          sec.instTotal5dLots = v.d5?.totalLots ?? null;
        }
      }
    } catch {}
  }
  for (const [code, arr] of instByCode.entries()) {
    arr.sort((a, b) => a.date.localeCompare(b.date));
    const sumSlice = (n) => {
      const sub = arr.slice(-n);
      let f = 0, t = 0, d = 0, tot = 0;
      for (const x of sub) {
        f += x.foreignShares;
        t += x.trustShares;
        d += x.dealerShares;
        tot += x.totalShares;
      }
      return {
        foreignLots: Math.round(f / 1000),
        trustLots: Math.round(t / 1000),
        dealerLots: Math.round(d / 1000),
        totalLots: Math.round(tot / 1000),
        daysCount: sub.length,
        latestDate: sub[sub.length - 1]?.date || null
      };
    };
    const d1 = (arr[arr.length - 1]?.date === recent20Dates[recent20Dates.length - 1])
      ? sumSlice(1)
      : { foreignLots: 0, trustLots: 0, dealerLots: 0, totalLots: 0, daysCount: 0, latestDate: arr[arr.length - 1]?.date || null };
    const d5 = sumSlice(5);
    const d20 = sumSlice(20);

    instSummaryMap.set(code, {
      d1,
      d5,
      d20,
      daily: arr.map(x => ({
        date: x.date,
        foreignLots: Math.round(x.foreignShares / 1000),
        trustLots: Math.round(x.trustShares / 1000),
        dealerLots: Math.round(x.dealerShares / 1000),
        totalLots: Math.round(x.totalShares / 1000)
      }))
    });

    const sec = secMap.get(code);
    if (sec) {
      sec.foreign5dLots = d5.foreignLots;
      sec.foreign1dLots = d1.foreignLots;
      sec.trust5dLots = d5.trustLots;
      sec.instTotal5dLots = d5.totalLots;
    }
  }

  // 4. Fetch All-Market Fundamentals (Monthly Revenue, Balance Sheet Debt Ratio, Income Statement EPS) from TWSE/TPEx OpenAPI
  console.log('[4/8] 抓取全市場上市櫃公司最新月營收、資產負債表(負債比)與損益表...');
  const [
    twseRev, tpexRev,
    twseBsCi, twseBsFh, twseBsBasi, tpexBsCi,
    twseInc, tpexInc
  ] = await Promise.all([
    fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap05_L').catch(() => []),
    fetchJson('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O').catch(() => []),
    fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap07_L_ci').catch(() => []),
    fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap07_L_fh').catch(() => []),
    fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap07_L_basi').catch(() => []),
    fetchJson('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap07_O_ci').catch(() => []),
    fetchJson('https://openapi.twse.com.tw/v1/opendata/t187ap14_L').catch(() => []),
    fetchJson('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap14_O').catch(() => [])
  ]);

  const fundBasicMap = new Map();
  const ensureFund = (code) => {
    if (!fundBasicMap.has(code)) fundBasicMap.set(code, { code });
    return fundBasicMap.get(code);
  };

  for (const r of [...(twseRev || []), ...(tpexRev || [])]) {
    const code = String(r['公司代號'] || r.SecuritiesCompanyCode || '').trim();
    if (!code) continue;
    const f = ensureFund(code);
    f.revYm = r['資料年月'] || null;
    f.monthlyRevK = parseNum(r['營業收入-當月營收']);
    f.revMomPct = round(parseNum(r['營業收入-上月比較增減(%)']), 2);
    f.revYoyPct = round(parseNum(r['營業收入-去年同月增減(%)']), 2);
    f.cumRevYoyPct = round(parseNum(r['累計營業收入-前期比較增減(%)']), 2);
  }

  for (const r of [...(twseBsCi || []), ...(twseBsFh || []), ...(twseBsBasi || []), ...(tpexBsCi || [])]) {
    const code = String(r['公司代號'] || r.SecuritiesCompanyCode || '').trim();
    if (!code) continue;
    const assets = parseNum(r['資產總計']);
    const liab = parseNum(r['負債總計']);
    if (assets && assets > 0 && liab != null) {
      const f = ensureFund(code);
      f.bsPeriod = `${Number(r['年度'] || 0) + 1911}Q${r['季別'] || ''}`;
      f.totalAssetsK = assets;
      f.totalLiabilitiesK = liab;
      f.debtRatioPct = round((liab / assets) * 100, 2);
    }
  }

  for (const r of [...(twseInc || []), ...(tpexInc || [])]) {
    const code = String(r['公司代號'] || r.SecuritiesCompanyCode || '').trim();
    if (!code) continue;
    const f = ensureFund(code);
    f.incPeriod = `${Number(r['年度'] || 0) + 1911}Q${r['季別'] || ''}`;
    f.cumEps = parseNum(r['基本每股盈餘(元)']);
    const rev = parseNum(r['營業收入'] || r['淨收益']);
    const opInc = parseNum(r['營業利益']);
    if (rev && rev > 0 && opInc != null) {
      f.opMarginPct = round((opInc / rev) * 100, 2);
    }
  }

  // Pre-fetch deep 5Y CAGR & Free Cash Flow from FinMind for top 30 core representative stocks
  const CORE_STOCKS = [
    '2330', '2317', '2454', '2308', '2303', '2881', '2882', '2891', '2886', '2884',
    '2412', '3711', '2382', '3231', '2603', '1301', '1303', '2002', '1216', '2357',
    '3008', '6669', '2345', '2379', '3034', '2395', '2207', '2912', '5871', '6488'
  ];
  console.log(`  -> 為 ${CORE_STOCKS.length} 檔核心代表股預抓近 5 年營收成長(CAGR)與自由現金流(FCF)...`);
  await mapPool(CORE_STOCKS, 4, async (code) => {
    const f = ensureFund(code);
    try {
      const [revRes, cfRes] = await Promise.all([
        fetchJson(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockMonthRevenue&data_id=${code}&start_date=2020-01-01`),
        fetchJson(`https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockCashFlowsStatement&data_id=${code}&start_date=2024-01-01`)
      ]);
      // Compute annual revenues by revenue_year
      if (Array.isArray(revRes?.data) && revRes.data.length > 0) {
        const byYear = new Map();
        const byYearMonths = new Map();
        for (const row of revRes.data) {
          const y = row.revenue_year;
          byYear.set(y, (byYear.get(y) || 0) + (Number(row.revenue) || 0));
          byYearMonths.set(y, (byYearMonths.get(y) || 0) + 1);
        }
        // Full 12-month years or trailing 12 months (TTM) vs 5 years ago TTM
        const sortedMonthly = revRes.data.slice().sort((a, b) => (a.revenue_year * 100 + a.revenue_month) - (b.revenue_year * 100 + b.revenue_month));
        f.recentMonthlyRevs = sortedMonthly.slice(-24).map(x => ({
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
            f.revCagr5yPct = round(((ttmNow / ttm5yAgo) ** (1 / yearsSpan) - 1) * 100, 2);
            f.revCagrNote = `近 12 個月累計營收對比 ${round(yearsSpan, 1)} 年前同期年複合增長率`;
          }
        }
      }
      // Compute latest cumulative Free Cash Flow = CashFlowsFromOperatingActivities - PropertyAndPlantAndEquipment (or CapEx)
      if (Array.isArray(cfRes?.data) && cfRes.data.length > 0) {
        const dates = [...new Set(cfRes.data.map(x => x.date))].sort();
        const latestDt = dates[dates.length - 1];
        const rows = cfRes.data.filter(x => x.date === latestDt);
        const ocfRow = rows.find(x => x.type === 'CashFlowsFromOperatingActivities' || (x.origin_name || '').includes('營業活動之淨現金流入'));
        const capexRow = rows.find(x => x.type === 'PropertyAndPlantAndEquipment' || (x.origin_name || '').includes('取得不動產、廠房及設備'));
        if (ocfRow) {
          const ocf = Number(ocfRow.value) || 0;
          const capex = capexRow ? Math.abs(Number(capexRow.value) || 0) : 0;
          f.fcfBillion = round((ocf - capex) / 1e8, 2);
          f.ocfBillion = round(ocf / 1e8, 2);
          f.capexBillion = round(capex / 1e8, 2);
          f.fcfPeriod = latestDt;
        }
      }
    } catch {
      // Honest rule: keep null if unavailable
    }
  });

  // 5. Fetch All ETFs Deep Metadata, Holdings, Fees, Dividends & Snapshot Comparison
  const allEtfList = Array.from(secMap.values()).filter(s => s.isEtf).sort((a, b) => a.code.localeCompare(b.code));
  console.log(`[5/8] 抓取全部 ${allEtfList.length} 檔上市＋上櫃 ETF 詳情（基本資料、費用、前十大成分股、配息與填息紀錄）...`);

  // Load previous holdings snapshot & NAV history if exists
  let prevHoldingsSnap = {};
  try {
    prevHoldingsSnap = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'etf_holdings_snapshot.json'), 'utf-8'));
  } catch {}
  let prevHoldingsChangelog = {};
  try {
    prevHoldingsChangelog = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'etf_holdings_changelog.json'), 'utf-8'));
  } catch {}
  let navHistoryStore = {};
  try {
    navHistoryStore = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'nav_history.json'), 'utf-8'));
  } catch {}

  const newHoldingsSnap = { snapshotDate: latestDataDate, etfs: {} };

  const etfRawDetails = await mapPool(allEtfList, 12, async (sec, idx) => {
    if (idx > 0 && idx % 60 === 0) console.log(`  -> ETF 基本資料進度: ${idx}/${allEtfList.length}`);
    const [holdingHtml, divApiJson] = await Promise.all([
      fetchText(`https://tw.stock.yahoo.com/quote/${sec.yahooSym}/holding`, 'utf-8', { timeout: 20000 }).catch(() => ''),
      fetchJson(`https://tw.stock.yahoo.com/_td-stock/api/resource/StockServices.dividends;symbol=${sec.yahooSym}`, { timeout: 15000 }).catch(() => null)
    ]);

    let etfStoreData = null;
    if (holdingHtml) {
      try {
        const appObj = extractYahooRootApp(holdingHtml);
        etfStoreData = appObj?.context?.dispatcher?.stores?.QuoteETFStore?.etfInfo?.data || null;
      } catch {}
    }
    return { code: sec.code, etfStoreData, divApiList: divApiJson?.dividends || [] };
  });

  const etfDetailByCode = new Map();
  for (const item of etfRawDetails) {
    if (item) etfDetailByCode.set(item.code, item);
  }

  // 6. Fetch Yahoo Finance Daily K-line & Total-Return AdjClose for ALL ETFs (10y) + ALL Stocks (core 10y, rest 1y)
  const allSecArray = Array.from(secMap.values());
  const coreStockSet = new Set([
    ...CORE_STOCKS,
    '2301','2327','2353','2356','2360','2376','2377','2383','2408','2409','2449','2474','2609','2610','2615','2618',
    '2801','2834','2880','2883','2885','2887','2890','2892','3017','3037','3045','3443','3661','4904','4938','5880',
    '6415','6505','8046','9910','9945','1101','1102','1402','1519','1590','1605','2105','5347','6488','8299','3529'
  ]);

  console.log(`[6/8] 抓取全市場 ${allSecArray.length} 檔證券歷史日 K 線與含息還原序列（計算含息報酬、均線多頭排列、跌破季線與波動回撤）...`);
  const chartSummaryMap = new Map();
  await mapPool(allSecArray, 22, async (sec, idx) => {
    if (idx > 0 && idx % 350 === 0) console.log(`  -> 歷史日線與含息計算進度: ${idx}/${allSecArray.length}`);
    const needLongHistory = sec.isEtf || coreStockSet.has(sec.code);
    const range = needLongHistory ? '10y' : '1y';
    const parsed = await fetchYahooChart(sec.yahooSym, range);
    if (!parsed || !parsed.bars || parsed.bars.length === 0) return;

    // Ensure latest day bar matches official TWSE/TPEx closing price if Yahoo lags slightly
    const lastBar = parsed.bars[parsed.bars.length - 1];
    if (sec.close != null && sec.close > 0 && sec.dataDate > lastBar.date) {
      const ratio = lastBar.close > 0 ? (sec.close / lastBar.close) : 1;
      parsed.bars.push({
        date: sec.dataDate,
        open: sec.open ?? sec.close,
        high: sec.high ?? sec.close,
        low: sec.low ?? sec.close,
        close: sec.close,
        adjClose: round(lastBar.adjClose * ratio, 4),
        volume: sec.volumeShares || 0
      });
    } else if (sec.close == null && lastBar) {
      sec.close = lastBar.close;
      sec.open = lastBar.open;
      sec.high = lastBar.high;
      sec.low = lastBar.low;
      if (parsed.bars.length >= 2) {
        const prev = parsed.bars[parsed.bars.length - 2].close;
        sec.change = round(lastBar.close - prev, 2);
        sec.changePct = prev > 0 ? round(((lastBar.close - prev) / prev) * 100, 2) : 0;
      }
      if (!sec.volumeShares) {
        sec.volumeShares = lastBar.volume || 0;
        sec.volumeLots = Math.round(sec.volumeShares / 1000);
      }
    }

    const returns = computeTotalReturns(parsed.bars);
    const riskMa = computeRiskAndMA(parsed.bars);

    // Precompute full-market Lightning Screener signals for ALL securities (no 456-file cap!)
    const barsArr = parsed.bars;
    const bn = barsArr.length;
    if (bn >= 21) {
      const lastB = barsArr[bn - 1];
      const pctBack = (d) => (bn > d && barsArr[bn - 1 - d]?.adjClose > 0) ? round(((lastB.adjClose / barsArr[bn - 1 - d].adjClose) - 1) * 100, 2) : null;
      const distHigh = {}, distLow = {}, volDiff = {};
      for (const w of [5, 10, 15, 20]) {
        if (bn >= w) {
          let hi = -Infinity, lo = Infinity, vSum = 0;
          for (let i = bn - w; i < bn; i++) {
            if (barsArr[i].high > hi) hi = barsArr[i].high;
            if (barsArr[i].low < lo) lo = barsArr[i].low;
            vSum += Math.round((barsArr[i].volume || 0) / 1000);
          }
          if (hi > 0) distHigh[w] = round(((lastB.close - hi) / hi) * 100, 2);
          if (lo > 0) distLow[w] = round(((lastB.close - lo) / lo) * 100, 2);
          volDiff[w] = Math.round(Math.round((lastB.volume || 0) / 1000) - vSum / w);
        }
      }
      let emaF = null, emaS = null, dea = null, pDif = null, pDea = null, cDif = null, cDea = null;
      for (let i = Math.max(0, bn - 120); i < bn; i++) {
        const c = barsArr[i].close;
        emaF = emaF == null ? c : c * (2 / 13) + emaF * (11 / 13);
        emaS = emaS == null ? c : c * (2 / 27) + emaS * (25 / 27);
        const dv = emaF - emaS;
        dea = dea == null ? dv : dv * (2 / 10) + dea * (8 / 10);
        if (i === bn - 2) { pDif = dv; pDea = dea; }
        if (i === bn - 1) { cDif = dv; cDea = dea; }
      }
      let macdCross = null;
      if (pDif != null && cDif != null) {
        macdCross = (pDif <= pDea && cDif > cDea) ? 'golden' : ((pDif >= pDea && cDif < cDea) ? 'death' : (cDif >= cDea ? 'above' : 'below'));
      }
      let kVal = 50, dVal = 50, pK = 50, pD = 50;
      for (let i = Math.max(8, bn - 90); i < bn; i++) {
        let hi = -Infinity, lo = Infinity;
        for (let j = i - 8; j <= i; j++) {
          if (barsArr[j].high > hi) hi = barsArr[j].high;
          if (barsArr[j].low < lo) lo = barsArr[j].low;
        }
        const rsv = hi > lo ? ((barsArr[i].close - lo) / (hi - lo)) * 100 : 50;
        pK = kVal; pD = dVal;
        kVal = (kVal * 2 + rsv) / 3;
        dVal = (dVal * 2 + kVal) / 3;
      }
      const kdCross = (pK <= pD && kVal > dVal) ? 'golden' : ((pK >= pD && kVal < dVal) ? 'death' : (kVal >= dVal ? 'above' : 'below'));
      sec.screener = {
        ret5d: pctBack(5), ret10d: pctBack(10), ret15d: pctBack(15), ret1m: pctBack(20), ret3m: pctBack(60),
        distHigh, distLow, volDiff, macdCross, kdCross
      };
    }

    sec.returns = returns;
    sec.ma5 = riskMa.ma5;
    sec.ma10 = riskMa.ma10;
    sec.ma20 = riskMa.ma20;
    sec.ma60 = riskMa.ma60;
    sec.ma120 = riskMa.ma120;
    sec.ma240 = riskMa.ma240;
    sec.rsi14 = riskMa.rsi14;
    sec.belowMa60 = riskMa.belowMa60;
    sec.has60d = riskMa.has60d;
    sec.avgVol20dLots = riskMa.avgVol20dLots;
    sec.volatility1Y = riskMa.volatility1Y;
    sec.maxDrawdown1Y = riskMa.maxDrawdown1Y;
    sec.maxDrawdown3Y = riskMa.maxDrawdown3Y;
    sec.maxDrawdownAll = riskMa.maxDrawdownAll;
    sec.crisisDrawdowns = riskMa.crisisDrawdowns;
    sec.firstBarDate = parsed.bars[0]?.date || null;
    sec.splits = parsed.splits;

    chartSummaryMap.set(sec.code, parsed);

    if (needLongHistory) {
      await fs.writeFile(
        path.join(HIST_DIR, `${sec.code}.json`),
        JSON.stringify({
          code: sec.code,
          name: sec.name,
          market: sec.market,
          isEtf: sec.isEtf,
          updatedDate: latestDataDate,
          splits: parsed.splits,
          dividends: parsed.dividends,
          bars: parsed.bars
        })
      );
    }
  });

  // 7. Assemble Complete ETF Database + Dividend Calendar
  console.log('[7/8] 整合 ETF 全庫、多標籤分類、配息行事曆(證交所e添富+櫃買除息預告)與填息紀錄...');
  const [twseEtfDivRes, twseTwt48u, tpexPrePostRes] = await Promise.all([
    fetchJson('https://www.twse.com.tw/rwd/zh/ETF/etfDiv?stkNo=&startDate=20251201&endDate=20270401&response=json').catch(() => null),
    fetchJson('https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL').catch(() => []),
    fetchJson('https://www.tpex.org.tw/www/zh-tw/bulletin/prePost?id=&response=json').catch(() => null)
  ]);

  // Index official TWSE etfDiv records by code
  const officialEtfDivByCode = new Map();
  if (Array.isArray(twseEtfDivRes?.data)) {
    for (const row of twseEtfDivRes.data) {
      // [0]代號, [1]名稱, [2]除息交易日, [3]收益分配基準日, [4]收益分配發放日, [5]收益分配金額, ...
      const code = String(row[0] || '').trim();
      const exDate = toIsoDate(row[2]);
      const payDate = toIsoDate(row[4]);
      const amount = parseNum(row[5]);
      if (!code || !exDate) continue;
      if (!officialEtfDivByCode.has(code)) officialEtfDivByCode.set(code, []);
      officialEtfDivByCode.get(code).push({
        code,
        name: String(row[1] || '').trim(),
        exDate,
        payDate,
        amount // null means 待公告!
      });
    }
  }

  const freqDict = {
    'Monthly': '月配',
    'Quarterly': '季配',
    'Semi-Annual': '半年配',
    'Annual': '年配',
    'Annually': '年配',
    'None': '不配息'
  };

  const etfFullRecords = [];
  const dataDateObj = new Date(latestDataDate + 'T00:00:00Z');

  for (const sec of allEtfList) {
    const navInfo = navMap.get(sec.code) || {};
    const yDetail = etfDetailByCode.get(sec.code) || {};
    const store = yDetail.etfStoreData || {};
    const basic = store.basicInfo || {};
    const port = store.portfolio || {};
    const divStore = store.dividend || {};
    const chartData = chartSummaryMap.get(sec.code);

    const fullName = basic.fundDisplayName?.local || navInfo.fullNameFromMis || sec.name;
    const issuerFull = basic.providerCompanyName?.local || '';
    const issuerShort = normalizeIssuerShort(issuerFull, sec.name);
    const benchmark = basic.primaryProspectusBenchmark || (/(主動)/.test(sec.name) ? '主動式管理（無追蹤指數）' : '無資料');
    const inceptionDate = (basic.inceptionDate || sec.listingDate || '').replace(/\//g, '-') || null;
    const ageYears = inceptionDate
      ? round((dataDateObj - new Date(inceptionDate + 'T00:00:00Z')) / (365.25 * 86400000), 2)
      : null;
    const isNewListing = ageYears != null ? (ageYears <= 0.25) : false; // listed within ~90 days

    // AUM (億元): prefer Yahoo totalAssets if present, else all_etf.txt issuedUnits * NAV
    const yahooAumB = basic.totalAssets ? round(Number(basic.totalAssets) / 1e8, 2) : null;
    const aumBillion = navInfo.aumBillion ?? yahooAumB ?? null;

    // Fees (Honest Rule: SITCA annual total expense ratio vs managementFee / custodianFee strictly separated!)
    const cleanFullKey = fullName.replace(/\s+/g, '');
    let sitcaMatch = sitcaMap.get(cleanFullKey) || null;
    if (!sitcaMatch) {
      for (const [k, v] of sitcaMap.entries()) {
        if (cleanFullKey.length >= 6 && (k.includes(cleanFullKey) || cleanFullKey.includes(k))) {
          sitcaMatch = v;
          break;
        }
      }
    }
    const managementFeeStr = basic.managementfee || '無資料';
    const managementFeeNum = parseNum(basic.managementfee);
    const custodianFeeStr = basic.custodianfee || '無資料';

    // Top 10 Holdings
    const rawHoldings = port.top10Holdings?.holdingDetail || [];
    const top10Holdings = rawHoldings.slice(0, 10).map((h, idx) => {
      const rawTicker = String(h.ticker || '').trim();
      const cleanCode = rawTicker.replace(/\.(TW|TWO)$/i, '');
      const weight = round(parseNum(h.weighting) || 0, 2);
      const ind = inferHoldingIndustry(rawTicker, h.name, secMap);
      return {
        rank: idx + 1,
        code: cleanCode || rawTicker,
        rawTicker,
        name: String(h.name || cleanCode).trim(),
        weight,
        industry: ind,
        date: (h.date || port.top10Holdings?.date || '').replace(/\//g, '-') || latestDataDate
      };
    });

    const tsmcHolding = top10Holdings.find(h => h.code === '2330' || h.name.includes('台積電'));
    const tsmcWeight = tsmcHolding ? tsmcHolding.weight : 0;
    const top10Concentration = round(top10Holdings.reduce((s, h) => s + (h.weight || 0), 0), 2);

    // Snapshot comparison for Top 10 Holdings In/Out log
    newHoldingsSnap.etfs[sec.code] = top10Holdings.map(h => ({ code: h.code, name: h.name, weight: h.weight }));
    const prevList = prevHoldingsSnap?.etfs?.[sec.code];
    let holdingsChangelog = prevHoldingsChangelog[sec.code] || [];
    if (Array.isArray(prevList) && prevList.length > 0 && prevHoldingsSnap.snapshotDate && prevHoldingsSnap.snapshotDate !== latestDataDate && top10Holdings.length > 0) {
      const prevCodes = new Map(prevList.map(x => [x.code, x]));
      const curCodes = new Map(top10Holdings.map(x => [x.code, x]));
      const entered = top10Holdings.filter(x => !prevCodes.has(x.code)).map(x => `${x.code} ${x.name} (${x.weight}%)`);
      const exited = prevList.filter(x => !curCodes.has(x.code)).map(x => `${x.code} ${x.name}`);
      if (entered.length > 0 || exited.length > 0) {
        holdingsChangelog = [
          {
            date: latestDataDate,
            comparedTo: prevHoldingsSnap.snapshotDate,
            entered,
            exited
          },
          ...holdingsChangelog
        ].slice(0, 30);
        prevHoldingsChangelog[sec.code] = holdingsChangelog;
      }
    }

    // Update NAV History store (accumulated from build date)
    if (navInfo.nav != null) {
      const arr = navHistoryStore[sec.code] || [];
      const navDt = navInfo.navDate || latestDataDate;
      const filtered = arr.filter(x => x.date !== navDt);
      filtered.push({
        date: navDt,
        price: sec.close ?? navInfo.marketPrice ?? null,
        nav: navInfo.nav,
        premiumDiscountPct: navInfo.premiumDiscountPct
      });
      filtered.sort((a, b) => a.date.localeCompare(b.date));
      navHistoryStore[sec.code] = filtered.slice(-365);
    }

    // Dividends, Annual Dividend Yield & Fill-Dividend (填息) Records
    const bars = chartData?.bars || [];
    const divMapByDate = new Map();

    // From Yahoo StockServices.dividends (has recoveryDays & cashPayDate!)
    for (const d of (yDetail.divApiList || [])) {
      const exDt = toIsoDate(d.exDividend?.date || d.exDate);
      const cash = parseNum(d.exDividend?.cash ?? d.totalDividend);
      if (!exDt || cash == null || cash <= 0) continue;
      const payDt = toIsoDate(d.exDividend?.cashPayDate);
      const recDays = parseNum(d.exDividend?.recoveryDays);
      divMapByDate.set(exDt, {
        exDate: exDt,
        amount: cash,
        payDate: payDt,
        recoveryDays: recDays,
        isFilled: recDays != null && recDays > 0,
        source: '證交所/櫃買中心與公開配息資訊'
      });
    }
    // Supplement from QuoteETFStore.dividend.historical
    for (const h of (divStore.historical || [])) {
      const exDt = toIsoDate(h.date);
      const cash = parseNum(h.dividend);
      if (!exDt || cash == null || cash <= 0) continue;
      if (!divMapByDate.has(exDt)) {
        divMapByDate.set(exDt, {
          exDate: exDt,
          amount: cash,
          payDate: null,
          recoveryDays: null,
          isFilled: null,
          source: '公開配息紀錄'
        });
      }
    }
    // Supplement from TWSE official etfDiv
    for (const od of (officialEtfDivByCode.get(sec.code) || [])) {
      if (od.exDate <= latestDataDate && od.amount != null && od.amount > 0) {
        const existing = divMapByDate.get(od.exDate);
        if (existing) {
          if (!existing.payDate && od.payDate) existing.payDate = od.payDate;
          existing.amount = od.amount;
        } else {
          divMapByDate.set(od.exDate, {
            exDate: od.exDate,
            amount: od.amount,
            payDate: od.payDate,
            recoveryDays: null,
            isFilled: null,
            source: '證交所 e添富收益分配'
          });
        }
      }
    }

    // Compute missing Fill-Dividend (填息天數) directly from daily bars if bars cover exDate!
    // Definition: Number of trading days from exDate (inclusive, day 1 = exDate) until daily High >= pre-exDate Close.
    const sortedDivs = Array.from(divMapByDate.values()).sort((a, b) => b.exDate.localeCompare(a.exDate));
    if (bars.length > 5) {
      for (const dv of sortedDivs) {
        const exIdx = bars.findIndex(b => b.date >= dv.exDate);
        if (exIdx > 0 && bars[exIdx].date <= latestDataDate) {
          const preExClose = bars[exIdx - 1].close;
          dv.preExClose = preExClose;
          if (dv.recoveryDays == null) {
            let filledDays = null;
            for (let j = exIdx; j < bars.length; j++) {
              if ((bars[j].high ?? bars[j].close) >= preExClose) {
                filledDays = (j - exIdx) + 1;
                break;
              }
            }
            if (filledDays != null) {
              dv.recoveryDays = filledDays;
              dv.isFilled = true;
            } else {
              dv.recoveryDays = null;
              dv.isFilled = false;
            }
          } else {
            dv.isFilled = true;
          }
        }
      }
    }

    // Calculate trailing 12-month cash dividend sum & annual yield (%)
    const oneYearAgoStr = new Date(dataDateObj.getTime() - 370 * 86400000).toISOString().slice(0, 10);
    const divsLast12M = sortedDivs.filter(d => d.exDate >= oneYearAgoStr && d.exDate <= latestDataDate && d.amount > 0);
    const calcLast12MSum = round(divsLast12M.reduce((s, d) => s + d.amount, 0), 4);
    const last12MDividend = calcLast12MSum > 0 ? calcLast12MSum : (parseNum(divStore.last12M) || 0);
    const refPrice = sec.close || navInfo.marketPrice || navInfo.nav || null;
    const annualYield = (last12MDividend > 0 && refPrice && refPrice > 0)
      ? round((last12MDividend / refPrice) * 100, 2)
      : (parseNum(divStore.yield?.yield_12m) || 0);

    sec.dividendYield = annualYield > 0 ? annualYield : 0;

    // Infer dividend frequency label accurately
    let divFreqLabel = freqDict[basic.divCashFreq] || null;
    if (!divFreqLabel) {
      if (divsLast12M.length >= 9 || /月配/.test(sec.name + fullName)) divFreqLabel = '月配';
      else if (divsLast12M.length >= 3 && divsLast12M.length <= 5) divFreqLabel = '季配';
      else if (divsLast12M.length === 2) divFreqLabel = '半年配';
      else if (divsLast12M.length === 1 || sortedDivs.length > 0) divFreqLabel = '年配';
      else divFreqLabel = '不配息';
    }

    // Country Exposure mapping for v1.4
    const investRegion = basic.investRegion?.local || (/(美國|美債|S&P|那斯達克|費城|道瓊)/.test(fullName) ? '美國' : (/(日本|日經|東證)/.test(fullName) ? '日本' : (/(中國|滬深|上證|香港|恒生)/.test(fullName) ? '中國/香港' : (/(全球|世界)/.test(fullName) ? '全球' : '台灣'))));

    const etfObj = {
      code: sec.code,
      name: sec.name,
      fullName,
      market: sec.market,
      listingDate: sec.listingDate || inceptionDate,
      inceptionDate,
      ageYears,
      isNewListing,
      issuer: issuerFull || issuerShort,
      issuerShort,
      benchmark,
      manager: basic.fundManagerName?.local || '無資料',
      investRegion,
      category: basic.category || 'ETF',
      divFreqLabel,
      close: sec.close,
      change: sec.change,
      changePct: sec.changePct,
      volumeLots: sec.volumeLots,
      avgVol20dLots: sec.avgVol20dLots,
      nav: navInfo.nav ?? null,
      prevNav: navInfo.prevNav ?? null,
      navChange: navInfo.navChange ?? null,
      navChangePct: navInfo.navChangePct ?? null,
      premiumDiscountPct: navInfo.premiumDiscountPct ?? (sec.close && navInfo.nav ? round(((sec.close - navInfo.nav) / navInfo.nav) * 100, 2) : null),
      navDate: navInfo.navDate || latestDataDate,
      aumBillion,
      // Honest expense fields
      sitcaTotalExpenseRatio: sitcaMatch ? sitcaMatch.ratio : null,
      sitcaExpenseYear: sitcaMatch ? sitcaMatch.year : null,
      managementFee: managementFeeStr,
      managementFeeNum,
      custodianFee: custodianFeeStr,
      // Total return & risk
      returns: sec.returns || {},
      volatility1Y: sec.volatility1Y ?? null,
      maxDrawdown1Y: sec.maxDrawdown1Y ?? null,
      maxDrawdown3Y: sec.maxDrawdown3Y ?? null,
      maxDrawdownAll: sec.maxDrawdownAll ?? null,
      crisisDrawdowns: sec.crisisDrawdowns || {},
      splits: sec.splits || [],
      firstBarDate: sec.firstBarDate || inceptionDate,
      // Technical MAs
      ma5: sec.ma5,
      ma10: sec.ma10,
      ma20: sec.ma20,
      ma60: sec.ma60,
      ma120: sec.ma120,
      belowMa60: sec.belowMa60,
      has60d: sec.has60d,
      // Portfolio & Top 10 Holdings
      assetAllocation: {
        stock: parseNum(port.assetAllocation?.stock) ?? null,
        bond: parseNum(port.assetAllocation?.bond) ?? null,
        cash: parseNum(port.assetAllocation?.cash) ?? null,
        other: parseNum(port.assetAllocation?.other) ?? null,
        date: (port.assetAllocation?.date || '').replace(/\//g, '-') || null
      },
      industryWeights: (port.investIndustryWeights?.detail || []).map(d => ({
        name: d.name,
        weight: round(parseNum(d.weighting) || 0, 2)
      })),
      top10Holdings,
      top10Date: (port.top10Holdings?.date || '').replace(/\//g, '-') || latestDataDate,
      tsmcWeight,
      top10Concentration,
      holdingsChangelog,
      // Dividends
      last12MDividend,
      dividendYield: sec.dividendYield,
      dividendHistory: sortedDivs.slice(0, 40),
      // Institutional & TDCC
      foreign5dLots: sec.foreign5dLots ?? 0,
      tdcc: tdccMap.get(sec.code) || null,
      dataDate: sec.dataDate || latestDataDate
    };

    etfObj.tags = classifyEtfTags(etfObj);
    etfFullRecords.push(etfObj);
  }

  // Build Upcoming 60-day Dividend Calendar (TWSE e添富 etfDiv + TWSE TWT48U + TPEx prePost) & Historical Month Projections
  const etfByCode = new Map(etfFullRecords.map(e => [e.code, e]));
  const upcomingMap = new Map(); // key: `${code}_${exDate}`

  // 1) TWSE etfDiv upcoming
  if (Array.isArray(twseEtfDivRes?.data)) {
    for (const row of twseEtfDivRes.data) {
      const code = String(row[0] || '').trim();
      const exDate = toIsoDate(row[2]);
      if (!code || !exDate || exDate < latestDataDate) continue;
      const etf = etfByCode.get(code);
      const amount = parseNum(row[5]); // null => 待公告
      const payDate = toIsoDate(row[4]);
      const price = etf?.close || null;
      upcomingMap.set(`${code}_${exDate}`, {
        code,
        name: etf?.name || String(row[1] || '').trim(),
        market: '上市',
        exDate,
        amount, // null -> 待公告
        payDate: payDate || null,
        price,
        periodYieldPct: (amount != null && price && price > 0) ? round((amount / price) * 100, 2) : null,
        frequency: etf?.divFreqLabel || '配息',
        source: '證交所 e添富 ETF 收益分配公告',
        isAnnounced: true
      });
    }
  }

  // 2) TWSE TWT48U_ALL upcoming ETFs
  for (const row of (twseTwt48u || [])) {
    const code = String(row.Code || '').trim();
    if (!etfByCode.has(code)) continue;
    const exDate = toIsoDate(row.Date);
    if (!exDate || exDate < latestDataDate) continue;
    const key = `${code}_${exDate}`;
    const etf = etfByCode.get(code);
    const amount = parseNum(row.CashDividend);
    const price = etf?.close || null;
    if (!upcomingMap.has(key)) {
      upcomingMap.set(key, {
        code,
        name: etf?.name || String(row.Name || '').trim(),
        market: '上市',
        exDate,
        amount,
        payDate: null,
        price,
        periodYieldPct: (amount != null && price && price > 0) ? round((amount / price) * 100, 2) : null,
        frequency: etf?.divFreqLabel || '配息',
        source: '證交所除權息預告表 (TWT48U)',
        isAnnounced: true
      });
    } else if (upcomingMap.get(key).amount == null && amount != null) {
      upcomingMap.get(key).amount = amount;
      upcomingMap.get(key).periodYieldPct = (price && price > 0) ? round((amount / price) * 100, 2) : null;
    }
  }

  // 3) TPEx prePost upcoming ETFs
  const tpexPreTable = tpexPrePostRes?.tables?.[0];
  if (tpexPreTable && Array.isArray(tpexPreTable.data)) {
    for (const row of tpexPreTable.data) {
      const exDate = toIsoDate(row[0]);
      const code = String(row[1] || '').trim();
      if (!etfByCode.has(code) || !exDate || exDate < latestDataDate) continue;
      const etf = etfByCode.get(code);
      const amount = parseNum(row[7]);
      const price = etf?.close || null;
      upcomingMap.set(`${code}_${exDate}`, {
        code,
        name: etf?.name || String(row[2] || '').trim(),
        market: '上櫃',
        exDate,
        amount,
        payDate: null,
        price,
        periodYieldPct: (amount != null && price && price > 0) ? round((amount / price) * 100, 2) : null,
        frequency: etf?.divFreqLabel || '配息',
        source: '櫃買中心除權息預告表',
        isAnnounced: true
      });
    }
  }

  const announcedUpcoming = Array.from(upcomingMap.values()).sort((a, b) => a.exDate.localeCompare(b.exDate) || a.code.localeCompare(b.code));

  // Build Historical Month Projections for next 3 calendar months (strictly labeled as historical estimate, NOT announced!)
  const curYear = Number(latestDataDate.slice(0, 4));
  const curMonth = Number(latestDataDate.slice(5, 7));
  const targetMonths = [];
  for (let offset = 1; offset <= 3; offset++) {
    let m = curMonth + offset;
    let y = curYear;
    if (m > 12) { m -= 12; y += 1; }
    targetMonths.push({ year: y, month: m, ym: `${y}-${String(m).padStart(2, '0')}` });
  }

  const announcedCodeMonths = new Set(announcedUpcoming.map(u => `${u.code}_${u.exDate.slice(0, 7)}`));
  const estimatedProjections = [];
  for (const etf of etfFullRecords) {
    if (!etf.dividendHistory || etf.dividendHistory.length === 0 || (etf.aumBillion || 0) < 15) continue;
    // Check which months in the past 14 months this ETF paid dividends
    const recentHist = etf.dividendHistory.slice(0, 12);
    for (const tm of targetMonths) {
      if (announcedCodeMonths.has(`${etf.code}_${tm.ym}`)) continue;
      const sameMonthPast = recentHist.find(d => Number(d.exDate.slice(5, 7)) === tm.month);
      if (sameMonthPast) {
        estimatedProjections.push({
          code: etf.code,
          name: etf.name,
          market: etf.market,
          estimatedMonth: tm.ym,
          typicalDay: Number(sameMonthPast.exDate.slice(8, 10)),
          lastSameMonthAmount: sameMonthPast.amount,
          recentAvgAmount: round(recentHist.slice(0, 4).reduce((s, x) => s + x.amount, 0) / Math.min(4, recentHist.length), 3),
          frequency: etf.divFreqLabel,
          aumBillion: etf.aumBillion,
          note: '依近 12 個月歷史除息月份推估，非投信正式已公告資訊'
        });
      }
    }
  }
  estimatedProjections.sort((a, b) => a.estimatedMonth.localeCompare(b.estimatedMonth) || (b.aumBillion || 0) - (a.aumBillion || 0));

  // 8. Build Market Risk Thermometer (v1.2 + v1.4 15 Indicators + 1-Year Historical Backtest Curve)
  console.log('[8/8] 計算大盤風險溫度計 (v1.4 擴充版 15 指標) 與近 1 年溫度歷史走勢...');
  // Fetch TAIFEX foreign TX futures net open interest + TWSE market breadth
  const [taifexHtml, miIndexAllJson] = await Promise.all([
    fetchText('https://www.taifex.com.tw/cht/3/futContractsDate', 'utf-8').catch(() => ''),
    fetchJson(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${latestDataDate.replace(/-/g, '')}&type=MS&response=json`).catch(() => null)
  ]);

  let foreignTxNetOi = null;
  let taifexDate = latestDataDate;
  if (taifexHtml && taifexHtml.includes('臺股期貨')) {
    const dtM = taifexHtml.match(/日期[\s\S]{0,80}?(\d{4}\/\d{2}\/\d{2})/);
    if (dtM) taifexDate = dtM[1].replace(/\//g, '-');
    // Look for 臺股期貨 block and 外資 row
    const txIdx = taifexHtml.indexOf('臺股期貨');
    const subHtml = taifexHtml.slice(txIdx, txIdx + 12000);
    const foreignIdx = subHtml.indexOf('外資');
    if (foreignIdx !== -1) {
      const fRowHtml = subHtml.slice(foreignIdx, foreignIdx + 3000).split(/<\/tr>/i)[0];
      const nums = [...fRowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
        .map(x => x[1].replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim())
        .map(x => parseNum(x))
        .filter(n => n != null);
      // In TAIFEX futContractsDate: 外資 row has 12 numeric columns:
      // [0]多方交易口數,[1]多方金額,[2]空方口數,[3]空方金額,[4]多空淨口數,[5]多空淨金額,
      // [6]未平倉多方口數,[7]未平倉多方金額,[8]未平倉空方口數,[9]未平倉空方金額,[10]未平倉多空淨額口數,[11]未平倉多空淨額金額
      if (nums.length >= 11) {
        foreignTxNetOi = nums[10];
      }
    }
  }

  // Compute market breadth from all non-ETF stocks
  const allStocksOnly = allSecArray.filter(s => !s.isEtf && s.close != null);
  let upCount = 0, downCount = 0, flatCount = 0, limitUpCount = 0, limitDownCount = 0;
  let aboveMa60Count = 0, validMa60StockCount = 0;
  let totalMarketTradeValue = 0;
  for (const st of allStocksOnly) {
    totalMarketTradeValue += (st.tradeValue || 0);
    if (st.change > 0) {
      upCount++;
      if (st.changePct != null && st.changePct >= 9.82) limitUpCount++;
    } else if (st.change < 0) {
      downCount++;
      if (st.changePct != null && st.changePct <= -9.82) limitDownCount++;
    } else {
      flatCount++;
    }
    if (st.has60d && st.ma60 != null) {
      validMa60StockCount++;
      if (st.close >= st.ma60) aboveMa60Count++;
    }
  }
  const pctAboveMa60 = validMa60StockCount > 0 ? round((aboveMa60Count / validMa60StockCount) * 100, 2) : null;
  const upDownRatioPct = (upCount + downCount) > 0 ? round((upCount / (upCount + downCount)) * 100, 2) : 50;

  // TAIEX & TPEx metrics from twiiChart & twoiiChart
  const twiiBars = twiiChart?.bars || [];
  const twoiiBars = twoiiChart?.bars || [];
  const vixBars = vixChart?.bars || [];
  const irxBars = irxChart?.bars || [];

  const twiiCloses = twiiBars.map(b => b.close);
  const twiiLast = twiiBars[twiiBars.length - 1];
  const twiiAth = twiiCloses.length > 0 ? Math.max(...twiiCloses) : null;
  const twiiFromAthPct = (twiiLast && twiiAth) ? round(((twiiLast.close - twiiAth) / twiiAth) * 100, 2) : null;

  const twoiiCloses = twoiiBars.map(b => b.close);
  const twoiiLast = twoiiBars[twoiiBars.length - 1];
  const twoiiAth = twoiiCloses.length > 0 ? Math.max(...twoiiCloses) : null;
  const twoiiFromAthPct = (twoiiLast && twoiiAth) ? round(((twoiiLast.close - twoiiAth) / twoiiAth) * 100, 2) : null;

  const twiiMa20 = round(calcSMA(twiiCloses, 20), 2);
  const twiiMa60 = round(calcSMA(twiiCloses, 60), 2);
  const twiiMa120 = round(calcSMA(twiiCloses, 120), 2);
  const twiiMa240 = round(calcSMA(twiiCloses, 240), 2);
  const twiiRsi14 = calcRSI(twiiCloses, 14);

  const biasMa20 = (twiiLast && twiiMa20) ? round(((twiiLast.close - twiiMa20) / twiiMa20) * 100, 2) : null;
  const biasMa60 = (twiiLast && twiiMa60) ? round(((twiiLast.close - twiiMa60) / twiiMa60) * 100, 2) : null;
  const biasMa120 = (twiiLast && twiiMa120) ? round(((twiiLast.close - twiiMa120) / twiiMa120) * 100, 2) : null;
  const biasMa240 = (twiiLast && twiiMa240) ? round(((twiiLast.close - twiiMa240) / twiiMa240) * 100, 2) : null;

  const twiiRets = computeTotalReturns(twiiBars);

  // Volume vs 20d avg volume ratio (from ^TWII volume or TWSE MI_INDEX)
  const twiiVols = twiiBars.map(b => b.volume).filter(v => v > 0);
  const twiiAvgVol20 = calcSMA(twiiVols, 20);
  const volTo20dRatio = (twiiVols.length >= 20 && twiiAvgVol20 > 0)
    ? round(twiiVols[twiiVols.length - 1] / twiiAvgVol20, 2)
    : null;

  // 5d & 20d Institutional Net Buy (億元)
  const inst5dB = marketBfi20d.length >= 5
    ? round(marketBfi20d.slice(-5).reduce((s, x) => s + x.totalB, 0), 2)
    : null;
  const inst20dB = marketBfi20d.length >= 10
    ? round(marketBfi20d.reduce((s, x) => s + x.totalB, 0), 2)
    : null;

  // 5d & 20d Margin Balance Change (億元 & %)
  const latestMarginB = marketMargin20d[marketMargin20d.length - 1]?.balanceB ?? null;
  const margin5dAgoB = marketMargin20d.length >= 6 ? marketMargin20d[marketMargin20d.length - 6].balanceB : (marketMargin20d[0]?.balanceB ?? null);
  const margin20dAgoB = marketMargin20d.length >= 15 ? marketMargin20d[0].balanceB : null;
  const marginDiff5dB = (latestMarginB != null && margin5dAgoB != null) ? round(latestMarginB - margin5dAgoB, 2) : null;
  const marginDiff20dB = (latestMarginB != null && margin20dAgoB != null) ? round(latestMarginB - margin20dAgoB, 2) : null;
  const marginDiff20dPct = (marginDiff20dB != null && margin20dAgoB > 0) ? round((marginDiff20dB / margin20dAgoB) * 100, 2) : null;

  // VIX & Fed rate direction (^IRX)
  const vixLast = vixBars[vixBars.length - 1]?.close ?? null;
  const vixDate = vixBars[vixBars.length - 1]?.date ?? latestDataDate;
  const irxLast = irxBars[irxBars.length - 1]?.close ?? null;
  const irx6mAgo = irxBars.length >= 126 ? irxBars[irxBars.length - 126].close : (irxBars[0]?.close ?? null);
  const fedDiff6m = (irxLast != null && irx6mAgo != null) ? round(irxLast - irx6mAgo, 2) : null;
  let fedDirectionLabel = '無資料';
  if (fedDiff6m != null) {
    if (fedDiff6m <= -0.25) fedDirectionLabel = `降息循環區間（近半年利率變化 ${fedDiff6m}%）`;
    else if (fedDiff6m >= 0.25) fedDirectionLabel = `升息緊縮區間（近半年利率變化 +${fedDiff6m}%）`;
    else fedDirectionLabel = `利率按兵不動／高原觀望（近半年變化 ${fedDiff6m >= 0 ? '+' : ''}${fedDiff6m}%）`;
  }

  // Construct all 15 transparent indicators (v1.2 + v1.4)
  const indicators15 = [
    {
      id: 'ind_01',
      num: '01',
      title: '加權指數距歷史高點 %',
      valueText: twiiLast ? `${twiiLast.close.toLocaleString()} 點（距高點 ${twiiFromAthPct}%）` : '無資料',
      rawValue: twiiFromAthPct,
      weight: 8,
      score: linearMap(twiiFromAthPct, -25, 0),
      formula: '-25% 以下計 0 分（冰冷），0% 創歷史新高計 100 分（過熱），線性映射',
      plainExplain: twiiFromAthPct != null
        ? `加權指數近 5 年高點為 ${twiiAth.toLocaleString()} 點，目前距離高點 ${Math.abs(twiiFromAthPct)}%。越接近高點代表市場越樂觀，回檔越深代表修正幅度越大。`
        : '目前無法取得加權指數歷史高點資料。',
      source: '證交所 / Yahoo Finance (^TWII)',
      date: twiiLast?.date || latestDataDate
    },
    {
      id: 'ind_02',
      num: '02',
      title: '櫃買指數距歷史高點 %',
      valueText: twoiiLast ? `${twoiiLast.close.toLocaleString()} 點（距高點 ${twoiiFromAthPct}%）` : '無資料',
      rawValue: twoiiFromAthPct,
      weight: 6,
      score: linearMap(twoiiFromAthPct, -28, 0),
      formula: '-28% 以下計 0 分，0% 創新高計 100 分',
      plainExplain: twoiiFromAthPct != null
        ? `櫃買指數代表中小型本土股人氣，目前距離近 5 年高點（${twoiiAth.toLocaleString()} 點）約 ${Math.abs(twoiiFromAthPct)}%，能觀察內資主力活躍程度。`
        : '目前無法取得櫃買指數資料。',
      source: '櫃買中心 / Yahoo Finance (^TWOII)',
      date: twoiiLast?.date || latestDataDate
    },
    {
      id: 'ind_03',
      num: '03',
      title: '大盤距月線／季線位置',
      valueText: (biasMa20 != null && biasMa60 != null) ? `距月線 ${biasMa20 > 0 ? '+' : ''}${biasMa20}% ／ 距季線 ${biasMa60 > 0 ? '+' : ''}${biasMa60}%` : '無資料',
      rawValue: biasMa60,
      weight: 8,
      score: (biasMa20 != null && biasMa60 != null) ? clampScore((linearMap(biasMa20, -6, 6) + linearMap(biasMa60, -10, 10)) / 2) : null,
      formula: '月線乖離(-6%~+6%)與季線乖離(-10%~+10%)各半計算熱度',
      plainExplain: biasMa60 != null
        ? `月線(${twiiMa20})與季線(${twiiMa60})是近 1~3 個月投資人的平均成本。正乖離過大代表短線漲太快容易震盪；負乖離過大代表短線跌深。`
        : '無資料',
      source: '證交所加權指數日線計算',
      date: twiiLast?.date || latestDataDate
    },
    {
      id: 'ind_04',
      num: '04',
      title: '大盤距半年線／年線位置',
      valueText: (biasMa120 != null && biasMa240 != null) ? `距半年線 ${biasMa120 > 0 ? '+' : ''}${biasMa120}% ／ 距年線 ${biasMa240 > 0 ? '+' : ''}${biasMa240}%` : '無資料',
      rawValue: biasMa240,
      weight: 8,
      score: (biasMa120 != null && biasMa240 != null) ? clampScore((linearMap(biasMa120, -15, 18) + linearMap(biasMa240, -18, 25)) / 2) : null,
      formula: '半年線乖離(-15%~+18%)與年線乖離(-18%~+25%)綜合映射',
      plainExplain: biasMa240 != null
        ? `年線(${twiiMa240})是過去一整年市場平均成本。歷史上年線正乖離超過 +20% 時通常屬於長線偏熱區，跌破年線則屬長線降溫區。`
        : '無資料',
      source: '證交所加權指數日線計算',
      date: twiiLast?.date || latestDataDate
    },
    {
      id: 'ind_05',
      num: '05',
      title: '近 1週／1月／3月／半年漲跌',
      valueText: `1週 ${twiiRets.w1 ?? '—'}%｜1月 ${twiiRets.m1 ?? '—'}%｜3月 ${twiiRets.m3 ?? '—'}%｜半年 ${twiiRets.m6 ?? '—'}%`,
      rawValue: twiiRets.m3,
      weight: 7,
      score: (twiiRets.m1 != null && twiiRets.m3 != null) ? clampScore(linearMap(twiiRets.m1, -10, 10) * 0.4 + linearMap(twiiRets.m3, -15, 18) * 0.6) : null,
      formula: '近1月漲跌(-10%~+10%)占40% ＋ 近3月漲跌(-15%~+18%)占60%',
      plainExplain: '觀察大盤短中期累積漲跌幅。連續大漲後市場獲利了結賣壓較重；連續修正後恐慌情緒較濃。',
      source: '證交所加權指數',
      date: twiiLast?.date || latestDataDate
    },
    {
      id: 'ind_06',
      num: '06',
      title: '上漲／下跌與漲跌停家數',
      valueText: `上漲 ${upCount} 家（漲停 ${limitUpCount}）／下跌 ${downCount} 家（跌停 ${limitDownCount}）`,
      rawValue: upDownRatioPct,
      weight: 6,
      score: linearMap(upDownRatioPct, 15, 85),
      formula: '上漲占漲跌總家數比例：15% 以下計 0 分，85% 以上計 100 分',
      plainExplain: `只看指數有時會被權值股掩蓋真相（拉積盤）。看全市場上市櫃共 ${upCount + downCount + flatCount} 檔個股的漲跌家數，才能知道大多數股票今天實際是暖還是冷。`,
      source: '證交所＋櫃買中心每日收盤行情',
      date: latestDataDate
    },
    {
      id: 'ind_07',
      num: '07',
      title: '站上季線（60MA）股票比例',
      valueText: pctAboveMa60 != null ? `${pctAboveMa60}%（${aboveMa60Count} / ${validMa60StockCount} 檔）` : '無資料',
      rawValue: pctAboveMa60,
      weight: 9,
      score: linearMap(pctAboveMa60, 15, 85),
      formula: '站上60日均線個股占比：15%計0分，50%計50分，85%計100分',
      plainExplain: pctAboveMa60 != null
        ? `目前全市場有 ${pctAboveMa60}% 的個股股價高於季線（過去一季平均價）。高於 75% 代表百花齊放但也漸熱；低於 25% 代表多數股票處於弱勢區。`
        : '無資料',
      source: '全市場上市＋上櫃個股 60MA 實算',
      date: latestDataDate
    },
    {
      id: 'ind_08',
      num: '08',
      title: '成交金額對 20 日均量比',
      valueText: volTo20dRatio != null ? `${volTo20dRatio} 倍（上市櫃股票成交約 ${round(totalMarketTradeValue / 1e8, 0).toLocaleString()} 億）` : '無資料',
      rawValue: volTo20dRatio,
      weight: 6,
      score: linearMap(volTo20dRatio, 0.55, 1.65),
      formula: '量能比 0.55 倍計 0 分（急凍），1.0 倍約 41 分，1.65 倍以上計 100 分（爆量過熱）',
      plainExplain: volTo20dRatio != null
        ? `今日量能約為過去 20 日平均量的 ${volTo20dRatio} 倍。高檔爆大量常伴隨劇烈換手震盪，量縮則代表市場觀望氣氛濃厚。`
        : '無資料',
      source: '證交所＋櫃買中心成交統計',
      date: latestDataDate
    },
    {
      id: 'ind_09',
      num: '09',
      title: '三大法人近 5 日／20 日買賣超',
      valueText: (inst5dB != null && inst20dB != null) ? `近5日 ${inst5dB > 0 ? '+' : ''}${inst5dB} 億 ／ 近20日 ${inst20dB > 0 ? '+' : ''}${inst20dB} 億` : '無資料',
      rawValue: inst20dB,
      weight: 7,
      score: (inst5dB != null && inst20dB != null) ? clampScore(linearMap(inst5dB, -1200, 1200) * 0.5 + linearMap(inst20dB, -3500, 3500) * 0.5) : null,
      formula: '近5日(±1200億)與近20日(±3500億)三大法人買賣超各占50%',
      plainExplain: '觀察外資、投信、自營商大資金動向。法人連續大買時推升市場熱度，連續大賣時代表機構資金正在調節降溫。',
      source: '證交所三大法人買賣金額統計表 (BFI82U)',
      date: marketBfi20d[marketBfi20d.length - 1]?.date || latestDataDate
    },
    {
      id: 'ind_10',
      num: '10',
      title: '融資餘額近 5 日／20 日變化',
      valueText: latestMarginB != null ? `餘額 ${latestMarginB} 億（5日 ${marginDiff5dB >= 0 ? '+' : ''}${marginDiff5dB} 億／20日 ${marginDiff20dB >= 0 ? '+' : ''}${marginDiff20dB} 億）` : '無資料',
      rawValue: marginDiff20dPct,
      weight: 6,
      score: marginDiff20dPct != null ? linearMap(marginDiff20dPct, -8, 8) : null,
      formula: '近20日融資餘額增減率：-8%（散戶退場）計0分，+8%（散戶擴張槓桿）計100分',
      plainExplain: '融資是散戶向券商借錢買股的金額。融資快速暴增代表散戶追價開槓桿、籌碼較浮動；融資大幅減肥代表槓桿資金退場。',
      source: '證交所信用交易統計 (MI_MARGN)',
      date: marketMargin20d[marketMargin20d.length - 1]?.date || latestDataDate
    },
    {
      id: 'ind_11',
      num: '11',
      title: '大盤整戶融資維持率',
      valueText: '無資料（證交所公開 API 未直接揭露全市場整戶維持率）',
      rawValue: null,
      weight: 0, // Honest rule: when unavailable, explicitly mark 無資料 and redistribute/0 weight transparently
      nominalWeight: 4,
      score: null,
      formula: '官方公開免授權 API 未揭露全市場整戶維持率時誠實標示無資料，權重按比例由其餘有效指標分攤',
      plainExplain: '融資維持率＝股票市值 ÷ 融資借款金額。一般低於 130% 會收到追繳通知（斷頭風險）。因證交所公開日報未直接提供全市場整戶維持率彙總數，依誠實規則標示無資料、絕不編造。',
      source: '誠實標示（無公開官方彙總 API）',
      date: latestDataDate
    },
    {
      id: 'ind_12',
      num: '12',
      title: '外資台指期未平倉淨部位',
      valueText: foreignTxNetOi != null ? `${foreignTxNetOi > 0 ? '+' : ''}${foreignTxNetOi.toLocaleString()} 口` : '無資料',
      rawValue: foreignTxNetOi,
      weight: 6,
      score: foreignTxNetOi != null ? linearMap(foreignTxNetOi, -45000, 15000) : null,
      formula: '外資台指期淨空單 -45,000 口計 0 分（高度避險偏冷），+15,000 口計 100 分（偏熱）',
      plainExplain: foreignTxNetOi != null
        ? `外資持有大量台股現貨，常在期貨市場買賣台指期做避險或方向操作。目前外資台指期淨部位為 ${foreignTxNetOi.toLocaleString()} 口（負值代表淨空單避險部位）。`
        : '目前無法取得期交所外資台指期未平倉資料。',
      source: '臺灣期貨交易所盤後統計',
      date: taifexDate
    },
    {
      id: 'ind_13',
      num: '13',
      title: '大盤 14 日 RSI 強弱指標（v1.4）',
      valueText: twiiRsi14 != null ? `RSI(14) = ${twiiRsi14}` : '無資料',
      rawValue: twiiRsi14,
      weight: 7,
      score: twiiRsi14 != null ? linearMap(twiiRsi14, 25, 78) : null,
      formula: '14日RSI ≤ 25 計 0 分（超賣冰冷），50 約 47 分，≥ 78 計 100 分（超買過熱）',
      plainExplain: twiiRsi14 != null
        ? `RSI 衡量近 14 天漲勢與跌勢的相對力道（0~100）。目前為 ${twiiRsi14}，高於 70 代表短線買盤過熱，低於 30 代表短線賣壓宣洩偏冷。`
        : '無資料',
      source: '證交所加權指數計算 (v1.4 新增)',
      date: twiiLast?.date || latestDataDate
    },
    {
      id: 'ind_14',
      num: '14',
      title: 'CBOE VIX 恐慌指數（v1.4）',
      valueText: vixLast != null ? `${vixLast}` : '無資料',
      rawValue: vixLast,
      weight: 7,
      // Inverse mapping: VIX=35 is freezing panic (0), VIX=12 is extreme complacency/hot (100)
      score: vixLast != null ? clampScore(100 - linearMap(vixLast, 12, 35)) : null,
      formula: '反向計溫：VIX ≥ 35（極度恐慌）計 0 分，VIX = 20 約 65 分，VIX ≤ 12（極度安逸樂觀）計 100 分',
      plainExplain: vixLast != null
        ? `VIX 被稱為美股與全球股市恐慌指數。數字越低（如 12~15）代表市場越安逸樂觀（溫度偏高），飆破 30 代表全球市場劇烈恐慌（溫度冰冷）。目前為 ${vixLast}。`
        : '無資料',
      source: 'CBOE / Yahoo Finance (^VIX, v1.4 新增)',
      date: vixDate
    },
    {
      id: 'ind_15',
      num: '15',
      title: '美國 Fed 利率水準與方向（v1.4）',
      valueText: irxLast != null ? `短債基準殖利率 ${irxLast}%｜${fedDirectionLabel}` : '無資料',
      rawValue: irxLast,
      weight: 5,
      // Lower rate / cutting cycle -> looser liquidity (warmer), high rate + hiking -> tighter (cooler)
      score: (irxLast != null && fedDiff6m != null) ? clampScore(100 - linearMap(irxLast, 1.5, 5.5) * 0.5 - linearMap(fedDiff6m, -1.0, 1.0) * 0.5) : null,
      formula: '綜合利率絕對水位(1.5%~5.5%)與近半年升降息變化(-1%~+1%)反向衡量資金寬鬆熱度',
      plainExplain: irxLast != null
        ? `全球資金水龍頭看美國聯準會（Fed）。以高度貼近 Fed 基準利率的美國 13 週國庫券利率觀察，目前約 ${irxLast}%，屬於「${fedDirectionLabel}」。`
        : '無資料',
      source: '美國國庫券基準利率 (^IRX, v1.4 新增)',
      date: irxBars[irxBars.length - 1]?.date || latestDataDate
    }
  ];

  // Normalize weights among available indicators (those with score != null)
  // Fix nominal weights so sum of all 15 nominalWeights = 100%
  // Currently weights with ind_11=4 would sum to: 8+6+8+8+7+6+9+6+7+6+4+6+7+7+5 = 100!
  indicators15[10].weight = 4; // ind_11 nominal weight = 4%, sum of 15 weights = 100%!
  let activeWeightSum = 0;
  let weightedScoreSum = 0;
  for (const ind of indicators15) {
    if (ind.score != null) {
      activeWeightSum += ind.weight;
      weightedScoreSum += ind.score * ind.weight;
    }
  }
  const finalThermoScore = activeWeightSum > 0 ? clampScore(weightedScoreSum / activeWeightSum) : 50;
  const zoneInfo = getThermometerZone(finalThermoScore);

  // Back-calculate 1-Year Daily Thermometer History Curve (~245 trading days) using available daily historical series (^TWII, ^TWOII, ^VIX, ^IRX)
  const vixByDate = new Map(vixBars.map(b => [b.date, b.close]));
  const irxByDate = new Map(irxBars.map(b => [b.date, b.close]));
  const twoiiIdxByDate = new Map(twoiiBars.map((b, i) => [b.date, i]));
  const history1Y = [];
  const startHistIdx = Math.max(240, twiiBars.length - 250);
  let lastKnownVix = 18;
  let lastKnownIrx = 4.3;

  for (let i = startHistIdx; i < twiiBars.length; i++) {
    const b = twiiBars[i];
    if (vixByDate.has(b.date)) lastKnownVix = vixByDate.get(b.date);
    if (irxByDate.has(b.date)) lastKnownIrx = irxByDate.get(b.date);

    const subCloses = twiiCloses.slice(0, i + 1);
    const athSoFar = Math.max(...subCloses);
    const fromAth = ((b.close - athSoFar) / athSoFar) * 100;
    const m20 = calcSMA(subCloses, 20);
    const m60 = calcSMA(subCloses, 60);
    const m120 = calcSMA(subCloses, 120);
    const m240 = calcSMA(subCloses, 240);
    const rsi = calcRSI(subCloses.slice(-60), 14);
    const ret1m = i >= 21 ? ((b.close / twiiCloses[i - 21]) - 1) * 100 : 0;
    const ret3m = i >= 63 ? ((b.close / twiiCloses[i - 63]) - 1) * 100 : 0;

    let twoFromAth = fromAth;
    if (twoiiIdxByDate.has(b.date)) {
      const ti = twoiiIdxByDate.get(b.date);
      const tSub = twoiiCloses.slice(0, ti + 1);
      const tAth = Math.max(...tSub);
      twoFromAth = ((tSub[tSub.length - 1] - tAth) / tAth) * 100;
    }

    const s1 = linearMap(fromAth, -25, 0);
    const s2 = linearMap(twoFromAth, -28, 0);
    const s3 = (m20 && m60) ? ((linearMap(((b.close - m20) / m20) * 100, -6, 6) + linearMap(((b.close - m60) / m60) * 100, -10, 10)) / 2) : 50;
    const s4 = (m120 && m240) ? ((linearMap(((b.close - m120) / m120) * 100, -15, 18) + linearMap(((b.close - m240) / m240) * 100, -18, 25)) / 2) : 50;
    const s5 = linearMap(ret1m, -10, 10) * 0.4 + linearMap(ret3m, -15, 18) * 0.6;
    const s13 = rsi != null ? linearMap(rsi, 25, 78) : 50;
    const s14 = 100 - linearMap(lastKnownVix, 12, 35);
    const s15 = 100 - linearMap(lastKnownIrx, 1.5, 5.5);

    const dayScore = (i === twiiBars.length - 1)
      ? finalThermoScore
      : clampScore((s1 * 12 + s2 * 9 + s3 * 16 + s4 * 16 + s5 * 14 + s13 * 13 + s14 * 12 + s15 * 8) / 100);

    history1Y.push({
      date: b.date,
      score: dayScore,
      taiex: round(b.close, 2)
    });
  }

  const thermometerPayload = {
    version: 'v1.4 擴充版 15 指標口徑',
    versionNote: 'v1.4 起擴充新增「VIX 恐慌指數」、「美國 Fed 利率方向」、「大盤 14 日 RSI」共 15 項指標（總權重 100%，無資料項目透明排除並按比例重分配權重）。因計分口徑升級，本分數與舊版 12 指標口徑不可直接比較。',
    disclaimer: '本溫度計僅供客觀市場風險環境參考，嚴禁作為預測高低點、摸頭抄底或任何買賣決策之依據。',
    dataDate: latestDataDate,
    updatedAt: new Date().toISOString(),
    score: finalThermoScore,
    zone: zoneInfo.zone,
    zoneColor: zoneInfo.color,
    summary: zoneInfo.summary,
    taiexClose: twiiLast?.close ?? null,
    taiexChangePct: (twiiBars.length >= 2) ? round(((twiiLast.close / twiiBars[twiiBars.length - 2].close) - 1) * 100, 2) : null,
    taiexAth: twiiAth,
    taiexFromAthPct: twiiFromAthPct,
    tpexClose: twoiiLast?.close ?? null,
    tpexFromAthPct: twoiiFromAthPct,
    activeWeightSum,
    indicators: indicators15,
    history1Y,
    historyNote: '當日分數由全部可得之盤後指標加權計算；近 1 年歷史溫度曲線以具備完整日序列之大盤乖離、距高點、漲跌幅、RSI、VIX 與利率指標權重正規化回算，並自建置日起每日盤後累積完整 15 指標快照。'
  };

  // Write all output data files atomically
  const securitiesOutput = allSecArray
    .filter(s => s.isEtf || s.close != null)
    .map(s => ({
      code: s.code,
      name: s.name,
      market: s.market,
      isEtf: s.isEtf,
      section: s.section,
      industry: s.industry,
      listingDate: s.listingDate,
      dataDate: s.dataDate,
      open: s.open,
      high: s.high,
      low: s.low,
      close: s.close,
      change: s.change,
      changePct: s.changePct,
      volumeLots: s.volumeLots,
      avgVol20dLots: s.avgVol20dLots ?? null,
      dayTradeRatio: s.dayTradeRatio ?? null,
      tradeValue: s.tradeValue,
      pe: s.isEtf ? null : s.pe, // ETF PE strictly null -> displayed as "—"
      pb: s.pb,
      dividendYield: s.dividendYield,
      foreign1dLots: s.foreign1dLots ?? null,
      foreign5dLots: s.foreign5dLots ?? null,
      trust5dLots: s.trust5dLots ?? null,
      instTotal5dLots: s.instTotal5dLots ?? null,
      ma5: s.ma5 ?? null,
      ma10: s.ma10 ?? null,
      ma20: s.ma20 ?? null,
      ma60: s.ma60 ?? null,
      ma120: s.ma120 ?? null,
      ma240: s.ma240 ?? null,
      rsi14: s.rsi14 ?? null,
      belowMa60: Boolean(s.belowMa60),
      has60d: Boolean(s.has60d),
      returns: s.returns || {},
      volatility1Y: s.volatility1Y ?? null,
      maxDrawdown1Y: s.maxDrawdown1Y ?? null,
      crisisDrawdowns: s.crisisDrawdowns || {},
      screener: s.screener || null,
      firstBarDate: s.firstBarDate || null
    }));

  const metaPayload = {
    appVersion: 'v1.5.2',
    dataDate: latestDataDate,
    tdccDate,
    taifexDate,
    builtAt: new Date().toISOString(),
    updateScheduleNote: '盤後更新、今日資料約晚間 18:30 後換上（每日盤後自動檢查新上市／下市證券與 ETF）',
    totalSecurities: securitiesOutput.length,
    totalEtfs: etfFullRecords.length,
    totalStocks: securitiesOutput.filter(s => !s.isEtf).length,
    listedEtfs: etfFullRecords.filter(e => e.market === '上市').length,
    otcEtfs: etfFullRecords.filter(e => e.market === '上櫃').length
  };

  await Promise.all([
    fs.writeFile(path.join(DATA_DIR, 'meta.json'), JSON.stringify(metaPayload, null, 2)),
    fs.writeFile(path.join(DATA_DIR, 'securities.json'), JSON.stringify(securitiesOutput)),
    fs.writeFile(path.join(DATA_DIR, 'etfs.json'), JSON.stringify({
      dataDate: latestDataDate,
      count: etfFullRecords.length,
      categoryGroups: ETF_CATEGORY_GROUPS,
      etfs: etfFullRecords
    })),
    fs.writeFile(path.join(DATA_DIR, 'etf_holdings_snapshot.json'), JSON.stringify(newHoldingsSnap)),
    fs.writeFile(path.join(DATA_DIR, 'etf_holdings_changelog.json'), JSON.stringify(prevHoldingsChangelog)),
    fs.writeFile(path.join(DATA_DIR, 'nav_history.json'), JSON.stringify(navHistoryStore)),
    fs.writeFile(path.join(DATA_DIR, 'institutional_20d.json'), JSON.stringify({
      dataDate: recent20Dates[recent20Dates.length - 1] || latestDataDate,
      dates: recent20Dates,
      records: Object.fromEntries(instSummaryMap)
    })),
    fs.writeFile(path.join(DATA_DIR, 'margin_20d.json'), JSON.stringify({
      dataDate: recent20Dates[recent20Dates.length - 1] || latestDataDate,
      dates: recent20Dates,
      records: Object.fromEntries(marginSummaryMap)
    })),
    fs.writeFile(path.join(DATA_DIR, 'tdcc_holdings.json'), JSON.stringify({
      tdccDate,
      records: Object.fromEntries(tdccMap)
    })),
    fs.writeFile(path.join(DATA_DIR, 'fundamentals_cache.json'), JSON.stringify({
      updatedDate: latestDataDate,
      records: Object.fromEntries(fundBasicMap)
    })),
    fs.writeFile(path.join(DATA_DIR, 'dividend_calendar.json'), JSON.stringify({
      dataDate: latestDataDate,
      announcedUpcoming,
      estimatedProjections
    })),
    fs.writeFile(path.join(DATA_DIR, 'market_thermometer.json'), JSON.stringify(thermometerPayload, null, 2)),
    fs.writeFile(path.join(HIST_DIR, 'TAIEX.json'), JSON.stringify({ code: 'TAIEX', name: '發行量加權股價指數', bars: twiiBars }))
  ]);

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`=== 資料建置完成！耗時 ${elapsedSec} 秒 ===`);
  console.log(`  -> 總證券數: ${metaPayload.totalSecurities} (個股 ${metaPayload.totalStocks} + ETF ${metaPayload.totalEtfs} [上市 ${metaPayload.listedEtfs} / 上櫃 ${metaPayload.otcEtfs}])`);
  console.log(`  -> 配息行事曆已公告未來除息: ${announcedUpcoming.length} 筆, 歷史月份推估: ${estimatedProjections.length} 筆`);
  console.log(`  -> 大盤風險溫度計分數: ${thermometerPayload.score} 分 (${thermometerPayload.zone}) | 加權指數: ${thermometerPayload.taiexClose}`);
}

main().catch(err => {
  console.error('Fatal update error:', err);
  process.exit(1);
});
