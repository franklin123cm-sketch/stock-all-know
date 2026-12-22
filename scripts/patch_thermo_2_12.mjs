import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchText, fetchJson } from './lib/sitca_and_isin.mjs';
import { round, linearMap, clampScore, getThermometerZone } from './lib/quant_metrics.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');

function parseNum(v) {
  if (v == null) return null;
  const clean = String(v).replace(/<[^>]+>/g, '').replace(/,/g, '').replace(/%/g, '').replace(/\+/g, '').trim();
  if (!clean || clean === '-' || clean === '--') return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

// 1. Check TWSE official MI_INDEX for TAIEX
const miInd = await fetchJson('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?type=IND&response=json', { timeout: 15000 }).catch(() => null);
const indRows = miInd?.tables?.[0]?.data || [];
const taiexRow = indRows.find(r => String(r[0]).includes('發行量加權股價指數'));
console.log('Official TWSE TAIEX row:', taiexRow);

// 2. Fetch TPEx 5Y history via FinMind TaiwanStockPrice (data_id=TPEx) + official tpex_index
const [tpexFinMind, tpexNowArr] = await Promise.all([
  fetchJson('https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=TPEx&start_date=2021-01-01', { timeout: 15000 }).catch(() => null),
  fetchJson('https://www.tpex.org.tw/openapi/v1/tpex_index', { timeout: 15000 }).catch(() => [])
]);
const tpexLatest = tpexNowArr?.[tpexNowArr.length - 1] || (tpexFinMind?.data?.length ? { Close: tpexFinMind.data.at(-1).close } : null);
const tpexClose = parseNum(tpexLatest?.Close);
let tpexAth = tpexClose;
if (Array.isArray(tpexFinMind?.data) && tpexFinMind.data.length > 0) {
  for (const r of tpexFinMind.data) {
    const h = Number(r.max || r.close || 0);
    if (h > tpexAth) tpexAth = h;
  }
}
for (const r of (tpexNowArr || [])) {
  const h = parseNum(r.High || r.Close);
  if (h && h > tpexAth) tpexAth = h;
}
const tpexFromAthPct = (tpexClose && tpexAth) ? round(((tpexClose - tpexAth) / tpexAth) * 100, 2) : null;
console.log('TPEx:', { tpexClose, tpexAth, tpexFromAthPct });

// 3. Parse TAIFEX Foreign TX Futures Net Open Interest accurately
const taifexHtml = await fetchText('https://www.taifex.com.tw/cht/3/futContractsDate', 'utf-8', { timeout: 15000 }).catch(() => '');
let foreignTxNetOi = null;
const tableMatches = [...taifexHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
let inTxSection = false;
for (const m of tableMatches) {
  const cells = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
    .map(x => x[1].replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim());
  if (cells.some(c => c === '臺股期貨')) {
    inTxSection = true;
  } else if (inTxSection && cells.some(c => c.includes('期貨') && c !== '臺股期貨')) {
    break;
  }
  if (inTxSection && cells.some(c => c.startsWith('外資'))) {
    const fPos = cells.findIndex(c => c.startsWith('外資'));
    const nums = cells.slice(fPos + 1).map(parseNum).filter(n => n != null);
    console.log('TAIFEX TX Foreign nums:', nums);
    // [0]多方交易口數,[1]多方交易金額,[2]空方交易口數,[3]空方交易金額,[4]多空交易淨口數,[5]多空交易淨金額,
    // [6]未平倉多方口數,[7]未平倉多方金額,[8]未平倉空方口數,[9]未平倉空方金額,[10]未平倉多空淨口數,[11]未平倉多空淨金額
    if (nums.length >= 11) {
      foreignTxNetOi = nums[10];
    }
    break;
  }
}
console.log('Parsed foreignTxNetOi:', foreignTxNetOi);

// 4. Patch market_thermometer.json
const thermoPath = path.join(DATA_DIR, 'market_thermometer.json');
const thermo = JSON.parse(await fs.readFile(thermoPath, 'utf-8'));

if (tpexClose != null && tpexFromAthPct != null) {
  thermo.tpexClose = tpexClose;
  thermo.tpexFromAthPct = tpexFromAthPct;
  const ind2 = thermo.indicators.find(x => x.num === '02');
  if (ind2) {
    ind2.valueText = `${tpexClose.toLocaleString()} 點（距高點 ${tpexFromAthPct}%）`;
    ind2.rawValue = tpexFromAthPct;
    ind2.score = linearMap(tpexFromAthPct, -28, 0);
    ind2.plainExplain = `櫃買指數代表中小型本土股人氣，目前為 ${tpexClose} 點，距離近 5 年高點（${round(tpexAth, 2)} 點）約 ${Math.abs(tpexFromAthPct)}%，能觀察內資主力活躍程度。`;
    ind2.source = '櫃買中心盤後統計 / FinMind';
  }
}

if (foreignTxNetOi != null) {
  const ind12 = thermo.indicators.find(x => x.num === '12');
  if (ind12) {
    ind12.valueText = `${foreignTxNetOi > 0 ? '+' : ''}${foreignTxNetOi.toLocaleString()} 口`;
    ind12.rawValue = foreignTxNetOi;
    ind12.score = linearMap(foreignTxNetOi, -45000, 15000);
    ind12.plainExplain = `外資持有大量台股現貨，常在期貨市場買賣台指期做避險或方向操作。目前外資台指期未平倉淨部位為 ${foreignTxNetOi.toLocaleString()} 口（負值代表淨空單避險部位）。`;
  }
}

// Recompute weighted total score
let activeWeightSum = 0;
let weightedScoreSum = 0;
for (const ind of thermo.indicators) {
  if (ind.score != null) {
    activeWeightSum += ind.weight;
    weightedScoreSum += ind.score * ind.weight;
  }
}
thermo.activeWeightSum = activeWeightSum;
thermo.score = activeWeightSum > 0 ? clampScore(weightedScoreSum / activeWeightSum) : 50;
const z = getThermometerZone(thermo.score);
thermo.zone = z.zone;
thermo.zoneColor = z.color;
thermo.summary = z.summary;
if (thermo.history1Y?.length > 0) {
  thermo.history1Y[thermo.history1Y.length - 1].score = thermo.score;
}

await fs.writeFile(thermoPath, JSON.stringify(thermo, null, 2));
console.log('Updated market_thermometer.json! New score:', thermo.score, thermo.zone, 'activeWeightSum:', activeWeightSum);
