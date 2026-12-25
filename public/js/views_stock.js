import {
  AppState,
  apiGet,
  apiPost,
  isInWatchlist,
  toggleWatchlist,
  saveUserAlerts,
  fmtNum,
  fmtInt,
  fmtPct,
  colorCls,
  marketBadgeHtml,
  belowMa60TagHtml,
  esc,
  showToast
} from './state.js';
import { mountAutocomplete } from './autocomplete.js';
import {
  renderKlineWorkbenchSvg,
  renderMultiLineSvg,
  renderRadarSvg,
  exportTaskReportPng,
  exportTaskReportCsv,
  exportTaskReportHtml
} from './charts.js';

const STOCK_TABS = [
  { id: 'overview', label: '01 總覽(9面板)' },
  { id: 'kline', label: '02 K線工作台' },
  { id: 'momentum', label: '03 主力動能' },
  { id: 'institutional', label: '04 法人動向' },
  { id: 'pair', label: '05 雙股對比' },
  { id: 'backtest', label: '06 策略回測' },
  { id: 'alerts', label: '07 持倉警示' },
  { id: 'watchlist', label: '08 自選選股' },
  { id: 'report', label: '09 任務報告' },
  { id: 'starchain', label: '10 產業星鏈' },
  { id: 'peers', label: '11 產業比較' },
  { id: 'fundamental', label: '12 基本面' },
  { id: 'valuation', label: '13 財報估值' },
  { id: 'chiprisk', label: '14 籌碼風險' },
  { id: 'aieval', label: '15 AI研判' },
  { id: 'news', label: '16 相關新聞' }
];

let stockPayloadCache = null;
let klineUi = { sub: 'kd', overlay: 'ma', bars: 90 };
let pairUi = { codeB: '0050', period: '1y', data: null };
let btUi = { shortPeriod: 5, longPeriod: 20, years: 3, customResult: null };

export async function renderStockAnalysisView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  const code = AppState.currentStockCode || '2330';
  const tab = AppState.currentStockTab || 'overview';

  if (!stockPayloadCache || stockPayloadCache.security?.code !== code) {
    container.innerHTML = `<div class="card">正在載入 ${esc(code)} 盤後量化分析與 16 項工作台資料…</div>`;
    try {
      stockPayloadCache = await apiGet(`/api/stock/${encodeURIComponent(code)}`);
      btUi.customResult = null;
      if (pairUi.codeB === code) pairUi.codeB = code === '0050' ? '2330' : '0050';
      pairUi.data = null;
    } catch (err) {
      container.innerHTML = `<div class="card up">查無資料或載入失敗：${esc(err.message)}</div>`;
      return;
    }
  }

  const p = stockPayloadCache;
  const s = p.security;
  const ai = p.aiEval;
  const thSum = AppState.thermometerSummary;
  const watched = isInWatchlist(s.code);

  // Top Thermometer Summary Banner + v1.4 Positioning Copy (shown prominently on Overview)
  const topOverviewBannersHtml = tab === 'overview' ? `
    ${thSum ? `
      <div class="thermo-top-banner" id="overview-thermo-banner" title="點擊進入大盤風險溫度計完整 15 指標分析">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="badge" style="background:${esc(thSum.zoneColor || '#06b6d4')};color:#090e1a;font-weight:800;font-size:12.5px;padding:3px 9px;">
            🌡️ 大盤風險溫度：${thSum.score} 分（${esc(thSum.zone)}）
          </span>
          <span style="font-size:13px;color:#e2e8f0;font-weight:600;">
            加權指數 ${fmtNum(thSum.taiexClose, 2)}（距高點 ${fmtPct(thSum.taiexFromAthPct)}）— ${esc(thSum.summary)}
          </span>
        </div>
        <span style="font-size:12px;color:#7dd3fc;font-weight:700;white-space:nowrap;">查看 15 項指標詳情 →</span>
      </div>
    ` : ''}
    <div class="positioning-quote">
      「AI 不幫你猜明天漲跌，它只幫你看清楚，你到底買了什麼。看懂風險，比猜中漲跌更重要。」
    </div>
  ` : '';

  // Persistent Stock Header (with constant Data Date + 18:30 update notice + Below 60MA Tag + ETF Detail jump!)
  const stockHeaderHtml = `
    <div class="card" style="padding:13px 16px;">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:22px;font-weight:900;color:#7dd3fc;font-family:Consolas,monospace;">${esc(s.code)}</span>
            <h2 style="margin:0;font-size:20px;font-weight:800;">${esc(s.name)}</h2>
            ${marketBadgeHtml(s)}
            ${!s.isEtf && s.industry ? `<span class="badge" style="background:rgba(255,255,255,0.06);color:#cbd5e1;">${esc(s.industry)}</span>` : ''}
            ${belowMa60TagHtml(s)}
          </div>
          <div style="font-size:12px;color:#94a3b8;margin-top:5px;">
            📅 <strong>盤後資料日期：${esc(p.dataDate)}</strong> ｜ <span style="color:#7dd3fc;">盤後更新、今日資料約晚間 18:30 後換上</span> ｜ 來源：證交所／櫃買中心／集保／公開財報
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <div style="text-align:right;">
            <div class="${colorCls(s.change)}" style="font-size:24px;font-weight:900;font-family:Consolas,monospace;">
              ${fmtNum(s.close, 2)}
              <span style="font-size:14px;">${s.change > 0 ? '+' : ''}${fmtNum(s.change, 2, '0.00')} (${fmtPct(s.changePct)})</span>
            </div>
            <div style="font-size:11.5px;color:#94a3b8;">
              季線(60MA)：${fmtNum(s.ma60, 2, '資料不足')} ｜ 成交量：${fmtInt(s.volumeLots)} 張
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" id="stk-watch-btn" class="ghost-btn sm">${watched ? '★ 已自選' : '☆ 加自選'}</button>
            ${s.isEtf ? `<button type="button" id="stk-jump-etf-btn" class="btn sm accent">◈ 跳回 ETF 詳情頁 →</button>` : ''}
          </div>
        </div>
      </div>

      <!-- 16 Function Sub-tabs -->
      <div class="subtabs-bar">
        ${STOCK_TABS.map(t => `
          <button type="button" class="subtab-pill ${tab === t.id ? 'active' : ''}" data-st-tab="${t.id}">${esc(t.label)}</button>
        `).join('')}
      </div>
    </div>
  `;

  let bodyHtml = '';
  if (tab === 'overview') bodyHtml = renderTab01Overview(p);
  else if (tab === 'kline') bodyHtml = renderTab02Kline(p);
  else if (tab === 'momentum') bodyHtml = renderTab03Momentum(p);
  else if (tab === 'institutional') bodyHtml = renderTab04Institutional(p);
  else if (tab === 'pair') bodyHtml = await renderTab05Pair(p);
  else if (tab === 'backtest') bodyHtml = renderTab06Backtest(p);
  else if (tab === 'alerts') bodyHtml = renderTab07Alerts(p);
  else if (tab === 'watchlist') bodyHtml = renderTab08Watchlist(p);
  else if (tab === 'report') bodyHtml = renderTab09Report(p);
  else if (tab === 'starchain') bodyHtml = renderTab10StarChain(p);
  else if (tab === 'peers') bodyHtml = renderTab11Peers(p);
  else if (tab === 'fundamental') bodyHtml = renderTab12Fundamental(p);
  else if (tab === 'valuation') bodyHtml = renderTab13Valuation(p);
  else if (tab === 'chiprisk') bodyHtml = renderTab14ChipRisk(p);
  else if (tab === 'aieval') bodyHtml = renderTab15AiEval(p);
  else if (tab === 'news') bodyHtml = renderTab16News(p);

  container.innerHTML = topOverviewBannersHtml + stockHeaderHtml + `<div id="stock-tab-body" style="margin-top:12px;">${bodyHtml}</div>`;

  // Bind common header events
  document.getElementById('overview-thermo-banner')?.addEventListener('click', () => {
    navigateFn('market-thermometer');
  });

  document.getElementById('stk-watch-btn')?.addEventListener('click', (ev) => {
    const nowIn = toggleWatchlist(s.code);
    ev.currentTarget.textContent = nowIn ? '★ 已自選' : '☆ 加自選';
    if (tab === 'watchlist') renderStockAnalysisView(container, navigateFn);
  });

  document.getElementById('stk-jump-etf-btn')?.addEventListener('click', () => {
    AppState.previousRoute = { view: 'etf-home' };
    navigateFn('etf-detail', { code: s.code });
  });

  container.querySelectorAll('[data-st-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      navigateFn('stock', { code: s.code, tab: btn.getAttribute('data-st-tab') });
    });
  });

  container.querySelectorAll('[data-goto-tab]').forEach(el => {
    el.addEventListener('click', () => {
      navigateFn('stock', { code: s.code, tab: el.getAttribute('data-goto-tab') });
    });
  });

  // Bind tab-specific interactive controls
  bindTabSpecificEvents(tab, p, container, navigateFn);
}

/* ==================== 16 PANELS RENDERERS ==================== */

function renderTab01Overview(p) {
  const s = p.security;
  const ai = p.aiEval;
  const tech = p.technical?.latest || {};
  const cone = p.technical?.volatilityCone;
  const inst5 = p.institutional?.d5 || { foreignLots: s.foreign5dLots || 0, trustLots: s.trust5dLots || 0, dealerLots: 0, totalLots: s.instTotal5dLots || 0 };
  const tdcc = p.tdcc;
  const h20 = cone?.horizons?.find(h => h.days === 20) || cone?.horizons?.[cone.horizons.length - 1];

  return `
    <div class="overview-9-grid">
      <!-- 01 價格與均線位置 -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span class="panel-num">01｜價格與均線位置</span>
            ${belowMa60TagHtml(s) || '<span style="font-size:11px;color:#34d399;">季線之上/常態</span>'}
          </div>
          <div style="font-size:12.5px;display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:8px;">
            <div>5日線 (週)：<strong>${fmtNum(s.ma5, 2)}</strong></div>
            <div>10日線：<strong>${fmtNum(s.ma10, 2)}</strong></div>
            <div>20日線 (月)：<strong>${fmtNum(s.ma20, 2)}</strong></div>
            <div>60日線 (季)：<strong>${fmtNum(s.ma60, 2)}</strong></div>
            <div>120日線 (半年)：<strong>${fmtNum(s.ma120, 2)}</strong></div>
            <div>240日線 (年)：<strong>${fmtNum(s.ma240, 2)}</strong></div>
          </div>
        </div>
        <button type="button" class="ghost-btn sm" data-goto-tab="kline" style="margin-top:10px;width:100%;">打開 K 線工作台 →</button>
      </div>

      <!-- 02 透明規則評分雷達 -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="panel-num">02｜透明規則五維評分</span>
            <strong style="color:#38bdf8;font-size:15px;">總分 ${ai.totalScore} / 100</strong>
          </div>
          ${renderRadarSvg(ai.radar)}
        </div>
        <div style="font-size:11px;color:#64748b;text-align:center;">公開量化規則計分・非黑盒模型・非買賣建議</div>
      </div>

      <!-- 03 技術動能摘要 -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="panel-num">03｜技術動能摘要</span>
            <span style="font-size:11.5px;color:#94a3b8;">KD / RSI / MACD</span>
          </div>
          <div style="font-size:13px;display:flex;flex-direction:column;gap:6px;">
            <div style="display:flex;justify-content:space-between;background:var(--bg-card-alt);padding:6px 9px;border-radius:6px;">
              <span>KD (9,3,3)</span>
              <strong>K=${fmtNum(tech.k, 1)} ／ D=${fmtNum(tech.d, 1)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;background:var(--bg-card-alt);padding:6px 9px;border-radius:6px;">
              <span>RSI (14日)</span>
              <strong>${fmtNum(tech.rsi14, 1)}</strong>
            </div>
            <div style="display:flex;justify-content:space-between;background:var(--bg-card-alt);padding:6px 9px;border-radius:6px;">
              <span>MACD 柱狀 (OSC)</span>
              <strong class="${colorCls(tech.macdHist)}">${fmtNum(tech.macdHist, 2)}</strong>
            </div>
          </div>
        </div>
        <div style="font-size:11.5px;color:#94a3b8;margin-top:8px;">
          狀態：${(tech.k || 50) > (tech.d || 50) ? 'K 值位於 D 值上方' : 'K 值位於 D 值下方'}｜RSI ${(tech.rsi14 || 50) > 70 ? '短線偏熱' : ((tech.rsi14 || 50) < 30 ? '短線超賣' : '中性區間')}
        </div>
      </div>

      <!-- 04 三大法人近 5 日動向 -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="panel-num">04｜三大法人近 5 日累計</span>
            <span style="font-size:11px;color:#94a3b8;">單位：張</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;font-size:13px;">
            <div style="display:flex;justify-content:space-between;"><span>外資買賣超：</span><strong class="${colorCls(inst5.foreignLots)}">${inst5.foreignLots > 0 ? '+' : ''}${fmtInt(inst5.foreignLots)} 張</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>投信買賣超：</span><strong class="${colorCls(inst5.trustLots)}">${inst5.trustLots > 0 ? '+' : ''}${fmtInt(inst5.trustLots)} 張</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>自營商買賣超：</span><strong class="${colorCls(inst5.dealerLots)}">${inst5.dealerLots > 0 ? '+' : ''}${fmtInt(inst5.dealerLots)} 張</strong></div>
            <div style="display:flex;justify-content:space-between;padding-top:4px;border-top:1px solid var(--border);"><span>三大法人合計：</span><strong class="${colorCls(inst5.totalLots)}">${inst5.totalLots > 0 ? '+' : ''}${fmtInt(inst5.totalLots)} 張</strong></div>
          </div>
        </div>
        <button type="button" class="ghost-btn sm" data-goto-tab="institutional" style="margin-top:8px;width:100%;">查看 20 日法人明細 →</button>
      </div>

      <!-- 05 主力與量能大戶結構 -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="panel-num">05｜量能與集保千張大戶</span>
            <span style="font-size:11px;color:#94a3b8;">集保日 ${esc(p.tdccDate)}</span>
          </div>
          <div style="font-size:13px;display:flex;flex-direction:column;gap:5px;">
            <div>今日量 / 20日均量：<strong>${fmtInt(s.volumeLots)}</strong> ／ ${fmtInt(s.avgVol20dLots)} 張</div>
            <div>集保總股東人數：<strong>${tdcc ? fmtInt(tdcc.totalHolders) + ' 人' : '無資料'}</strong></div>
            <div>千張大戶持股比：<strong style="color:#7dd3fc;">${tdcc ? fmtNum(tdcc.big1000Pct, 2) + '%' : '無資料'}</strong>（${tdcc ? fmtInt(tdcc.big1000Holders) + ' 人' : '—'}）</div>
            <div>10張以下散戶比：<strong>${tdcc ? fmtNum(tdcc.retailUnder10Pct, 2) + '%' : '無資料'}</strong></div>
          </div>
        </div>
        <button type="button" class="ghost-btn sm" data-goto-tab="momentum" style="margin-top:8px;width:100%;">查看主力動能 →</button>
      </div>

      <!-- 06 波動區間分析 (v1.4 MANDATORY RENAME from 統計路徑推估!) -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <span class="panel-num">06｜波動區間分析</span>
            <span class="badge" style="background:rgba(245,158,11,0.16);color:#fde68a;">歷史波動參考・非價格預測</span>
          </div>
          ${cone && h20 ? `
            <div style="font-size:12.5px;color:#cbd5e1;margin-top:4px;">
              <div>近 60 日年化波動率：<strong>${fmtNum(cone.annualVolPct, 2)}%</strong></div>
              <div style="margin-top:5px;padding:6px 8px;background:var(--bg-card-alt);border-radius:6px;">
                <div>20 交易日 ±1σ 常態波動區間：</div>
                <strong style="color:#38bdf8;font-family:Consolas,monospace;font-size:14px;">${fmtNum(h20.sigma1Low, 2)} ～ ${fmtNum(h20.sigma1High, 2)}</strong>
                <div style="font-size:11px;color:#94a3b8;margin-top:2px;">±2σ 寬幅區間：${fmtNum(h20.sigma2Low, 2)} ～ ${fmtNum(h20.sigma2High, 2)}</div>
              </div>
            </div>
          ` : `<div style="color:#94a3b8;font-size:12.5px;">歷史交易日不足以計算波動區間</div>`}
        </div>
        <div style="font-size:11px;color:#94a3b8;margin-top:8px;">標明：此為歷史標準差波動參考區間，絕非未來價格漲跌預測。</div>
      </div>

      <!-- 07 估值與殖利率快照 -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="panel-num">07｜估值與殖利率</span>
            <span style="font-size:11.5px;color:#fbbf24;font-weight:700;">判定：${esc(ai.valuationVerdict)}</span>
          </div>
          <div style="font-size:13px;display:flex;flex-direction:column;gap:5px;">
            <div style="display:flex;justify-content:space-between;"><span>本益比 (PE)：</span><strong>${s.isEtf ? '—' : fmtNum(s.pe, 2, '無資料')}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>股價淨值比 (PB)：</span><strong>${s.isEtf ? (s.etfNav ? `淨值 ${fmtNum(s.etfNav, 2)}` : '—') : fmtNum(s.pb, 2, '無資料')}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>現金殖利率：</span><strong style="color:#fbbf24;">${s.dividendYield != null ? fmtNum(s.dividendYield, 2) + '%' : '無資料'}</strong></div>
          </div>
        </div>
        <button type="button" class="ghost-btn sm" data-goto-tab="fundamental" style="margin-top:8px;width:100%;">基本面與估值依據 →</button>
      </div>

      <!-- 08 含息績效快照 -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="panel-num">08｜各期含息報酬</span>
            <span class="badge badge-listed">含息還原口徑</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:12.5px;">
            <div style="background:var(--bg-card-alt);padding:5px 8px;border-radius:5px;">近 1 月：<strong class="${colorCls(s.returns?.m1)}">${fmtPct(s.returns?.m1, 2, '資料不足')}</strong></div>
            <div style="background:var(--bg-card-alt);padding:5px 8px;border-radius:5px;">近 3 月：<strong class="${colorCls(s.returns?.m3)}">${fmtPct(s.returns?.m3, 2, '資料不足')}</strong></div>
            <div style="background:var(--bg-card-alt);padding:5px 8px;border-radius:5px;">近 1 年：<strong class="${colorCls(s.returns?.y1)}">${fmtPct(s.returns?.y1, 2, '資料不足')}</strong></div>
            <div style="background:var(--bg-card-alt);padding:5px 8px;border-radius:5px;">近 5 年：<strong class="${colorCls(s.returns?.y5)}">${fmtPct(s.returns?.y5, 2, '未滿5年')}</strong></div>
          </div>
        </div>
        <div style="font-size:11px;color:#94a3b8;margin-top:8px;">配息再投入＋分割還原｜資料日：${esc(p.dataDate)}</div>
      </div>

      <!-- 09 風險回撤與回測快覽 -->
      <div class="panel-9-card">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="panel-num">09｜歷史回撤與風險觀察</span>
            <span style="font-size:11px;color:#94a3b8;">風控優先</span>
          </div>
          <div style="font-size:12.5px;display:flex;flex-direction:column;gap:5px;">
            <div>近 1 年含息最大回撤：<strong class="down">${fmtPct(s.maxDrawdown1Y)}</strong></div>
            <div>近 3 年含息最大回撤：<strong class="down">${fmtPct(s.maxDrawdown3Y, 2, '未滿3年')}</strong></div>
            <div>近 1 年年化波動度：<strong>${fmtPct(s.volatility1Y)}</strong></div>
          </div>
        </div>
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button type="button" class="ghost-btn sm" data-goto-tab="backtest" style="flex:1;">策略回測 →</button>
          <button type="button" class="ghost-btn sm" data-goto-tab="report" style="flex:1;">匯出報告 →</button>
        </div>
      </div>
    </div>
  `;
}

function renderTab02Kline(p) {
  const series = p.technical?.series || [];
  const last = p.technical?.latest || {};
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">02｜K 線技術工作台（紅漲綠跌・均線／布林／KD／MACD／RSI）</h3>
          <div class="card-sub">最新讀數（${esc(last.date || p.dataDate)}）：MA5=${fmtNum(last.ma5,2)}｜MA20=${fmtNum(last.ma20,2)}｜MA60=${fmtNum(last.ma60,2)}｜K=${fmtNum(last.k,1)} D=${fmtNum(last.d,1)}｜RSI14=${fmtNum(last.rsi14,1)}｜MACD柱=${fmtNum(last.macdHist,2)}</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="ghost-btn sm kl-ov ${klineUi.overlay === 'ma' ? 'active' : ''}" data-ov="ma">均線 (5/20/60MA)</button>
          <button type="button" class="ghost-btn sm kl-ov ${klineUi.overlay === 'bb' ? 'active' : ''}" data-ov="bb">布林通道 (20,2)</button>
          <span style="color:#334155;">|</span>
          ${[['kd','KD'],['macd','MACD'],['rsi','RSI'],['vol','成交量']].map(([k, lbl]) => `
            <button type="button" class="ghost-btn sm kl-sub ${klineUi.sub === k ? 'active' : ''}" data-sub="${k}">${lbl}</button>
          `).join('')}
          <span style="color:#334155;">|</span>
          ${[[60,'近60日'],[120,'近半年'],[240,'近1年']].map(([cnt, lbl]) => `
            <button type="button" class="ghost-btn sm kl-cnt ${klineUi.bars === cnt ? 'active' : ''}" data-cnt="${cnt}">${lbl}</button>
          `).join('')}
        </div>
      </div>
      <div class="chart-box">
        ${renderKlineWorkbenchSvg(series, klineUi.sub, klineUi.overlay, klineUi.bars)}
      </div>
    </div>
  `;
}

function renderTab03Momentum(p) {
  const s = p.security;
  const series = (p.technical?.series || []).slice(-120);
  const tdcc = p.tdcc;
  const volRatio = (s.volumeLots && s.avgVol20dLots) ? (s.volumeLots / s.avgVol20dLots).toFixed(2) : '—';
  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">03｜主力動能與能量潮（OBV ＋ 集保千張大戶籌碼）</h3>
        <span class="card-sub">資料日期：${esc(p.dataDate)}（集保統計日：${esc(p.tdccDate)}）</span>
      </div>
      <div class="kpi-row">
        <div class="kpi-box"><div class="kpi-label">今日成交量 / 20日均量比</div><div class="kpi-val">${volRatio} 倍</div><div class="kpi-sub">今日 ${fmtInt(s.volumeLots)} 張 / 均量 ${fmtInt(s.avgVol20dLots)} 張</div></div>
        <div class="kpi-box"><div class="kpi-label">集保千張大戶持股占比</div><div class="kpi-val" style="color:#38bdf8;">${tdcc ? fmtNum(tdcc.big1000Pct, 2) + '%' : '無資料'}</div><div class="kpi-sub">大戶人數：${tdcc ? fmtInt(tdcc.big1000Holders) + ' 人' : '—'}</div></div>
        <div class="kpi-box"><div class="kpi-label">中實戶 (100~1000張) 占比</div><div class="kpi-val">${tdcc ? fmtNum(tdcc.mid100To1000Pct, 2) + '%' : '無資料'}</div><div class="kpi-sub">集保結算所公開數據</div></div>
        <div class="kpi-box"><div class="kpi-label">散戶 (10張以下) 占比</div><div class="kpi-val">${tdcc ? fmtNum(tdcc.retailUnder10Pct, 2) + '%' : '無資料'}</div><div class="kpi-sub">總股東 ${tdcc ? fmtInt(tdcc.totalHolders) : '—'} 人</div></div>
      </div>
      <div class="chart-box">
        ${renderMultiLineSvg(series, [{ key: 'obv', label: 'OBV 累積能量潮 (張)', color: '#38bdf8' }], { yFormat: v => `${(v / 1000).toFixed(0)}k` })}
      </div>
    </div>
  `;
}

function renderTab04Institutional(p) {
  const inst = p.institutional;
  const daily = inst?.daily || [];
  let cumF = 0, cumT = 0, cumD = 0;
  const cumSeries = daily.map(d => {
    cumF += d.foreignLots;
    cumT += d.trustLots;
    cumD += d.dealerLots;
    return { date: d.date, cumF, cumT, cumD };
  });

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">04｜三大法人買賣超動向（近 20 交易日逐日與累積）</h3>
        <span class="card-sub">來源：證交所 T86／櫃買中心三大法人日報｜資料日：${esc(p.dataDate)}</span>
      </div>
      ${inst ? `
        <div class="kpi-row">
          <div class="kpi-box"><div class="kpi-label">近 1 日三大法人合計</div><div class="kpi-val ${colorCls(inst.d1?.totalLots)}">${inst.d1?.totalLots > 0 ? '+' : ''}${fmtInt(inst.d1?.totalLots)} 張</div><div class="kpi-sub">外資 ${fmtInt(inst.d1?.foreignLots)}｜投信 ${fmtInt(inst.d1?.trustLots)}</div></div>
          <div class="kpi-box"><div class="kpi-label">近 5 日三大法人累計</div><div class="kpi-val ${colorCls(inst.d5?.totalLots)}">${inst.d5?.totalLots > 0 ? '+' : ''}${fmtInt(inst.d5?.totalLots)} 張</div><div class="kpi-sub">外資 ${fmtInt(inst.d5?.foreignLots)}｜投信 ${fmtInt(inst.d5?.trustLots)}</div></div>
          <div class="kpi-box"><div class="kpi-label">近 20 日三大法人累計</div><div class="kpi-val ${colorCls(inst.d20?.totalLots)}">${inst.d20?.totalLots > 0 ? '+' : ''}${fmtInt(inst.d20?.totalLots)} 張</div><div class="kpi-sub">外資 ${fmtInt(inst.d20?.foreignLots)}｜投信 ${fmtInt(inst.d20?.trustLots)}</div></div>
        </div>
        <div class="chart-box" style="margin-bottom:12px;">
          ${renderMultiLineSvg(cumSeries, [
            { key: 'cumF', label: '外資近20日累積(張)', color: '#38bdf8' },
            { key: 'cumT', label: '投信近20日累積(張)', color: '#fb7185' },
            { key: 'cumD', label: '自營商近20日累積(張)', color: '#fbbf24' }
          ], { baseline: 0, yFormat: v => fmtInt(v) })}
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>交易日期</th><th class="num-col">外資(張)</th><th class="num-col">投信(張)</th><th class="num-col">自營商(張)</th><th class="num-col">單日合計(張)</th></tr></thead>
            <tbody>
              ${daily.slice().reverse().map(r => `
                <tr>
                  <td>${esc(r.date)}</td>
                  <td class="num-col ${colorCls(r.foreignLots)}">${r.foreignLots > 0 ? '+' : ''}${fmtInt(r.foreignLots)}</td>
                  <td class="num-col ${colorCls(r.trustLots)}">${r.trustLots > 0 ? '+' : ''}${fmtInt(r.trustLots)}</td>
                  <td class="num-col ${colorCls(r.dealerLots)}">${r.dealerLots > 0 ? '+' : ''}${fmtInt(r.dealerLots)}</td>
                  <td class="num-col ${colorCls(r.totalLots)}"><strong>${r.totalLots > 0 ? '+' : ''}${fmtInt(r.totalLots)}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div style="color:#94a3b8;">無三大法人買賣超資料</div>`}
    </div>
  `;
}

async function renderTab05Pair(p) {
  const codeA = p.security.code;
  if (!pairUi.data || pairUi.data.stockA?.code !== codeA) {
    try {
      pairUi.data = await apiPost('/api/stock/compare', {
        codeA,
        codeB: pairUi.codeB,
        period: pairUi.period
      });
    } catch {}
  }
  const d = pairUi.data;
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">05｜雙股對比（含息還原口徑・共同基準 = 100）</h3>
          <div class="card-sub">${esc(d?.note || '配息再投入＋分割還原')}｜資料日期：${esc(d?.dataDate || p.dataDate)}</div>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          ${[['3m','3個月'],['6m','6個月'],['1y','1年'],['3y','3年'],['5y','5年']].map(([k, lbl]) => `
            <button type="button" class="ghost-btn sm pair-p-btn ${pairUi.period === k ? 'active' : ''}" data-p="${k}">${lbl}</button>
          `).join('')}
        </div>
      </div>

      <div style="max-width:430px;margin-bottom:12px;" id="pair-select-mount"></div>

      ${d ? `
        <div class="chart-box" style="margin-bottom:12px;">
          ${renderMultiLineSvg(d.series || [], [
            { key: 'normA', label: `${d.stockA.code} ${d.stockA.name} (含息)`, color: '#38bdf8' },
            { key: 'normB', label: `${d.stockB.code} ${d.stockB.name} (含息)`, color: '#fb7185' }
          ], { baseline: 100, yFormat: v => v.toFixed(1) })}
        </div>
        <div style="font-size:12.5px;color:#cbd5e1;margin-bottom:10px;">
          對比期間：${esc(d.startDate)} ～ ${esc(d.endDate)} ｜ 兩檔日報酬相關係數：<strong>${d.correlation ?? '—'}</strong>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>對比指標（報酬皆為含息）</th><th>${esc(d.stockA.code)} ${esc(d.stockA.name)}</th><th>${esc(d.stockB.code)} ${esc(d.stockB.name)}</th></tr></thead>
            <tbody>
              <tr><th>最新收盤價</th><td>${fmtNum(d.stockA.close, 2)}</td><td>${fmtNum(d.stockB.close, 2)}</td></tr>
              <tr><th>近 3 月含息報酬</th><td class="${colorCls(d.stockA.returns?.m3)}">${fmtPct(d.stockA.returns?.m3)}</td><td class="${colorCls(d.stockB.returns?.m3)}">${fmtPct(d.stockB.returns?.m3)}</td></tr>
              <tr><th>近 1 年含息報酬</th><td class="${colorCls(d.stockA.returns?.y1)}"><strong>${fmtPct(d.stockA.returns?.y1)}</strong></td><td class="${colorCls(d.stockB.returns?.y1)}"><strong>${fmtPct(d.stockB.returns?.y1)}</strong></td></tr>
              <tr><th>近 5 年含息報酬</th><td class="${colorCls(d.stockA.returns?.y5)}">${fmtPct(d.stockA.returns?.y5, 2, '資料不足')}</td><td class="${colorCls(d.stockB.returns?.y5)}">${fmtPct(d.stockB.returns?.y5, 2, '資料不足')}</td></tr>
              <tr><th>年化波動度 (1Y)</th><td>${fmtPct(d.stockA.volatility1Y)}</td><td>${fmtPct(d.stockB.volatility1Y)}</td></tr>
              <tr><th>近 1 年最大回撤 (含息)</th><td class="down">${fmtPct(d.stockA.maxDrawdown1Y)}</td><td class="down">${fmtPct(d.stockB.maxDrawdown1Y)}</td></tr>
              <tr><th>本益比 / 殖利率</th><td>${d.stockA.isEtf ? '—' : fmtNum(d.stockA.pe, 2)} ／ ${fmtPct(d.stockA.dividendYield)}</td><td>${d.stockB.isEtf ? '—' : fmtNum(d.stockB.pe, 2)} ／ ${fmtPct(d.stockB.dividendYield)}</td></tr>
            </tbody>
          </table>
        </div>
      ` : ''}
    </div>
  `;
}

function renderTab06Backtest(p) {
  const bt = btUi.customResult || p.backtest;
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">06｜策略回測 vs「一直抱著不動」（v1.5.2 含息對照完整版）</h3>
          <div class="card-sub">資料日期：${esc(p.dataDate)} ｜ 來源：證交所／櫃買中心／Yahoo Finance 含息還原序列</div>
        </div>
      </div>

      <div class="form-row" style="background:var(--bg-card-alt);padding:12px;border-radius:8px;margin-bottom:12px;">
        <div class="field-group">
          <label>短均線天數</label>
          <select id="bt-short" class="select-ctrl">
            ${[5, 10, 20].map(n => `<option value="${n}" ${btUi.shortPeriod === n ? 'selected' : ''}>${n} 日均線</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label>長均線天數</label>
          <select id="bt-long" class="select-ctrl">
            ${[20, 60, 120].map(n => `<option value="${n}" ${btUi.longPeriod === n ? 'selected' : ''}>${n} 日均線</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label>回測年數</label>
          <select id="bt-years" class="select-ctrl">
            ${[1, 3, 5, 10].map(y => `<option value="${y}" ${btUi.years === y ? 'selected' : ''}>近 ${y} 年</option>`).join('')}
          </select>
        </div>
        <button type="button" id="bt-run-btn" class="btn">執行含息回測</button>
      </div>

      ${bt && !bt.error ? `
        <div class="info-banner">
          <div><strong>規則說明（v1.5.2）：</strong>${esc(bt.ruleSummary)}</div>
          <div style="margin-top:3px;"><strong>成本與口徑：</strong>${esc(bt.costNote)}（回測區間：${esc(bt.actualStartDate)} ～ ${esc(bt.actualEndDate)}）</div>
        </div>

        <!-- Side-by-Side Comparison Table featuring BOTH Max Drawdowns clearly side by side! -->
        <div class="table-scroll" style="margin-bottom:14px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>對照指標（期初本金 100 萬元・含息口徑）</th>
                <th style="color:#38bdf8;">均線趨勢策略（${btUi.shortPeriod}MA × ${btUi.longPeriod}MA）</th>
                <th style="color:#fbbf24;">一直抱著不動（買進持有・含息）</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>總報酬率（含息・扣成本）</th>
                <td class="${colorCls(bt.strategy.totalReturnPct)}"><strong>${fmtPct(bt.strategy.totalReturnPct)}</strong></td>
                <td class="${colorCls(bt.buyAndHold.totalReturnPct)}"><strong>${fmtPct(bt.buyAndHold.totalReturnPct)}</strong></td>
              </tr>
              <tr>
                <th>年化報酬率 (CAGR)</th>
                <td class="${colorCls(bt.strategy.cagrPct)}"><strong>${fmtPct(bt.strategy.cagrPct)}</strong></td>
                <td class="${colorCls(bt.buyAndHold.cagrPct)}"><strong>${fmtPct(bt.buyAndHold.cagrPct)}</strong></td>
              </tr>
              <tr style="background:rgba(244,63,94,0.08);">
                <th><strong>最大回撤 (Max Drawdown) 並列對照</strong></th>
                <td class="down" style="font-size:15px;"><strong>${fmtPct(bt.strategy.maxDrawdownPct)}</strong></td>
                <td class="down" style="font-size:15px;"><strong>${fmtPct(bt.buyAndHold.maxDrawdownPct)}</strong></td>
              </tr>
              <tr>
                <th>期末總資產（100 萬元起算）</th>
                <td><strong>${fmtInt(bt.strategy.finalEquity)} 元</strong></td>
                <td><strong>${fmtInt(bt.buyAndHold.finalEquity)} 元</strong></td>
              </tr>
              <tr>
                <th>進出趟數 / 勝率</th>
                <td>共 ${bt.strategy.tradeCount} 趟（勝率 ${bt.strategy.winRatePct}%）｜期末狀態：${bt.strategy.currentlyHolding ? '持有中' : '空手觀望'}</td>
                <td>期初買進後一直持有不動（1 趟）</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="chart-box" style="margin-bottom:12px;">
          ${renderMultiLineSvg(bt.curve || [], [
            { key: 'strategyNorm', label: `均線策略淨值 (基準100・最大回撤 ${fmtPct(bt.strategy.maxDrawdownPct)})`, color: '#38bdf8' },
            { key: 'buyHoldNorm', label: `一直抱著不動 (基準100・最大回撤 ${fmtPct(bt.buyAndHold.maxDrawdownPct)})`, color: '#fbbf24' }
          ], { baseline: 100, yFormat: v => v.toFixed(1) })}
        </div>

        <div class="honest-banner" style="margin-bottom:10px;">
          <strong>風險聲明：</strong>${esc(bt.disclaimer)}
        </div>

        <div class="table-scroll" style="max-height:240px;overflow-y:auto;">
          <table class="data-table">
            <thead><tr><th>訊號類型</th><th>進場日期</th><th class="num-col">進場收盤價</th><th>出場日期</th><th class="num-col">出場收盤價</th><th class="num-col">單趟含息損益(扣成本)</th></tr></thead>
            <tbody>
              ${(bt.trades || []).map(t => `
                <tr>
                  <td>${esc(t.type)}</td>
                  <td>${esc(t.entryDate)}</td>
                  <td class="num-col">${fmtNum(t.entryPrice, 2)}</td>
                  <td>${esc(t.exitDate || '—')}</td>
                  <td class="num-col">${fmtNum(t.exitPrice, 2)}</td>
                  <td class="num-col ${colorCls(t.returnPct)}">${fmtPct(t.returnPct)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div class="honest-banner">${esc(bt?.error || '歷史資料不足以回測')}</div>`}
    </div>
  `;
}

function renderTab07Alerts(p) {
  const s = p.security;
  const alerts = AppState.alerts || [];
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">07｜本機持倉警示觀察表（盤後收盤位置檢查）</h3>
          <div class="card-sub">設定觀察價位與季線位置提醒，資料僅存於本機瀏覽器；此為盤後位置提示，非盤中推播亦非買賣建議</div>
        </div>
      </div>

      <div class="form-row" style="background:var(--bg-card-alt);padding:12px;border-radius:8px;margin-bottom:14px;">
        <div class="field-group">
          <label>當前標的</label>
          <input type="text" class="input-ctrl" value="${esc(s.code)} ${esc(s.name)} (現價 ${fmtNum(s.close, 2)})" disabled />
        </div>
        <div class="field-group">
          <label>下檔風險觀察價 (低於提醒)</label>
          <input type="number" id="al-low" class="input-ctrl" style="width:135px;" value="${s.ma60 ? roundVal(s.ma60) : roundVal((s.close || 50) * 0.92)}" step="any" />
        </div>
        <div class="field-group">
          <label>上檔目標觀察價 (高於提醒)</label>
          <input type="number" id="al-high" class="input-ctrl" style="width:135px;" value="${roundVal((s.close || 50) * 1.12)}" step="any" />
        </div>
        <button type="button" id="al-add-btn" class="btn">＋儲存此標的警示</button>
      </div>

      ${alerts.length > 0 ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>標的</th><th class="num-col">最新收盤</th><th class="num-col">下檔觀察價</th><th class="num-col">上檔觀察價</th><th>盤後觸發與季線狀態</th><th>操作</th></tr></thead>
            <tbody>
              ${alerts.map((a, idx) => {
                const sec = AppState.secMap.get(a.code);
                const cur = sec?.close ?? null;
                let statusHtml = '<span style="color:#34d399;">位於觀察區間內</span>';
                if (cur != null && a.low && cur <= a.low) statusHtml = `<span class="badge" style="background:var(--warn-bg);color:var(--warn);">⚠️ 已觸及下檔觀察價 (${a.low})</span>`;
                else if (cur != null && a.high && cur >= a.high) statusHtml = `<span class="badge badge-new">🔔 已達上檔觀察價 (${a.high})</span>`;
                return `
                  <tr>
                    <td><strong>${esc(a.code)}</strong> ${esc(sec?.name || a.name || '')} ${belowMa60TagHtml(sec)}</td>
                    <td class="num-col">${fmtNum(cur, 2)}</td>
                    <td class="num-col">${fmtNum(a.low, 2)}</td>
                    <td class="num-col">${fmtNum(a.high, 2)}</td>
                    <td>${statusHtml}</td>
                    <td><button type="button" class="ghost-btn sm al-rm-btn" data-idx="${idx}">刪除</button></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div style="color:#94a3b8;">尚未設定任何持倉警示，可於上方直接新增。</div>`}
    </div>
  `;
}

function roundVal(n) { return Math.round((Number(n) || 0) * 100) / 100; }

/**
 * Tab 08: Shared Watchlist Table (v1.5.2 STRICT SPEC!)
 * - Must include 3 columns: 本益比 (ETF -> "—"), 殖利率 (ETF -> 整年配息殖利率), 外資買賣超（近 5 日累計，表頭標明期間與單位「張」）
 * - Must include 「跌破季線」 tag when close < 60MA (and has >= 60d data); NOT shown when above 60MA or < 60d data!
 * - Both Desktop AND Mobile must clearly display all 3 columns without horizontal page overflow!
 */
function renderTab08Watchlist() {
  const items = AppState.watchlist.map(code => AppState.secMap.get(code)).filter(Boolean);
  const dataDate = AppState.meta?.dataDate || '—';

  const fmtPeCell = (sec) => {
    if (sec.isEtf) return '—';
    return sec.pe != null ? fmtNum(sec.pe, 2) : '無資料';
  };
  const fmtYieldCell = (sec) => {
    if (sec.dividendYield != null && Number.isFinite(Number(sec.dividendYield))) {
      return fmtNum(sec.dividendYield, 2) + '%';
    }
    return '無資料';
  };
  const fmtForeign5dCell = (sec) => {
    if (sec.foreign5dLots == null || !Number.isFinite(Number(sec.foreign5dLots))) return '無資料';
    const v = Math.round(sec.foreign5dLots);
    return `${v > 0 ? '+' : ''}${fmtInt(v)}`;
  };

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">08｜共用自選股清單（個股與 ETF 同步・共 ${items.length} 檔）</h3>
          <div class="card-sub">盤後資料日期：<strong>${esc(dataDate)}</strong> ｜ ETF 無本益比標「—」，ETF 殖利率採整年配息殖利率；「跌破季線」僅於收盤價低於 60 日均線時提示位置，非買賣建議</div>
        </div>
      </div>

      <div style="max-width:460px;margin-bottom:14px;" id="wl-add-mount"></div>

      ${items.length > 0 ? `
        <!-- Desktop Full Table -->
        <div class="table-scroll watchlist-desktop-table">
          <table class="data-table">
            <thead>
              <tr>
                <th>代號 / 名稱（季線位置）</th>
                <th>市場</th>
                <th class="num-col">收盤價</th>
                <th class="num-col">漲跌幅</th>
                <th class="num-col">季線(60MA)</th>
                <th class="num-col">本益比</th>
                <th class="num-col">殖利率</th>
                <th class="num-col">外資買賣超(近5日累計，張)</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${items.map(sec => `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <strong style="color:#7dd3fc;font-family:Consolas,monospace;">${esc(sec.code)}</strong>
                      <strong>${esc(sec.name)}</strong>
                      ${belowMa60TagHtml(sec)}
                    </div>
                  </td>
                  <td>${marketBadgeHtml(sec)}</td>
                  <td class="num-col"><strong>${fmtNum(sec.close, 2)}</strong></td>
                  <td class="num-col ${colorCls(sec.changePct)}">${fmtPct(sec.changePct)}</td>
                  <td class="num-col">${fmtNum(sec.ma60, 2, '資料不足')}</td>
                  <td class="num-col">${fmtPeCell(sec)}</td>
                  <td class="num-col" style="color:#fbbf24;font-weight:600;">${fmtYieldCell(sec)}</td>
                  <td class="num-col ${colorCls(sec.foreign5dLots)}"><strong>${fmtForeign5dCell(sec)}</strong></td>
                  <td>
                    <div style="display:flex;gap:5px;">
                      <button type="button" class="btn sm wl-open-stock" data-code="${esc(sec.code)}">AI分析</button>
                      ${sec.isEtf ? `<button type="button" class="ghost-btn sm wl-open-etf" data-code="${esc(sec.code)}">ETF詳情</button>` : ''}
                      <button type="button" class="ghost-btn sm wl-rm-btn" data-code="${esc(sec.code)}">✕</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <!-- Mobile Zero-Overflow Cards (Displays PE, Yield, Foreign 5D Lots, and Below 60MA tag clearly on narrow screens without any horizontal overflow!) -->
        <div class="watchlist-mobile-cards">
          ${items.map(sec => `
            <div class="wl-m-card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
                <div style="min-width:0;">
                  <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                    <strong style="color:#7dd3fc;font-family:Consolas,monospace;font-size:14.5px;">${esc(sec.code)}</strong>
                    <strong style="font-size:14.5px;">${esc(sec.name)}</strong>
                    ${marketBadgeHtml(sec)}
                    ${belowMa60TagHtml(sec)}
                  </div>
                  <div style="font-size:11px;color:#94a3b8;margin-top:2px;">季線(60MA)：${fmtNum(sec.ma60, 2, '資料不足')}</div>
                </div>
                <div style="text-align:right;flex-shrink:0;">
                  <div class="${colorCls(sec.changePct)}" style="font-weight:800;font-family:Consolas,monospace;font-size:15px;">
                    ${fmtNum(sec.close, 2)} <span style="font-size:12px;">(${fmtPct(sec.changePct)})</span>
                  </div>
                </div>
              </div>

              <div class="wl-m-metrics">
                <div>
                  <div class="wl-m-cell-label">本益比</div>
                  <div class="wl-m-cell-val">${fmtPeCell(sec)}</div>
                </div>
                <div>
                  <div class="wl-m-cell-label">殖利率</div>
                  <div class="wl-m-cell-val" style="color:#fbbf24;">${fmtYieldCell(sec)}</div>
                </div>
                <div>
                  <div class="wl-m-cell-label">外資近5日(張)</div>
                  <div class="wl-m-cell-val ${colorCls(sec.foreign5dLots)}">${fmtForeign5dCell(sec)}</div>
                </div>
              </div>

              <div style="display:flex;gap:6px;justify-content:flex-end;">
                <button type="button" class="btn sm wl-open-stock" data-code="${esc(sec.code)}">AI分析</button>
                ${sec.isEtf ? `<button type="button" class="ghost-btn sm wl-open-etf" data-code="${esc(sec.code)}">ETF詳情</button>` : ''}
                <button type="button" class="ghost-btn sm wl-rm-btn" data-code="${esc(sec.code)}">移除</button>
              </div>
            </div>
          `).join('')}
        </div>
      ` : `<div style="padding:20px;text-align:center;color:#94a3b8;">目前自選股為空，請於上方輸入股票或 ETF 名稱／代號加入。</div>`}
    </div>
  `;
}

function renderTab09Report(p) {
  const s = p.security;
  const ai = p.aiEval;
  const fund = p.fundamentals;
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">09｜任務研究報告匯出（PNG 圖卡 ／ CSV 數據 ／ 離線 HTML）</h3>
          <div class="card-sub">資料日期：${esc(p.dataDate)} ｜ 報酬統一標明為配息再投入＋分割還原之「含息」口徑</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="exp-png-btn" class="btn">🖼️ 下載 PNG 圖卡</button>
          <button type="button" id="exp-csv-btn" class="ghost-btn">📊 下載 CSV 數據表</button>
          <button type="button" id="exp-html-btn" class="ghost-btn">🌐 下載離線 HTML 報告</button>
        </div>
      </div>

      <div style="background:var(--bg-card-alt);border:1px solid var(--border-light);border-radius:10px;padding:16px;">
        <h4 style="margin:0 0 8px;font-size:17px;color:#7dd3fc;">${esc(s.code)} ${esc(s.name)}（${esc(s.market)}${s.isEtf ? ' ETF' : ''}）盤後綜合摘要</h4>
        <div style="font-size:13px;color:#cbd5e1;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
          <div>• 收盤價：<strong>${fmtNum(s.close, 2)}</strong> (${fmtPct(s.changePct)}) ${belowMa60TagHtml(s)}</div>
          <div>• 60日季線 (MA60)：<strong>${fmtNum(s.ma60, 2)}</strong></div>
          <div>• 近1月 / 1年含息報酬：<strong>${fmtPct(s.returns?.m1)} ／ ${fmtPct(s.returns?.y1)}</strong></div>
          <div>• 近3年 / 5年含息報酬：<strong>${fmtPct(s.returns?.y3, 2, '資料不足')} ／ ${fmtPct(s.returns?.y5, 2, '資料不足')}</strong></div>
          <div>• 本益比 / 殖利率：<strong>${s.isEtf ? '—' : fmtNum(s.pe, 2)} ／ ${fmtPct(s.dividendYield)}</strong></div>
          <div>• 外資近 5 日買賣超：<strong>${fmtInt(s.foreign5dLots)} 張</strong></div>
          <div>• 自由現金流 / 負債比：<strong>${s.isEtf ? '—' : (fund?.fcfBillion != null ? fund.fcfBillion + ' 億' : '無資料')} ／ ${s.isEtf ? '—' : fmtPct(fund?.debtRatioPct)}</strong></div>
          <div>• 透明規則綜合評分：<strong>${ai.totalScore} / 100</strong>（估值判定：${esc(ai.valuationVerdict)}）</div>
        </div>
        <div style="margin-top:10px;font-size:12px;color:#94a3b8;">
          資料來源：臺灣證券交易所、證券櫃檯買賣中心、集保結算所與公開財報（${esc(p.dataDate)}）。本報告僅供參考，非投資建議。
        </div>
      </div>
    </div>
  `;
}

function renderTab10StarChain(p) {
  const cd = p.industryData?.chainNodes;
  if (!cd) return `<div class="card">無產業星鏈資料</div>`;

  if (cd.isEtfHoldingsChain) {
    return `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">10｜${esc(cd.industry)}（點擊台股節點直接切換分析）</h3>
        </div>
        <div class="grid-4">
          ${(cd.topHoldings || []).map(h => `
            <div style="padding:12px;background:var(--bg-card-alt);border:1px solid var(--border);border-radius:8px;cursor:${h.isTwStock ? 'pointer' : 'default'};" ${h.isTwStock ? `data-chain-jump="${esc(h.code)}"` : ''}>
              <div style="font-weight:800;color:#7dd3fc;">${esc(h.code)} ${esc(h.name)}</div>
              <div style="font-size:12px;color:#94a3b8;">權重 ${h.weight}%｜${esc(h.industry)}</div>
              ${h.close != null ? `<div class="${colorCls(h.changePct)}" style="margin-top:4px;font-family:Consolas,monospace;font-weight:700;">${fmtNum(h.close, 2)} (${fmtPct(h.changePct)})</div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  const renderTier = (label, groups, borderColor) => `
    <div style="padding:14px;background:var(--bg-card-alt);border-left:4px solid ${borderColor};border-radius:8px;margin-bottom:12px;">
      <div style="font-weight:800;color:#f8fafc;margin-bottom:8px;">${label}</div>
      ${(groups || []).map(g => `
        <div style="font-size:12px;color:#94a3b8;margin-bottom:6px;">${esc(g.role)}</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          ${(g.stocks || []).map(st => `
            <button type="button" class="ghost-btn" data-chain-jump="${esc(st.code)}" style="${st.code === p.security.code ? 'border-color:#38bdf8;background:rgba(56,189,248,0.2);' : ''}">
              <strong>${esc(st.code)} ${esc(st.name)}</strong>
              <span class="${colorCls(st.changePct)}" style="font-family:Consolas,monospace;">${fmtNum(st.close, 2)} (${fmtPct(st.changePct)})</span>
            </button>
          `).join('')}
        </div>
      `).join('')}
    </div>
  `;

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">10｜產業供應鏈星鏈圖（${esc(cd.industry)}・點擊任一公司節點直接切換分析）</h3>
      </div>
      ${renderTier('▲ 上游／核心材料與設計', cd.upstream, '#38bdf8')}
      ${renderTier('◆ 中游／核心製造與當前族群', cd.midstream, '#818cf8')}
      ${renderTier('▼ 下游／封測組裝與終端應用', cd.downstream, '#34d399')}
    </div>
  `;
}

function renderTab11Peers(p) {
  const peers = p.industryData?.peers || [];
  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">11｜同產業代表公司並排比較（${esc(p.industryData?.industry || '')}）</h3>
        <span class="card-sub">報酬率為含息還原口徑｜盤後日期：${esc(p.dataDate)}</span>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>代號 / 名稱</th>
              <th class="num-col">收盤價</th>
              <th class="num-col">當日漲跌</th>
              <th class="num-col">近1月(含息)</th>
              <th class="num-col">近1年(含息)</th>
              <th class="num-col">本益比</th>
              <th class="num-col">股價淨值比</th>
              <th class="num-col">殖利率</th>
              <th class="num-col">外資近5日(張)</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${peers.map(pr => `
              <tr style="${pr.code === p.security.code ? 'background:rgba(56,189,248,0.1);' : ''}">
                <td><strong>${esc(pr.code)} ${esc(pr.name)}</strong> ${belowMa60TagHtml(pr)}</td>
                <td class="num-col">${fmtNum(pr.close, 2)}</td>
                <td class="num-col ${colorCls(pr.changePct)}">${fmtPct(pr.changePct)}</td>
                <td class="num-col ${colorCls(pr.ret1m)}">${fmtPct(pr.ret1m)}</td>
                <td class="num-col ${colorCls(pr.ret1y)}"><strong>${fmtPct(pr.ret1y)}</strong></td>
                <td class="num-col">${pr.pe != null ? fmtNum(pr.pe, 2) : (p.security.isEtf ? '—' : '無資料')}</td>
                <td class="num-col">${fmtNum(pr.pb, 2)}</td>
                <td class="num-col">${fmtPct(pr.dividendYield)}</td>
                <td class="num-col ${colorCls(pr.foreign5dLots)}">${pr.foreign5dLots > 0 ? '+' : ''}${fmtInt(pr.foreign5dLots)}</td>
                <td><button type="button" class="ghost-btn sm" data-chain-jump="${esc(pr.code)}">切換</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderTab12Fundamental(p) {
  const s = p.security;
  const f = p.fundamentals;
  const ai = p.aiEval;

  if (s.isEtf) {
    return `
      <div class="card">
        <h3 class="card-title">12｜基本面指標說明（ETF 標的）</h3>
        <p style="color:#cbd5e1;">${esc(s.code)} ${esc(s.name)} 為一籃子資產組成的 ETF，無單一公司之營業收入、自由現金流或資產負債比。請點右上角「跳回 ETF 詳情頁」檢視其追蹤指數、基金規模、內扣費用與前十大成分股。</p>
      </div>
    `;
  }

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">12｜基本面與財務健康補強（v1.4：自由現金流、負債比、近 5 年營收成長＋估值結論）</h3>
          <div class="card-sub">資料來源：證交所／櫃買中心公開資訊觀測站財報彙總與 FinMind 歷史財報（拿不到之項目嚴守誠實規則標示「無資料」）</div>
        </div>
      </div>

      <!-- v1.4 Three Key Reinforced Fundamental Metrics -->
      <div class="grid-3" style="margin-bottom:14px;">
        <div class="kpi-box" style="border-color:rgba(56,189,248,0.35);">
          <div class="kpi-label">① 自由現金流 (FCF = 營業現金流 − 資本支出)</div>
          <div class="kpi-val ${colorCls(f?.fcfBillion)}">${f?.fcfBillion != null ? `${f.fcfBillion > 0 ? '+' : ''}${fmtNum(f.fcfBillion, 2)} 億元` : '無資料'}</div>
          <div class="kpi-sub">${f?.fcfPeriod ? `財報截止日：${esc(f.fcfPeriod)}（營業現金流 ${fmtNum(f.ocfBillion,1)}億 − 資本支出 ${fmtNum(f.capexBillion,1)}億）` : '公開財報未揭露或達查詢上限'}</div>
        </div>

        <div class="kpi-box" style="border-color:rgba(56,189,248,0.35);">
          <div class="kpi-label">② 資產負債比 (總負債 ÷ 總資產)</div>
          <div class="kpi-val">${f?.debtRatioPct != null ? fmtNum(f.debtRatioPct, 2) + '%' : '無資料'}</div>
          <div class="kpi-sub">${f?.bsPeriod ? `財報季度：${esc(f.bsPeriod)}（證交所／櫃買資產負債表）` : '無資料'}</div>
        </div>

        <div class="kpi-box" style="border-color:rgba(56,189,248,0.35);">
          <div class="kpi-label">③ 近 5 年營收成長率 (年複合 CAGR)</div>
          <div class="kpi-val ${colorCls(f?.revCagr5yPct)}">${f?.revCagr5yPct != null ? fmtPct(f.revCagr5yPct) : '無資料'}</div>
          <div class="kpi-sub">${esc(f?.revCagrNote || '掛牌未滿 5 年或外部額度受限時標無資料')}</div>
        </div>
      </div>

      <!-- Revenue & Profitability KPIs -->
      <div class="kpi-row">
        <div class="kpi-box"><div class="kpi-label">最新單月營收 (${esc(f?.revYm || '—')})</div><div class="kpi-val">${f?.monthlyRevK != null ? fmtNum(f.monthlyRevK / 1e5, 2) + ' 億元' : '無資料'}</div><div class="kpi-sub">月增率 MoM：${fmtPct(f?.revMomPct)}</div></div>
        <div class="kpi-box"><div class="kpi-label">單月營收年增率 (YoY)</div><div class="kpi-val ${colorCls(f?.revYoyPct)}">${fmtPct(f?.revYoyPct)}</div><div class="kpi-sub">累計營收年增：${fmtPct(f?.cumRevYoyPct)}</div></div>
        <div class="kpi-box"><div class="kpi-label">最新財報累計 EPS (${esc(f?.incPeriod || '—')})</div><div class="kpi-val">${f?.cumEps != null ? fmtNum(f.cumEps, 2) + ' 元' : '無資料'}</div></div>
        <div class="kpi-box"><div class="kpi-label">營業利益率</div><div class="kpi-val">${f?.opMarginPct != null ? fmtNum(f.opMarginPct, 2) + '%' : '無資料'}</div></div>
      </div>

      ${f?.recentMonthlyRevs?.length ? `
        <div class="chart-box" style="margin-bottom:14px;">
          ${renderMultiLineSvg(
            f.recentMonthlyRevs.map(r => ({ date: r.ym, revB: r.revB })),
            [{ key: 'revB', label: '單月營業收入 (億元)', color: '#38bdf8' }],
            { yFormat: v => `${v.toFixed(0)}億` }
          )}
        </div>
      ` : ''}

      <!-- v1.4 Concluding Valuation Verdict & Basis -->
      <div style="padding:13px 15px;border-radius:8px;background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.35);">
        <div style="font-size:15px;font-weight:800;color:#7dd3fc;">
          📌 目前估值區間判定：<span style="color:#fbbf24;">${esc(ai.valuationVerdict)}</span>
        </div>
        <div style="font-size:13px;color:#e2e8f0;margin-top:4px;line-height:1.6;">
          <strong>判定依據：</strong>${esc(ai.valuationBasis)}
        </div>
        <div style="font-size:11.5px;color:#94a3b8;margin-top:4px;">（註：估值區間僅反映目前股價相對歷史獲利與淨值之水位，不代表未來漲跌預測或買賣建議）</div>
      </div>

      <!-- Optional Personal FinMind Token Setting (Quota reminder support!) -->
      <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12px;color:#94a3b8;">
        <span>💡 FinMind 額度小幫手：免費未帶 Token 每小時 300 次，填入您免費註冊的 FinMind Token 可提升至 600 次／小時（僅存於本機）：</span>
        <div style="display:flex;gap:6px;">
          <input type="password" id="finmind-token-inp" class="input-ctrl" style="width:200px;padding:4px 8px;font-size:12px;" placeholder="選填個人 FinMind Token" value="${esc(AppState.finmindToken)}" />
          <button type="button" id="save-finmind-token-btn" class="ghost-btn sm">儲存 Token</button>
        </div>
      </div>
    </div>
  `;
}

function renderTab13Valuation(p) {
  const s = p.security;
  const ai = p.aiEval;
  // Derived trailing 4Q EPS from official Closing Price / TWSE PE if PE > 0
  const impliedEps = (!s.isEtf && s.pe && s.pe > 0 && s.close) ? (s.close / s.pe) : null;
  const multiples = [12, 16, 20, 25, 30];

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">13｜財報估值與本益比河流倍數帶參考</h3>
        <span class="card-sub">資料來源：證交所 BWIBBU_ALL ／ 櫃買中心本益比殖利率日報（${esc(p.dataDate)}）</span>
      </div>
      <div class="kpi-row">
        <div class="kpi-box"><div class="kpi-label">官方盤後本益比 (PE)</div><div class="kpi-val">${s.isEtf ? '—' : fmtNum(s.pe, 2, '無資料')}</div></div>
        <div class="kpi-box"><div class="kpi-label">股價淨值比 (PB)</div><div class="kpi-val">${fmtNum(s.pb, 2, '無資料')}</div></div>
        <div class="kpi-box"><div class="kpi-label">現金殖利率</div><div class="kpi-val" style="color:#fbbf24;">${fmtPct(s.dividendYield)}</div></div>
        <div class="kpi-box"><div class="kpi-label">規則估值結論</div><div class="kpi-val" style="color:#38bdf8;">${esc(ai.valuationVerdict)}</div></div>
      </div>
      ${impliedEps ? `
        <div style="margin-top:10px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:8px;">依近四季隱含每股盈餘（約 ${fmtNum(impliedEps, 2)} 元）換算之本益比倍數參考階梯（現價 ${fmtNum(s.close, 2)} 元）：</div>
          <div class="grid-4" style="grid-template-columns:repeat(5,minmax(0,1fr));">
            ${multiples.map(m => `
              <div class="kpi-box" style="${Math.abs((s.pe || 0) - m) <= 2.5 ? 'border-color:#38bdf8;background:rgba(56,189,248,0.12);' : ''}">
                <div class="kpi-label">${m} 倍本益比參考價</div>
                <div class="kpi-val" style="font-size:15px;">${fmtNum(impliedEps * m, 1)} 元</div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : `<div style="color:#94a3b8;font-size:13px;">${s.isEtf ? 'ETF 依資產淨值（NAV）評價，不適用本益比河流圖。' : '目前無正本益比資料可供換算倍數階梯。'}</div>`}
    </div>
  `;
}

function renderTab14ChipRisk(p) {
  const vp = p.technical?.volumeProfile || [];
  const s = p.security;
  const tdcc = p.tdcc;
  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">14｜籌碼成交量成本熱區（Volume Profile）與波動風險</h3>
        <span class="card-sub">統計近 120 交易日各價位區間累計成交量分布，最長橫條為市場密集換手成本區</span>
      </div>
      <div class="grid-2">
        <div>
          ${vp.slice().reverse().map(b => `
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:7px;font-size:12px;">
              <span style="width:112px;font-family:Consolas,monospace;color:${b.isPeakZone ? '#fbbf24' : '#cbd5e1'};font-weight:${b.isPeakZone ? '700' : '400'};">${esc(b.rangeLabel)}</span>
              <div style="flex:1;height:14px;background:#0b1120;border-radius:4px;overflow:hidden;">
                <div style="width:${b.pctOfPeak}%;height:100%;background:${b.isPeakZone ? '#fbbf24' : '#38bdf8'};"></div>
              </div>
              <span style="width:78px;text-align:right;font-family:Consolas,monospace;">${fmtInt(b.volumeLots)}張</span>
            </div>
          `).join('')}
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          <div class="kpi-box">
            <div class="kpi-label">籌碼與波動風險檢核</div>
            <div style="font-size:13px;color:#cbd5e1;margin-top:6px;line-height:1.7;">
              <div>• 現價相對季線：${s.belowMa60 ? '<strong style="color:#fbbf24;">跌破季線（位於近一季均價下方）</strong>' : '<strong style="color:#34d399;">位於季線上方或資料未滿60日</strong>'}</div>
              <div>• 近 1 年年化波動度：<strong>${fmtPct(s.volatility1Y)}</strong></div>
              <div>• 近 1 年含息最大回撤：<strong class="down">${fmtPct(s.maxDrawdown1Y)}</strong></div>
              <div>• 集保千張大戶占比：<strong>${tdcc ? fmtNum(tdcc.big1000Pct, 2) + '%' : '無資料'}</strong></div>
              <div>• 20 日日均成交量：<strong>${fmtInt(s.avgVol20dLots)} 張</strong>（${(s.avgVol20dLots || 0) < 300 ? '流動性偏低，留意買賣價差風險' : '流動性充裕'}）</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderTab15AiEval(p) {
  const ai = p.aiEval;
  const themes = [
    // 1. 技術面趨勢 — 琥珀橘
    { accent: '#f59e0b', title: '#fde68a', score: '#fbbf24', border: 'rgba(245,158,11,0.45)', bg: 'linear-gradient(145deg, rgba(245,158,11,0.14), rgba(23,33,58,0.92))' },
    // 2. 法人與大戶籌碼 — 亮紫
    { accent: '#a855f7', title: '#e9d5ff', score: '#c084fc', border: 'rgba(168,85,247,0.45)', bg: 'linear-gradient(145deg, rgba(168,85,247,0.14), rgba(23,33,58,0.92))' },
    // 3. 基本面與財務健康 — 翠綠
    { accent: '#10b981', title: '#a7f3d0', score: '#34d399', border: 'rgba(16,185,129,0.45)', bg: 'linear-gradient(145deg, rgba(16,185,129,0.14), rgba(23,33,58,0.92))' },
    // 4. 估值與波動風控 — 玫紅珊瑚
    { accent: '#f43f5e', title: '#fecdd3', score: '#fb7185', border: 'rgba(244,63,94,0.45)', bg: 'linear-gradient(145deg, rgba(244,63,94,0.14), rgba(23,33,58,0.92))' }
  ];
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">15｜AI 研判（100% 公開透明量化規則模型・綜合得分 ${ai.totalScore} / 100）</h3>
          <div class="card-sub">完整公開每一項維度權重與加減分觸發依據，不宣稱是任何人的專有黑盒 AI 模型</div>
        </div>
      </div>
      <div class="honest-banner">
        <strong>透明算法與非建議聲明：</strong>${esc(ai.algorithmNote)}
      </div>
      <div class="grid-2" style="gap:18px;margin-top:16px;">
        ${(ai.breakdown || []).map((b, idx) => {
          const t = themes[idx % themes.length];
          return `
            <div style="padding:20px 24px;min-height:175px;background:${t.bg};border:1px solid ${t.border};border-left:6px solid ${t.accent};border-radius:12px;display:flex;flex-direction:column;justify-content:flex-start;box-shadow:0 4px 16px rgba(0,0,0,0.22);">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid ${t.border};">
                <strong style="font-size:19px;font-weight:800;color:${t.title};letter-spacing:0.3px;">${esc(b.dimension)}（權重 ${esc(b.weight)}）</strong>
                <span style="font-family:Consolas,monospace;font-size:26px;font-weight:900;color:${t.score};white-space:nowrap;">${b.score} <span style="font-size:15px;font-weight:700;">分</span></span>
              </div>
              <ul style="margin:0;padding-left:22px;font-size:15.5px;color:#f1f5f9;line-height:1.85;">
                ${(b.details || []).map(d => `<li style="margin-bottom:5px;">${esc(d)}</li>`).join('')}
              </ul>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderTab16News(p) {
  const news = p.news || [];
  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">16｜相關財經新聞彙整（${esc(p.security.code)} ${esc(p.security.name)}）</h3>
        <span class="card-sub">來源：公開財經媒體新聞檢索（新聞觀點不代表本系統立場，亦不構成投資建議）</span>
      </div>
      ${news.length > 0 ? `
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${news.map(n => `
            <a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 13px;background:var(--bg-card-alt);border:1px solid var(--border);border-radius:8px;text-decoration:none;flex-wrap:wrap;">
              <div style="font-weight:600;color:#f1f5f9;">${esc(n.title)}</div>
              <div style="font-size:11.5px;color:#94a3b8;white-space:nowrap;">${esc(n.source)} ｜ ${esc(n.date)} ↗</div>
            </a>
          `).join('')}
        </div>
      ` : `<div style="color:#94a3b8;padding:14px 0;">目前無相關近期新聞或外部新聞源連線受限。</div>`}
    </div>
  `;
}

/* ==================== TAB EVENT BINDINGS ==================== */

function bindTabSpecificEvents(tab, p, container, navigateFn) {
  if (tab === 'kline') {
    container.querySelectorAll('.kl-ov').forEach(b => b.addEventListener('click', () => {
      klineUi.overlay = b.getAttribute('data-ov');
      renderStockAnalysisView(container, navigateFn);
    }));
    container.querySelectorAll('.kl-sub').forEach(b => b.addEventListener('click', () => {
      klineUi.sub = b.getAttribute('data-sub');
      renderStockAnalysisView(container, navigateFn);
    }));
    container.querySelectorAll('.kl-cnt').forEach(b => b.addEventListener('click', () => {
      klineUi.bars = Number(b.getAttribute('data-cnt'));
      renderStockAnalysisView(container, navigateFn);
    }));
  }

  if (tab === 'pair') {
    mountAutocomplete(document.getElementById('pair-select-mount'), {
      placeholder: '輸入第 2 檔對比個股或 ETF 代號／名稱（如 0050、2317、鴻海）…',
      buttonText: '切換對比',
      clearOnSelect: true,
      onSelect: (sec) => {
        pairUi.codeB = sec.code;
        pairUi.data = null;
        renderStockAnalysisView(container, navigateFn);
      }
    });
    container.querySelectorAll('.pair-p-btn').forEach(btn => btn.addEventListener('click', () => {
      pairUi.period = btn.getAttribute('data-p');
      pairUi.data = null;
      renderStockAnalysisView(container, navigateFn);
    }));
  }

  if (tab === 'backtest') {
    document.getElementById('bt-run-btn')?.addEventListener('click', async () => {
      const sP = Number(document.getElementById('bt-short')?.value) || 5;
      const lP = Number(document.getElementById('bt-long')?.value) || 20;
      const yrs = Number(document.getElementById('bt-years')?.value) || 3;
      if (sP >= lP) {
        showToast('短均線天數必須小於長均線天數');
        return;
      }
      btUi.shortPeriod = sP;
      btUi.longPeriod = lP;
      btUi.years = yrs;
      const res = await apiPost('/api/stock/backtest', { code: p.security.code, shortPeriod: sP, longPeriod: lP, years: yrs });
      btUi.customResult = res.backtest;
      renderStockAnalysisView(container, navigateFn);
    });
  }

  if (tab === 'alerts') {
    document.getElementById('al-add-btn')?.addEventListener('click', () => {
      const low = Number(document.getElementById('al-low')?.value) || null;
      const high = Number(document.getElementById('al-high')?.value) || null;
      const next = AppState.alerts.filter(x => x.code !== p.security.code);
      next.unshift({ code: p.security.code, name: p.security.name, low, high });
      saveUserAlerts(next);
      showToast(`已儲存 ${p.security.code} 盤後觀察警示`);
      renderStockAnalysisView(container, navigateFn);
    });
    container.querySelectorAll('.al-rm-btn').forEach(btn => btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-idx'));
      AppState.alerts.splice(idx, 1);
      saveUserAlerts(AppState.alerts);
      renderStockAnalysisView(container, navigateFn);
    }));
  }

  if (tab === 'watchlist') {
    mountAutocomplete(document.getElementById('wl-add-mount'), {
      placeholder: '輸入股票或 ETF 代號／名稱新增至共用自選股…',
      buttonText: '＋加入自選',
      clearOnSelect: true,
      onSelect: (sec) => {
        if (!isInWatchlist(sec.code)) {
          toggleWatchlist(sec.code);
          renderStockAnalysisView(container, navigateFn);
        } else {
          showToast(`${sec.code} 已在自選股清單中`);
        }
      }
    });
    container.querySelectorAll('.wl-open-stock').forEach(btn => btn.addEventListener('click', () => {
      navigateFn('stock', { code: btn.getAttribute('data-code'), tab: 'overview' });
    }));
    container.querySelectorAll('.wl-open-etf').forEach(btn => btn.addEventListener('click', () => {
      AppState.previousRoute = { view: 'stock' };
      navigateFn('etf-detail', { code: btn.getAttribute('data-code') });
    }));
    container.querySelectorAll('.wl-rm-btn').forEach(btn => btn.addEventListener('click', () => {
      toggleWatchlist(btn.getAttribute('data-code'));
      renderStockAnalysisView(container, navigateFn);
    }));
  }

  if (tab === 'report') {
    document.getElementById('exp-png-btn')?.addEventListener('click', () => exportTaskReportPng(p));
    document.getElementById('exp-csv-btn')?.addEventListener('click', () => exportTaskReportCsv(p));
    document.getElementById('exp-html-btn')?.addEventListener('click', () => exportTaskReportHtml(p));
  }

  if (tab === 'starchain' || tab === 'peers') {
    container.querySelectorAll('[data-chain-jump]').forEach(el => el.addEventListener('click', () => {
      navigateFn('stock', { code: el.getAttribute('data-chain-jump'), tab: 'overview' });
    }));
  }

  if (tab === 'fundamental') {
    document.getElementById('save-finmind-token-btn')?.addEventListener('click', () => {
      const val = (document.getElementById('finmind-token-inp')?.value || '').trim();
      AppState.finmindToken = val;
      localStorage.setItem('sak_finmind_token_v152', val);
      stockPayloadCache = null;
      showToast(val ? '已儲存 FinMind Token，將用於後續財報查詢' : '已清除 FinMind Token');
      renderStockAnalysisView(container, navigateFn);
    });
  }
}
