import {
  AppState,
  apiGet,
  apiPost,
  saveUserPortfolio,
  clearUserPortfolio,
  fmtNum,
  fmtInt,
  fmtPct,
  colorCls,
  esc,
  showToast
} from './state.js';
import { mountAutocomplete } from './autocomplete.js';
import {
  renderThermometerGaugeSvg,
  renderMultiLineSvg,
  renderMonthlyBarSvg
} from './charts.js';

/**
 * 1. 大盤風險溫度計 (v1.2 + v1.4 15 指標完整版)
 */
export async function renderMarketThermometerView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  container.innerHTML = `<div class="card">正在載入大盤風險溫度計 15 項盤後指標…</div>`;
  const th = await apiGet('/api/market-thermometer');

  const pitfalls = [
    {
      title: '① 看到市場過熱才追高衝進去',
      desc: '新聞最熱鬧、身邊人人都在聊股票時，通常溫度已偏高、正乖離較大。這時急著單筆追價，遇到正常技術回檔很容易心態受挫；分批布局往往比一次梭哈更安心。'
    },
    {
      title: '② 用融資借錢開槓桿放大波動',
      desc: '融資買股雖然上漲時賺得快，但只要遇到突發股災連續回檔，跌破維持率就會面臨追繳甚至被迫在最低點斷頭出場，沒有等回溫的本錢。'
    },
    {
      title: '③ 把全部身家單壓一檔股票或單一題材',
      desc: '再好的公司也可能遇到產業逆風或意外利空。分散到不同產業、市值型 ETF 或跨市場資產，晚上才睡得著覺。'
    },
    {
      title: '④ 誤以為「高配息率」就等於「穩賺錢」',
      desc: '配息在除息當天會從股價等額扣除，若沒有填息只是把左口袋的錢換到右口袋。評估長期績效一定要看「含息總報酬」，而不是只看殖利率數字。'
    },
    {
      title: '⑤ 以為「跌深冰冷」就等於「已經落底很便宜」',
      desc: '溫度計落在冰冷區只代表市場恐慌偏高、跌幅已深，絕不代表明天就會反彈落底；熊市中低溫可能持續一段時間，保留現金緩衝最重要。'
    }
  ];

  container.innerHTML = `
    <div class="card" style="background:linear-gradient(135deg,#121a2f,#162340);">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:20px;">🌡️ 大盤風險溫度計（0–100 五區環境評估）</h2>
          <div class="card-sub">盤後資料日期：<strong>${esc(th.dataDate)}</strong> ｜ 計分口徑：<strong>${esc(th.version)}</strong></div>
        </div>
        <span class="badge" style="background:rgba(245,158,11,0.16);color:#fde68a;padding:4px 10px;">僅供市場風險參考・嚴禁預測高低點或當作買賣建議</span>
      </div>

      <div class="grid-2" style="align-items:center;">
        <div>
          ${renderThermometerGaugeSvg(th.score, th.zone, th.zoneColor)}
        </div>
        <div>
          <div style="font-size:16px;font-weight:800;color:${esc(th.zoneColor)};margin-bottom:8px;">
            目前溫度：${th.score} 分（${esc(th.zone)}區）
          </div>
          <div style="font-size:14.5px;line-height:1.65;color:#f1f5f9;background:rgba(9,14,26,0.55);padding:12px 14px;border-radius:8px;border-left:4px solid ${esc(th.zoneColor)};">
            ${esc(th.summary)}
          </div>
          <div class="kpi-row" style="margin-top:12px;margin-bottom:0;">
            <div class="kpi-box">
              <div class="kpi-label">加權指數收盤</div>
              <div class="kpi-val ${colorCls(th.taiexChangePct)}" style="font-size:16px;">${fmtNum(th.taiexClose, 2)} (${fmtPct(th.taiexChangePct)})</div>
              <div class="kpi-sub">距近5年高點(${fmtNum(th.taiexAth, 2)})：<strong>${fmtPct(th.taiexFromAthPct)}</strong></div>
            </div>
            <div class="kpi-box">
              <div class="kpi-label">櫃買指數收盤</div>
              <div class="kpi-val" style="font-size:16px;">${fmtNum(th.tpexClose, 2)}</div>
              <div class="kpi-sub">距近5年高點：<strong>${fmtPct(th.tpexFromAthPct)}</strong></div>
            </div>
          </div>
        </div>
      </div>

      <div class="honest-banner" style="margin-top:12px;margin-bottom:0;">
        <strong>口徑變更標示（v1.4）：</strong>${esc(th.versionNote)} ${esc(th.disclaimer)}
      </div>
    </div>

    <!-- 15 Plain-Language Indicator Cards -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">15 項真實盤後風險指標白話拆解（有效權重合計 ${th.activeWeightSum}%）</h3>
        <span class="card-sub">每張卡片標示真實盤後數據、單項熱度分、資料日期與來源；拿不到之公開項目誠實標「無資料」</span>
      </div>
      <div class="grid-3">
        ${(th.indicators || []).map(ind => `
          <div class="panel-9-card" style="background:var(--bg-card-alt);">
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
                <span class="panel-num">#${esc(ind.num)}｜權重 ${ind.weight}%</span>
                <span class="badge" style="background:${ind.score != null ? 'rgba(56,189,248,0.16)' : 'rgba(148,163,184,0.16)'};color:${ind.score != null ? '#7dd3fc' : '#cbd5e1'};">
                  ${ind.score != null ? `單項 ${ind.score} 分` : '無資料(權重重分配)'}
                </span>
              </div>
              <div style="font-weight:800;font-size:14px;color:#f8fafc;margin-bottom:4px;">${esc(ind.title)}</div>
              <div style="font-family:Consolas,monospace;font-size:13px;font-weight:700;color:#38bdf8;background:rgba(9,14,26,0.6);padding:6px 8px;border-radius:6px;margin-bottom:8px;word-break:break-word;">
                ${esc(ind.valueText)}
              </div>
              <div style="font-size:12.5px;color:#cbd5e1;line-height:1.55;">
                ${esc(ind.plainExplain)}
              </div>
            </div>
            <div style="margin-top:10px;padding-top:7px;border-top:1px solid rgba(255,255,255,0.06);font-size:11px;color:#64748b;">
              <div>計分：${esc(ind.formula)}</div>
              <div>來源：${esc(ind.source)}（${esc(ind.date)}）</div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- 1-Year Historical Temperature Trend Chart -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">近 1 年大盤風險溫度歷史走勢圖（標示目前位置：${th.score} 分）</h3>
          <div class="card-sub">${esc(th.historyNote)}</div>
        </div>
      </div>
      <div class="chart-box">
        ${renderMultiLineSvg(th.history1Y || [], [
          { key: 'score', label: '大盤風險溫度 (0–100)', color: '#fbbf24' }
        ], { minY: 0, maxY: 100, baseline: 50, highlightEnd: true, yFormat: v => `${Math.round(v)}分` })}
      </div>
    </div>

    <!-- Transparent Weight & Formula Table -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">評分完全透明：15 指標權重與計分標準公開表</h3>
        <span class="card-sub">五區定義：0–20 冰冷 ｜ 21–40 偏冷 ｜ 41–60 中性 ｜ 61–80 偏熱 ｜ 81–100 過熱</span>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>編號</th><th>指標名稱</th><th class="num-col">設定權重</th><th class="num-col">今日單項分</th><th>公開映射規則</th></tr></thead>
          <tbody>
            ${(th.indicators || []).map(ind => `
              <tr>
                <td>#${esc(ind.num)}</td>
                <td><strong>${esc(ind.title)}</strong></td>
                <td class="num-col">${ind.weight}%</td>
                <td class="num-col">${ind.score != null ? `${ind.score} 分` : '無資料'}</td>
                <td style="white-space:normal;font-size:12px;color:#cbd5e1;">${esc(ind.formula)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <!-- Beginner Pitfalls Guide (溫和不說教) -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">🌱 投資新手常見五個小提醒（溫和避坑指南）</h3>
        <span class="card-sub">看懂市場溫度是為了保護自己，而不是拿來賭明天漲跌</span>
      </div>
      <div class="grid-2">
        ${pitfalls.map(p => `
          <div style="padding:12px 14px;background:var(--bg-card-alt);border:1px solid var(--border);border-radius:8px;">
            <div style="font-weight:700;color:#7dd3fc;margin-bottom:5px;">${esc(p.title)}</div>
            <div style="font-size:13px;color:#cbd5e1;line-height:1.6;">${esc(p.desc)}</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

/**
 * 2. 投資組合透視 X-Ray + 健檢 + 國家曝險 + 壓力測試 (v1.3 + v1.4)
 * Crucial Rule: Example button (0050+0056 各 50 萬) MUST NOT overwrite user's saved portfolio in localStorage!
 */
let portfolioWorkingItems = null;
let isViewingSamplePortfolio = false;
let addInputMode = 'amount'; // 'amount' | 'lots' | 'shares'

const SAMPLE_50_56_PORTFOLIO = [
  { code: '0050', mode: 'amount', value: 500000, avgCost: '' },
  { code: '0056', mode: 'amount', value: 500000, avgCost: '' }
];

export async function renderPortfolioXrayView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  if (portfolioWorkingItems === null) {
    if (AppState.savedPortfolio.length > 0) {
      portfolioWorkingItems = JSON.parse(JSON.stringify(AppState.savedPortfolio));
      isViewingSamplePortfolio = false;
    } else {
      // Load sample in preview workspace without saving to localStorage until user clicks Save
      portfolioWorkingItems = JSON.parse(JSON.stringify(SAMPLE_50_56_PORTFOLIO));
      isViewingSamplePortfolio = true;
    }
  }

  let xray = { empty: true };
  if (portfolioWorkingItems.length > 0) {
    try {
      xray = await apiPost('/api/portfolio/xray', { holdings: portfolioWorkingItems });
    } catch (err) {
      showToast(err.message);
    }
  }

  const s = xray.summary || {};
  const hc = xray.healthCheck || null;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:19px;">🩻 投資組合透視（X-Ray）＋ 健檢與壓力測試</h2>
          <div class="card-sub">🔒 隱私聲明：您的組合資料僅儲存於本機瀏覽器（localStorage），不會上傳外部雲端，重開本 App 仍在，亦可隨時一鍵清除刪除。</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" id="pf-load-sample-btn" class="ghost-btn sm">載入範例組合（0050＋0056 各50萬・不覆蓋已存）</button>
          ${isViewingSamplePortfolio && AppState.savedPortfolio.length > 0 ? `<button type="button" id="pf-restore-saved-btn" class="btn sm">↩ 切回我已儲存的組合 (${AppState.savedPortfolio.length}檔)</button>` : ''}
          <button type="button" id="pf-import-wl-btn" class="ghost-btn sm">★ 從自選股匯入</button>
          <button type="button" id="pf-save-btn" class="btn sm">💾 儲存組合</button>
          <button type="button" id="pf-clear-btn" class="ghost-btn sm" style="color:#fda4af;">🗑️ 清除全部</button>
        </div>
      </div>

      ${isViewingSamplePortfolio ? `
        <div class="info-banner">
          目前顯示<strong>「範例組合預覽（0050 元大台灣50 50萬元 ＋ 0056 元大高股息 50萬元）」</strong>${AppState.savedPortfolio.length > 0 ? '，您原本儲存的組合完好保留未被覆蓋，點右上角「切回我已儲存的組合」即可還原' : '，您可直接修改或點擊「儲存組合」保存'}。
        </div>
      ` : ''}

      <!-- Add Position Form -->
      <div style="background:var(--bg-card-alt);padding:12px;border-radius:8px;border:1px solid var(--border);">
        <div class="form-row">
          <div style="flex:1;min-width:250px;">
            <label style="font-size:12px;color:#94a3b8;font-weight:600;display:block;margin-bottom:4px;">新增個股或 ETF（代號或名稱自動完成）</label>
            <div id="pf-add-stock-mount"></div>
          </div>
          <div class="field-group">
            <label>輸入單位切換</label>
            <select id="pf-unit-select" class="select-ctrl">
              <option value="amount" ${addInputMode === 'amount' ? 'selected' : ''}>依市值金額 (元)</option>
              <option value="lots" ${addInputMode === 'lots' ? 'selected' : ''}>依張數 (1張=1000股)</option>
              <option value="shares" ${addInputMode === 'shares' ? 'selected' : ''}>依零股股數 (股)</option>
            </select>
          </div>
          <div class="field-group">
            <label id="pf-val-label">${addInputMode === 'amount' ? '投入/持有金額 (元)' : (addInputMode === 'lots' ? '持有張數 (張)' : '持有股數 (股)')}</label>
            <input type="number" id="pf-val-input" class="input-ctrl" style="width:135px;" value="${addInputMode === 'amount' ? '200000' : (addInputMode === 'lots' ? '5' : '1000')}" min="0.001" step="any" />
          </div>
          <div class="field-group">
            <label>平均成本 (元/股，選填)</label>
            <input type="number" id="pf-cost-input" class="input-ctrl" style="width:135px;" placeholder="選填算損益" min="0" step="any" />
          </div>
        </div>
      </div>

      <!-- Current Holdings Editable Table -->
      ${!xray.empty ? `
        <div class="table-scroll" style="margin-top:12px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>標的</th>
                <th>類型</th>
                <th class="num-col">最新市價</th>
                <th>持有數量 / 輸入值</th>
                <th class="num-col">目前市值</th>
                <th class="num-col">組合權重</th>
                <th>平均成本(選填)</th>
                <th class="num-col">未實現損益</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${xray.positions.map((p, idx) => `
                <tr>
                  <td><strong>${esc(p.code)}</strong> ${esc(p.name)}</td>
                  <td><span class="badge ${p.isEtf ? 'badge-etf' : 'badge-listed'}">${p.isEtf ? 'ETF' : '個股'}</span></td>
                  <td class="num-col">${fmtNum(p.price, 2)}</td>
                  <td>
                    <input type="number" class="input-ctrl pf-row-val" data-idx="${idx}" style="width:105px;padding:3px 7px;" value="${p.inputValue}" step="any" />
                    <span style="font-size:11.5px;color:#94a3b8;">${p.mode === 'amount' ? '元' : (p.mode === 'shares' ? '股' : '張')}（約 ${fmtNum(p.lots, 2)} 張）</span>
                  </td>
                  <td class="num-col"><strong>${fmtInt(p.marketValue)} 元</strong></td>
                  <td class="num-col" style="color:#7dd3fc;font-weight:700;">${fmtNum(p.weightPct, 1)}%</td>
                  <td>
                    <input type="number" class="input-ctrl pf-row-cost" data-idx="${idx}" style="width:92px;padding:3px 7px;" placeholder="選填" value="${p.avgCost ?? ''}" step="any" />
                  </td>
                  <td class="num-col ${colorCls(p.pnl)}">
                    ${p.pnl != null ? `${p.pnl > 0 ? '+' : ''}${fmtInt(p.pnl)} (${fmtPct(p.pnlPct)})` : '—'}
                  </td>
                  <td><button type="button" class="ghost-btn sm pf-rm-row" data-idx="${idx}">移除</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div style="padding:20px;text-align:center;color:#94a3b8;">目前組合尚無持股，請由上方輸入股票或 ETF 加入，或點擊「載入範例組合」。</div>`}
    </div>

    ${!xray.empty ? `
      <!-- Summary KPIs -->
      <div class="kpi-row">
        <div class="kpi-box">
          <div class="kpi-label">組合總市值</div>
          <div class="kpi-val">${fmtInt(s.totalMarketValue)} 元</div>
          <div class="kpi-sub">盤後資料日：${esc(xray.dataDate)}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">未實現損益（已填成本部位）</div>
          <div class="kpi-val ${colorCls(s.totalPnl)}">${s.hasAnyCost ? `${s.totalPnl > 0 ? '+' : ''}${fmtInt(s.totalPnl)} 元` : '未填成本'}</div>
          <div class="kpi-sub">${s.hasAnyCost ? `報酬率 ${fmtPct(s.totalPnlPct)}` : '於上方填入成本即可試算'}</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">組合加權殖利率 / 年配息</div>
          <div class="kpi-val" style="color:#fbbf24;">${fmtNum(s.weightedYieldPct, 2)}%</div>
          <div class="kpi-sub">預估年領約 ${fmtInt(s.estAnnualDividend)} 元（月均 ${fmtInt(s.estMonthlyAvgDividend)}）</div>
        </div>
        <div class="kpi-box">
          <div class="kpi-label">組合加權費用率</div>
          <div class="kpi-val">${fmtNum(s.weightedFeePct, 3)}%</div>
          <div class="kpi-sub">每年內扣約 ${fmtInt(s.totalMarketValue * s.weightedFeePct / 100)} 元</div>
        </div>
      </div>

      <!-- Holdings Weight Bar -->
      <div class="card">
        <div class="card-header"><h3 class="card-title">各持股部位權重分布圖</h3></div>
        <div style="display:flex;height:22px;border-radius:6px;overflow:hidden;margin-bottom:8px;">
          ${xray.positions.map((p, idx) => {
            const c = ['#38bdf8', '#fb7185', '#fbbf24', '#34d399', '#a78bfa', '#f472b6'][idx % 6];
            return `<div style="width:${p.weightPct}%;background:${c};" title="${esc(p.code)} ${esc(p.name)} ${p.weightPct}%"></div>`;
          }).join('')}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:12px;">
          ${xray.positions.map((p, idx) => {
            const c = ['#38bdf8', '#fb7185', '#fbbf24', '#34d399', '#a78bfa', '#f472b6'][idx % 6];
            return `<span><span style="display:inline-block;width:10px;height:10px;background:${c};border-radius:2px;margin-right:4px;"></span><strong>${esc(p.code)} ${esc(p.name)}</strong> ${p.weightPct}%</span>`;
          }).join('')}
        </div>
      </div>

      <!-- v1.4 Portfolio Health Check (Total Score + 4 Sub-scores + Issue List & Directions + Public Rules) -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🩺 投資組合健檢報告（綜合健檢總分：<span style="color:#38bdf8;font-size:20px;">${hc.totalScore}</span> / 100）</h3>
            <div class="card-sub">${esc(hc.ruleDisclaimer)}</div>
          </div>
        </div>
        <div class="grid-4" style="margin-bottom:14px;">
          ${Object.values(hc.subScores).map(sub => `
            <div class="kpi-box">
              <div class="kpi-label">${esc(sub.label)}（權重 25%）</div>
              <div class="kpi-val" style="color:${sub.score >= 75 ? '#34d399' : (sub.score >= 55 ? '#fbbf24' : '#fb7185')};">${sub.score} 分</div>
              <div class="kpi-sub" style="line-height:1.4;">${esc(sub.rule)}</div>
            </div>
          `).join('')}
        </div>

        <div style="font-weight:700;font-size:14px;margin-bottom:8px;">主要問題診斷與客觀改善思考方向（不推薦具體個股買賣）：</div>
        ${hc.issues?.length ? `
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${hc.issues.map(iss => `
              <div style="padding:10px 13px;background:var(--bg-card-alt);border-left:4px solid ${iss.severity === 'high' ? '#fb7185' : (iss.severity === 'medium' ? '#fbbf24' : '#38bdf8')};border-radius:6px;">
                <div style="font-weight:700;color:#f8fafc;">⚠️ ${esc(iss.title)}</div>
                <div style="font-size:12.5px;color:#cbd5e1;margin-top:3px;">${esc(iss.detail)}</div>
                <div style="font-size:12.5px;color:#7dd3fc;margin-top:4px;">💡 改善思考方向：${esc(iss.direction)}</div>
              </div>
            `).join('')}
          </div>
        ` : `<div style="color:#34d399;font-weight:600;">✓ 組合在個股、產業、區域與股債分散度上均相當均衡，未偵測到明顯集中度警訊。</div>`}
      </div>

      <!-- X-Ray Penetration: Single Stock Exposure + Duplicate Holdings Alert -->
      <div class="grid-2" style="margin-top:14px;">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">🔍 穿透後實際單一個股曝險排行</h3>
              <div class="card-sub">合併「直接持有個股」＋「經由各 ETF 前十大持股拆解」占總組合 %（前十大以外合計 ${s.unrevealedEtfStockPct}% 歸入其他／未揭露）</div>
            </div>
          </div>
          <div class="table-scroll" style="max-height:330px;overflow-y:auto;">
            <table class="data-table">
              <thead><tr><th>排名</th><th>底層成分股</th><th>產業</th><th class="num-col">合計占組合 %</th><th>貢獻來源明細</th></tr></thead>
              <tbody>
                ${xray.singleStockRanking.map((st, i) => `
                  <tr>
                    <td>#${i + 1}</td>
                    <td><strong>${esc(st.code)}</strong> ${esc(st.name)}</td>
                    <td>${esc(st.industry)}</td>
                    <td class="num-col"><strong style="color:${st.totalPct >= 20 ? '#fb7185' : '#7dd3fc'};">${fmtNum(st.totalPct, 2)}%</strong></td>
                    <td style="white-space:normal;font-size:11.5px;color:#94a3b8;">
                      ${st.sources.map(src => `${esc(src.fromName)} → ${src.contribPct}%`).join(' ＋ ')}
                    </td>
                  </tr>
                `).join('')}
                ${s.unrevealedEtfStockPct > 0 ? `
                  <tr>
                    <td>—</td>
                    <td colspan="2" style="color:#94a3b8;">其他／未揭露（各 ETF 第 11 名以後成分股與債券現金）</td>
                    <td class="num-col" style="color:#94a3b8;">${fmtNum(s.unrevealedEtfStockPct, 2)}%</td>
                    <td style="font-size:11.5px;color:#64748b;">依誠實規則以前十大估算，其餘不臆測</td>
                  </tr>
                ` : ''}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">♻️ 重複持股提醒明細（跨部位重疊共 ${xray.duplicateHoldings?.length || 0} 檔）</h3>
          </div>
          ${xray.duplicateHoldings?.length ? `
            <div class="honest-banner">
              以下標的同時出現在您持有的 2 個以上部位中（例如直接買進個股同時買進含該股的 ETF，或多檔 ETF 共同持有）：
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;max-height:270px;overflow-y:auto;">
              ${xray.duplicateHoldings.map(d => `
                <div style="padding:9px 12px;background:var(--bg-card-alt);border:1px solid var(--border);border-radius:7px;">
                  <div style="display:flex;justify-content:space-between;font-weight:700;">
                    <span>${esc(d.code)} ${esc(d.name)}（${esc(d.industry)}）</span>
                    <span style="color:#fbbf24;">合計曝險 ${fmtNum(d.totalPct, 2)}%</span>
                  </div>
                  <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">
                    來源拆解：${d.sources.map(src => `<span class="badge" style="background:rgba(56,189,248,0.12);margin-right:4px;">${esc(src.fromName)}: ${src.contribPct}%</span>`).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<div style="color:#34d399;padding:12px 0;">✓ 目前各持股部位之間（以前十大成分股檢視）無重複重疊持股。</div>`}
        </div>
      </div>

      <!-- v1.4 Country Exposure + Industry Distribution + Asset Class -->
      <div class="grid-3" style="margin-top:14px;">
        <div class="card">
          <div class="card-header"><h3 class="card-title">🌍 國家與區域曝險（v1.4）</h3></div>
          ${xray.countryBreakdown.map(c => `
            <div style="margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:3px;">
                <span>${esc(c.country)}</span><strong>${fmtNum(c.pct, 1)}%</strong>
              </div>
              <div style="height:8px;background:#0b1120;border-radius:4px;overflow:hidden;">
                <div style="width:${Math.min(100, c.pct)}%;height:100%;background:${c.country === '台灣' ? '#38bdf8' : '#a78bfa'};"></div>
              </div>
            </div>
          `).join('')}
          <div style="font-size:11.5px;color:#64748b;margin-top:8px;">註：跨國或未揭露國別之成分歸入「其他／未揭露」。</div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">🏭 穿透後產業分布</h3></div>
          ${xray.industryBreakdown.slice(0, 7).map(ind => `
            <div style="margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:3px;">
                <span>${esc(ind.name)}</span><strong>${fmtNum(ind.pct, 1)}%</strong>
              </div>
              <div style="height:8px;background:#0b1120;border-radius:4px;overflow:hidden;">
                <div style="width:${Math.min(100, ind.pct)}%;height:100%;background:#34d399;"></div>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">🧱 資產類型配置</h3></div>
          ${xray.assetClassBreakdown.map(ac => `
            <div style="margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:3px;">
                <span>${esc(ac.type)}</span><strong>${fmtNum(ac.pct, 1)}%</strong>
              </div>
              <div style="height:8px;background:#0b1120;border-radius:4px;overflow:hidden;">
                <div style="width:${Math.min(100, ac.pct)}%;height:100%;background:#fbbf24;"></div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- v1.4 Historical Stress Test (2020 Covid, 2022 Rate Hike, 2008 GFC) -->
      <div class="card" style="margin-top:14px;">
        <div class="card-header">
          <div>
            <h3 class="card-title">⚡ 歷史極端情境壓力測試（v1.4）</h3>
            <div class="card-sub">以目前總市值 <strong>${fmtInt(s.totalMarketValue)} 元</strong> 套用三大歷史危機情境，估算最大可能帳面回撤與剩餘金額</div>
          </div>
        </div>
        <div class="honest-banner">
          <strong>情境假設聲明：</strong>當年已掛牌之標的採用該期間真實含息最大回撤；當年尚未掛牌者採用同資產類別指數基準跌幅估算。<strong>過去歷史跌幅不代表未來實際表現</strong>，僅供檢視自己能否承受極端波動。
        </div>
        <div class="grid-3">
          ${(xray.stressTests || []).map(st => `
            <div style="padding:14px;background:var(--bg-card-alt);border:1px solid var(--border);border-radius:9px;">
              <div style="font-weight:800;font-size:15px;color:#f8fafc;">${esc(st.name)}</div>
              <div style="font-size:11.5px;color:#94a3b8;margin-bottom:8px;">歷史期間：${esc(st.period)}</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;background:rgba(9,14,26,0.6);padding:9px;border-radius:7px;margin-bottom:8px;">
                <div>
                  <div style="font-size:11px;color:#94a3b8;">估算最大跌幅</div>
                  <div class="down" style="font-size:18px;font-weight:900;font-family:Consolas,monospace;">${fmtPct(st.drawdownPct)}</div>
                </div>
                <div>
                  <div style="font-size:11px;color:#94a3b8;">最低剩餘金額</div>
                  <div style="font-size:17px;font-weight:900;font-family:Consolas,monospace;color:#f8fafc;">${fmtInt(st.remainingAmount)} 元</div>
                </div>
              </div>
              <div style="font-size:12px;color:#fda4af;margin-bottom:6px;">
                帳面最大蒸發：<strong>${fmtInt(st.changeAmount)} 元</strong>（由 ${fmtInt(st.initialAmount)} 元降至 ${fmtInt(st.remainingAmount)} 元）
              </div>
              <div style="font-size:12px;color:#cbd5e1;line-height:1.5;">${esc(st.description)}</div>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Portfolio Monthly Cashflow Chart -->
      <div class="card" style="margin-top:14px;">
        <div class="card-header">
          <h3 class="card-title">組合預估 1～12 月配息現金流分布（依近 12 月實際配息估算）</h3>
          <span class="card-sub">全年預估約 ${fmtInt(s.estAnnualDividend)} 元（歷史估算非保證）</span>
        </div>
        <div class="chart-box">${renderMonthlyBarSvg(xray.monthlyCashflow || [])}</div>
      </div>
    ` : ''}
  `;

  // Bind controls
  document.getElementById('pf-unit-select')?.addEventListener('change', (ev) => {
    addInputMode = ev.target.value;
    renderPortfolioXrayView(container, navigateFn);
  });

  mountAutocomplete(document.getElementById('pf-add-stock-mount'), {
    placeholder: '輸入個股或 ETF 代號／名稱（如 2330、台積電、0050、0056）加入組合…',
    buttonText: '＋加入持股',
    clearOnSelect: true,
    onSelect: (sec) => {
      const val = Number(document.getElementById('pf-val-input')?.value) || (addInputMode === 'amount' ? 200000 : 5);
      const avgCost = document.getElementById('pf-cost-input')?.value || '';
      portfolioWorkingItems.push({ code: sec.code, mode: addInputMode, value: val, avgCost });
      isViewingSamplePortfolio = false;
      saveUserPortfolio(JSON.parse(JSON.stringify(portfolioWorkingItems)), true);
      renderPortfolioXrayView(container, navigateFn);
    }
  });

  container.querySelectorAll('.pf-row-val').forEach(inp => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.getAttribute('data-idx'));
      if (portfolioWorkingItems[idx]) {
        portfolioWorkingItems[idx].value = Math.max(0.001, Number(inp.value) || 0);
        isViewingSamplePortfolio = false;
        saveUserPortfolio(JSON.parse(JSON.stringify(portfolioWorkingItems)), true);
        renderPortfolioXrayView(container, navigateFn);
      }
    });
  });

  container.querySelectorAll('.pf-row-cost').forEach(inp => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.getAttribute('data-idx'));
      if (portfolioWorkingItems[idx]) {
        portfolioWorkingItems[idx].avgCost = inp.value;
        isViewingSamplePortfolio = false;
        saveUserPortfolio(JSON.parse(JSON.stringify(portfolioWorkingItems)), true);
        renderPortfolioXrayView(container, navigateFn);
      }
    });
  });

  container.querySelectorAll('.pf-rm-row').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-idx'));
      portfolioWorkingItems.splice(idx, 1);
      isViewingSamplePortfolio = false;
      saveUserPortfolio(JSON.parse(JSON.stringify(portfolioWorkingItems)), true);
      renderPortfolioXrayView(container, navigateFn);
    });
  });

  document.getElementById('pf-load-sample-btn')?.addEventListener('click', () => {
    portfolioWorkingItems = JSON.parse(JSON.stringify(SAMPLE_50_56_PORTFOLIO));
    isViewingSamplePortfolio = true;
    showToast('已載入範例組合（0050＋0056 各 50 萬），未覆蓋您已儲存的組合');
    renderPortfolioXrayView(container, navigateFn);
  });

  document.getElementById('pf-restore-saved-btn')?.addEventListener('click', () => {
    portfolioWorkingItems = JSON.parse(JSON.stringify(AppState.savedPortfolio));
    isViewingSamplePortfolio = false;
    renderPortfolioXrayView(container, navigateFn);
  });

  document.getElementById('pf-import-wl-btn')?.addEventListener('click', () => {
    const existingCodes = new Set(portfolioWorkingItems.map(x => x.code));
    let added = 0;
    for (const c of AppState.watchlist) {
      if (!existingCodes.has(c) && AppState.secMap.has(c)) {
        portfolioWorkingItems.push({ code: c, mode: 'amount', value: 100000, avgCost: '' });
        added++;
      }
    }
    isViewingSamplePortfolio = false;
    if (added > 0) saveUserPortfolio(JSON.parse(JSON.stringify(portfolioWorkingItems)), true);
    showToast(added > 0 ? `已從自選股匯入 ${added} 檔標的（預設每檔 10 萬元可自由調整）` : '自選股標的皆已在目前組合中');
    renderPortfolioXrayView(container, navigateFn);
  });

  document.getElementById('pf-save-btn')?.addEventListener('click', () => {
    saveUserPortfolio(portfolioWorkingItems);
    isViewingSamplePortfolio = false;
    renderPortfolioXrayView(container, navigateFn);
  });

  document.getElementById('pf-clear-btn')?.addEventListener('click', () => {
    portfolioWorkingItems = [];
    isViewingSamplePortfolio = false;
    clearUserPortfolio();
    renderPortfolioXrayView(container, navigateFn);
  });
}

/**
 * 3. 定期定額試算 (v1.3: 1-3 檔 ETF 或個股並排 + 含息逐月模擬 + 一次投入對照)
 */
let dcaState = {
  codes: ['0050', '0056'],
  monthlyAmount: 10000,
  years: 5,
  customStartDate: '',
  payDay: 5,
  reinvest: true,
  feeRatePct: 0.1425
};

export async function renderDcaSimulatorView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  if (dcaState.codes.length === 0) dcaState.codes = ['0050'];
  container.innerHTML = `<div class="card">正在以歷史含息還原價格逐月模擬定期定額績效…</div>`;

  const sim = await apiPost('/api/dca/simulate', dcaState);
  const validResults = (sim.results || []).filter(r => !r.error);

  // Merge monthly growth curves onto common date axis for multi-stock comparison chart
  const dateSet = new Set();
  const maps = {};
  for (const r of validResults) {
    maps[r.code] = new Map((r.monthlyCurve || []).map(p => [p.date, p]));
    for (const p of (r.monthlyCurve || [])) dateSet.add(p.date);
  }
  const allDates = Array.from(dateSet).sort();
  const primaryCode = validResults[0]?.code;
  const mergedCurve = allDates.map(dt => {
    const pt = { date: dt };
    if (primaryCode && maps[primaryCode].has(dt)) {
      pt.invested = maps[primaryCode].get(dt).invested;
    }
    for (const r of validResults) {
      if (maps[r.code].has(dt)) pt[r.code] = maps[r.code].get(dt).marketValue;
    }
    return pt;
  });

  const chartLines = [
    { key: 'invested', label: `${primaryCode || ''} 累計投入本金`, color: '#94a3b8', dashed: true },
    ...validResults.map((r, i) => ({
      key: r.code,
      label: `${r.code} ${r.name} 期末市值`,
      color: ['#38bdf8', '#fb7185', '#fbbf24'][i % 3]
    }))
  ];

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:19px;">📈 定期定額歷史回溯試算（1–3 檔並排・含息還原口徑）</h2>
          <div class="card-sub">盤後資料日期：${esc(sim.dataDate)} ｜ 來源：證交所、櫃買中心與 Yahoo Finance 還原權息分割歷史序列</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="ghost-btn sm dca-preset" data-codes="0050" data-yrs="5">範例：0050 每月1萬・5年</button>
          <button type="button" class="ghost-btn sm dca-preset" data-codes="0050" data-yrs="10">範例：0050 每月1萬・10年</button>
          <button type="button" class="ghost-btn sm dca-preset" data-codes="0050,0056" data-yrs="5">範例：0050 vs 0056 並排</button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:minmax(0,380px) 1fr;gap:12px;align-items:center;margin-bottom:12px;" class="grid-2">
        <div id="dca-add-stock-mount"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          ${dcaState.codes.map(c => {
            const sec = AppState.secMap.get(c);
            return `<span class="badge badge-etf" style="padding:5px 10px;font-size:12.5px;display:inline-flex;align-items:center;gap:6px;">
              <strong>${esc(c)}</strong> ${esc(sec?.name || '')}
              ${dcaState.codes.length > 1 ? `<button type="button" data-rm-dca="${esc(c)}" style="background:none;border:none;color:#fda4af;cursor:pointer;font-weight:900;">✕</button>` : ''}
            </span>`;
          }).join('')}
        </div>
      </div>

      <div class="form-row" style="background:var(--bg-card-alt);padding:12px;border-radius:8px;">
        <div class="field-group">
          <label>每月扣款金額 (元)</label>
          <input type="number" id="dca-amt" class="input-ctrl" style="width:125px;" value="${dcaState.monthlyAmount}" min="1000" step="1000" />
        </div>
        <div class="field-group">
          <label>回溯期間</label>
          <select id="dca-years" class="select-ctrl">
            ${[1, 3, 5, 10].map(y => `<option value="${y}" ${!dcaState.customStartDate && Number(dcaState.years) === y ? 'selected' : ''}>近 ${y} 年</option>`).join('')}
            <option value="custom" ${dcaState.customStartDate ? 'selected' : ''}>自訂起始日</option>
          </select>
        </div>
        <div class="field-group ${dcaState.customStartDate ? '' : 'hidden'}" id="dca-custom-wrap">
          <label>自訂起算日期</label>
          <input type="date" id="dca-custom-date" class="input-ctrl" value="${esc(dcaState.customStartDate || '2020-01-01')}" />
        </div>
        <div class="field-group">
          <label>每月扣款日 (遇休市順延)</label>
          <select id="dca-payday" class="select-ctrl">
            ${[5, 6, 15, 16, 25, 26].map(d => `<option value="${d}" ${Number(dcaState.payDay) === d ? 'selected' : ''}>每月 ${d} 日</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label>配息處理方式</label>
          <select id="dca-reinvest" class="select-ctrl">
            <option value="true" ${dcaState.reinvest ? 'selected' : ''}>配息再投入（含息複利）</option>
            <option value="false" ${!dcaState.reinvest ? 'selected' : ''}>配息領現不買入</option>
          </select>
        </div>
        <div class="field-group">
          <label>買進手續費率 (%)</label>
          <input type="number" id="dca-fee" class="input-ctrl" style="width:95px;" value="${dcaState.feeRatePct}" min="0" max="2" step="0.01" />
        </div>
        <button type="button" id="dca-run-btn" class="btn">開始模擬</button>
      </div>

      ${validResults.some(r => r.shortened) ? `
        <div class="honest-banner" style="margin-top:12px;margin-bottom:0;">
          <strong>成立未滿期間自動縮短提示：</strong>
          ${validResults.filter(r => r.shortened).map(r => `${r.code} ${r.name} 成立晚於設定起點（${r.desiredStartDate}），系統已自動縮短並自其實際掛牌首段交易日 <strong>${r.actualStartDate}</strong> 起算`).join('；')}。
        </div>
      ` : ''}
    </div>

    <!-- Side-by-side Simulation Results + Lump-Sum Comparison -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">定期定額模擬結果並排對照（附「期初一次投入相同總本金」對照）</h3>
        <span class="card-sub">${dcaState.reinvest ? '口徑：含息還原（配息再投入＋分割還原）' : '口徑：配息領現計入總資產＋分割還原'}</span>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>模擬指標</th>
              ${validResults.map(r => `<th>${esc(r.code)} ${esc(r.name)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            <tr><th>實際回溯起迄期間</th>${validResults.map(r => `<td>${esc(r.actualStartDate)} ～ ${esc(r.actualEndDate)}（扣款 ${r.installments} 期）</td>`).join('')}</tr>
            <tr><th>累計投入總本金</th>${validResults.map(r => `<td><strong>${fmtInt(r.totalInvested)} 元</strong></td>`).join('')}</tr>
            <tr><th>定期定額期末總市值</th>${validResults.map(r => `<td style="font-size:15px;font-weight:800;color:#38bdf8;">${fmtInt(r.finalValue)} 元</td>`).join('')}</tr>
            <tr><th>累計淨損益金額</th>${validResults.map(r => `<td class="${colorCls(r.totalProfit)}"><strong>${r.totalProfit > 0 ? '+' : ''}${fmtInt(r.totalProfit)} 元</strong></td>`).join('')}</tr>
            <tr><th>定期定額總報酬率</th>${validResults.map(r => `<td class="${colorCls(r.totalReturnPct)}"><strong>${fmtPct(r.totalReturnPct)}</strong></td>`).join('')}</tr>
            <tr><th>年化報酬率 (XIRR 資金加權)</th>${validResults.map(r => `<td class="${colorCls(r.annualizedIrrPct)}"><strong>${fmtPct(r.annualizedIrrPct)}</strong></td>`).join('')}</tr>
            <tr><th>期間最大回撤 (Max Drawdown)</th>${validResults.map(r => `<td class="down">${fmtPct(r.maxDrawdownPct)}</td>`).join('')}</tr>
            <tr><th>最差單一年度表現</th>${validResults.map(r => `<td class="${colorCls(r.worstYear?.returnPct)}">${r.worstYear ? `${r.worstYear.year} 年 (${fmtPct(r.worstYear.returnPct)})` : '—'}</td>`).join('')}</tr>
            <tr style="background:rgba(56,189,248,0.06);">
              <th>【對照】期初一次投入相同總本金期末市值</th>
              ${validResults.map(r => `<td><strong>${fmtInt(r.lumpSumComparison.finalValue)} 元</strong>（總報酬 <span class="${colorCls(r.lumpSumComparison.totalReturnPct)}">${fmtPct(r.lumpSumComparison.totalReturnPct)}</span>／年化 CAGR ${fmtPct(r.lumpSumComparison.cagrPct)}）</td>`).join('')}
            </tr>
          </tbody>
        </table>
      </div>
      <div style="font-size:12px;color:#94a3b8;margin-top:10px;">
        <div>• <strong>年化報酬算法說明：</strong>${esc(sim.irrFormulaNote)}</div>
        <div>• <strong>風險與稅務聲明：</strong>${esc(sim.disclaimer)}</div>
      </div>
    </div>

    <!-- Growth Curve Chart -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">資產成長曲線（累計投入本金 vs 期末市值）</h3>
      </div>
      <div class="chart-box">
        ${renderMultiLineSvg(mergedCurve, chartLines, { yFormat: v => `${(v / 10000).toFixed(0)}萬` })}
      </div>
    </div>

    <!-- Year-by-Year Breakdown Tables -->
    <div class="grid-${Math.min(3, Math.max(1, validResults.length))}" style="margin-top:14px;">
      ${validResults.map(r => `
        <div class="card">
          <div class="card-header"><h3 class="card-title">${esc(r.code)} ${esc(r.name)} 逐年明細表</h3></div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>年度</th><th class="num-col">累計本金</th><th class="num-col">年底市值</th><th class="num-col">累積報酬</th><th class="num-col">當年表現</th></tr></thead>
              <tbody>
                ${r.yearlyTable.map(y => `
                  <tr>
                    <td><strong>${esc(y.year)}</strong></td>
                    <td class="num-col">${fmtInt(y.cumInvested)}</td>
                    <td class="num-col">${fmtInt(y.endValue)}</td>
                    <td class="num-col ${colorCls(y.cumReturnPct)}">${fmtPct(y.cumReturnPct)}</td>
                    <td class="num-col ${colorCls(y.yearReturnPct)}">${fmtPct(y.yearReturnPct)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `).join('')}
    </div>
  `;

  mountAutocomplete(document.getElementById('dca-add-stock-mount'), {
    placeholder: '輸入 ETF 或個股代號／名稱並排試算（最多 3 檔）…',
    buttonText: '＋加入並排',
    clearOnSelect: true,
    onSelect: (sec) => {
      if (dcaState.codes.includes(sec.code)) {
        showToast(`${sec.code} 已在試算清單中`);
        return;
      }
      if (dcaState.codes.length >= 3) {
        showToast('定期定額最多同時並排 3 檔，請先移除一檔');
        return;
      }
      dcaState.codes.push(sec.code);
      renderDcaSimulatorView(container, navigateFn);
    }
  });

  container.querySelectorAll('[data-rm-dca]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rm = btn.getAttribute('data-rm-dca');
      if (dcaState.codes.length > 1) {
        dcaState.codes = dcaState.codes.filter(c => c !== rm);
        renderDcaSimulatorView(container, navigateFn);
      }
    });
  });

  container.querySelectorAll('.dca-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      dcaState.codes = btn.getAttribute('data-codes').split(',');
      dcaState.years = Number(btn.getAttribute('data-yrs'));
      dcaState.monthlyAmount = 10000;
      dcaState.customStartDate = '';
      dcaState.reinvest = true;
      renderDcaSimulatorView(container, navigateFn);
    });
  });

  document.getElementById('dca-years')?.addEventListener('change', (ev) => {
    const wrap = document.getElementById('dca-custom-wrap');
    if (ev.target.value === 'custom') {
      wrap?.classList.remove('hidden');
    } else {
      wrap?.classList.add('hidden');
    }
  });

  document.getElementById('dca-run-btn')?.addEventListener('click', () => {
    dcaState.monthlyAmount = Math.max(1000, Number(document.getElementById('dca-amt')?.value) || 10000);
    const ySel = document.getElementById('dca-years')?.value;
    if (ySel === 'custom') {
      dcaState.customStartDate = document.getElementById('dca-custom-date')?.value || '2020-01-01';
    } else {
      dcaState.customStartDate = '';
      dcaState.years = Number(ySel) || 5;
    }
    dcaState.payDay = Number(document.getElementById('dca-payday')?.value) || 5;
    dcaState.reinvest = document.getElementById('dca-reinvest')?.value === 'true';
    dcaState.feeRatePct = Number(document.getElementById('dca-fee')?.value) || 0;
    renderDcaSimulatorView(container, navigateFn);
  });
}

/**
 * 4. AI 投資顧問（教育試算, v1.4）
 */
let advisorState = {
  age: 35,
  retireAge: 65,
  monthlyInvest: 20000,
  currentCapital: 500000,
  riskProfile: 'moderate',
  targetMonthlyCashflow: 50000
};

export async function renderAiAdvisorView(container) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  const res = await apiPost('/api/advisor/simulate', advisorState);
  const base = res.scenarios.base;
  const gapIsShortfall = base.monthlyGap < 0;

  container.innerHTML = `
    <!-- Mandatory Top Educational Disclaimer Banner -->
    <div class="honest-banner" style="font-size:13.5px;border-width:2px;">
      <strong>⚠️ 教育試算・非投資建議・不保證獲利：</strong>${esc(res.disclaimer)}
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:19px;">🧭 AI 投資顧問（資產配置與退休現金流缺口教育試算）</h2>
          <div class="card-sub">輸入年齡、每月投入、風險承受度與目標退休月現金流，以公開透明公式試算四大資產配置比例與退休缺口</div>
        </div>
      </div>

      <div class="form-row" style="background:var(--bg-card-alt);padding:13px;border-radius:8px;">
        <div class="field-group">
          <label>目前年齡 (歲)</label>
          <input type="number" id="adv-age" class="input-ctrl" style="width:95px;" value="${advisorState.age}" min="18" max="85" />
        </div>
        <div class="field-group">
          <label>預計退休年齡 (歲)</label>
          <input type="number" id="adv-retire" class="input-ctrl" style="width:95px;" value="${advisorState.retireAge}" min="30" max="95" />
        </div>
        <div class="field-group">
          <label>每月持續投入 (元)</label>
          <input type="number" id="adv-monthly" class="input-ctrl" style="width:130px;" value="${advisorState.monthlyInvest}" min="0" step="1000" />
        </div>
        <div class="field-group">
          <label>目前已備起始資金 (元)</label>
          <input type="number" id="adv-capital" class="input-ctrl" style="width:140px;" value="${advisorState.currentCapital}" min="0" step="50000" />
        </div>
        <div class="field-group">
          <label>風險承受度</label>
          <select id="adv-risk" class="select-ctrl">
            <option value="conservative" ${advisorState.riskProfile === 'conservative' ? 'selected' : ''}>保守型（重視低波動保本）</option>
            <option value="moderate" ${advisorState.riskProfile === 'moderate' ? 'selected' : ''}>穩健型（股債均衡成長）</option>
            <option value="growth" ${advisorState.riskProfile === 'growth' ? 'selected' : ''}>成長型（願意承受中期波動）</option>
            <option value="aggressive" ${advisorState.riskProfile === 'aggressive' ? 'selected' : ''}>積極型（追求長期資本成長）</option>
          </select>
        </div>
        <div class="field-group">
          <label>希望退休每月現金流 (元)</label>
          <input type="number" id="adv-target" class="input-ctrl" style="width:140px;" value="${advisorState.targetMonthlyCashflow}" min="5000" step="5000" />
        </div>
        <button type="button" id="adv-calc-btn" class="btn">重新試算</button>
      </div>
    </div>

    <div class="grid-2" style="margin-top:14px;">
      <!-- Asset Allocation Direction (Strictly 100%) -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">建議配置方向比例（四項合計：${res.allocationTotalPct}%）</h3>
        </div>
        <div style="display:flex;height:24px;border-radius:6px;overflow:hidden;margin-bottom:14px;">
          ${res.allocation.map((a, idx) => {
            const c = ['#38bdf8', '#818cf8', '#34d399', '#fbbf24'][idx];
            return `<div style="width:${a.pct}%;background:${c};" title="${esc(a.label)} ${a.pct}%"></div>`;
          }).join('')}
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${res.allocation.map((a, idx) => {
            const c = ['#38bdf8', '#818cf8', '#34d399', '#fbbf24'][idx];
            return `
              <div style="padding:10px 12px;background:var(--bg-card-alt);border-radius:8px;border-left:4px solid ${c};">
                <div style="display:flex;justify-content:space-between;font-weight:700;font-size:14px;">
                  <span>${esc(a.label)}</span>
                  <span style="color:${c};font-family:Consolas,monospace;font-size:16px;">${a.pct}%</span>
                </div>
                <div style="font-size:12px;color:#cbd5e1;margin-top:3px;">${esc(a.desc)}</div>
              </div>
            `;
          }).join('')}
        </div>
        <div style="font-size:11.5px;color:#94a3b8;margin-top:10px;">${esc(res.formulaNote)}</div>
      </div>

      <!-- Retirement Cashflow Gap Analysis -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">退休現金流缺口教育試算（距退休 ${res.inputs.yearsToRetire} 年）</h3>
        </div>
        <div class="kpi-row">
          <div class="kpi-box">
            <div class="kpi-label">達成每月 ${fmtInt(res.inputs.targetMonthlyCashflow)} 元所需目標退休金</div>
            <div class="kpi-val">${fmtInt(res.requiredNestEgg)} 元</div>
            <div class="kpi-sub">以年化 ${res.safeYieldAssumptionPct}% 參考提領／配息率換算</div>
          </div>
          <div class="kpi-box">
            <div class="kpi-label">基準情境預估退休累積資產</div>
            <div class="kpi-val" style="color:#38bdf8;">${fmtInt(base.projectedAsset)} 元</div>
            <div class="kpi-sub">假設組合加權年化報酬 ${base.assumedAnnualReturnPct}%</div>
          </div>
        </div>

        <div style="padding:12px 14px;border-radius:8px;background:${gapIsShortfall ? 'rgba(244,63,94,0.12)' : 'rgba(16,185,129,0.12)'};border:1px solid ${gapIsShortfall ? 'rgba(244,63,94,0.35)' : 'rgba(16,185,129,0.35)'};margin-bottom:12px;">
          <div style="font-weight:800;font-size:15px;color:${gapIsShortfall ? '#fda4af' : '#6ee7b7'};">
            ${gapIsShortfall
              ? `基準情境下：退休後預估每月現金流 ${fmtInt(base.estMonthlyCashflow)} 元，每月尚有缺口 ${fmtInt(Math.abs(base.monthlyGap))} 元`
              : `基準情境下：退休後預估每月現金流 ${fmtInt(base.estMonthlyCashflow)} 元，超越目標每月盈餘 +${fmtInt(base.monthlyGap)} 元`}
          </div>
          ${gapIsShortfall && res.extraMonthlyNeeded > 0 ? `
            <div style="font-size:13px;color:#e2e8f0;margin-top:6px;">
              💡 教育試算參考：若維持相同年限與配置假設，每月約需再增加投入 <strong>${fmtInt(res.extraMonthlyNeeded)} 元</strong>（或適度延後退休年限）以彌平現金流缺口。
            </div>
          ` : ''}
        </div>

        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>報酬假設情境</th><th class="num-col">假設年化報酬</th><th class="num-col">退休預估總資產</th><th class="num-col">預估月現金流</th><th class="num-col">每月盈餘／缺口</th></tr></thead>
            <tbody>
              ${[
                ['悲觀情境', res.scenarios.pessimistic],
                ['保守情境', res.scenarios.conservative],
                ['基準情境', res.scenarios.base],
                ['樂觀情境', res.scenarios.optimistic],
                ['超乎預期', res.scenarios.outperform]
              ].filter(([, sc]) => Boolean(sc)).map(([lbl, sc]) => `
                <tr ${lbl === '基準情境' ? 'style="background:rgba(56,189,248,0.08);"' : ''}>
                  <td><strong>${lbl}</strong></td>
                  <td class="num-col">${fmtNum(sc.assumedAnnualReturnPct, 2)}%</td>
                  <td class="num-col">${fmtInt(sc.projectedAsset)} 元</td>
                  <td class="num-col">${fmtInt(sc.estMonthlyCashflow)} 元</td>
                  <td class="num-col ${sc.monthlyGap >= 0 ? ' down' : ' up'}" style="color:${sc.monthlyGap >= 0 ? '#34d399' : '#fb7185'} !important;font-weight:700;">
                    ${sc.monthlyGap >= 0 ? '+' : ''}${fmtInt(sc.monthlyGap)} 元
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    ${Array.isArray(res.profileComparison) ? `
      <div class="card" style="margin-top:14px;">
        <div class="card-header">
          <h3 class="card-title">四級風險承受度配置對照總表（每一層拉開明顯落差）</h3>
          <span class="card-sub">目前選取：<strong style="color:#38bdf8;">${esc(res.profileComparison.find(p => p.key === res.inputs.riskProfile)?.label || '')}</strong></span>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>風險屬性</th>
                <th class="num-col">核心市值</th>
                <th class="num-col">衛星成長/主題</th>
                <th class="num-col">股票合計</th>
                <th class="num-col">債券配置</th>
                <th class="num-col">預備現金</th>
                <th>定位說明</th>
              </tr>
            </thead>
            <tbody>
              ${res.profileComparison.map(pf => `
                <tr ${pf.key === res.inputs.riskProfile ? 'style="background:rgba(56,189,248,0.12);"' : ''}>
                  <td><strong>${esc(pf.label)}</strong>${pf.key === res.inputs.riskProfile ? ' <span class="badge badge-listed">目前</span>' : ''}</td>
                  <td class="num-col">${pf.core}%</td>
                  <td class="num-col">${pf.satellite}%</td>
                  <td class="num-col"><strong>${pf.equityTotal}%</strong></td>
                  <td class="num-col" style="color:${pf.bond === 0 ? '#fbbf24' : '#cbd5e1'};"><strong>${pf.bond}%</strong></td>
                  <td class="num-col">${pf.cash}%</td>
                  <td style="white-space:normal;">${esc(pf.note)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}
  `;

  document.getElementById('adv-calc-btn')?.addEventListener('click', () => {
    advisorState.age = Number(document.getElementById('adv-age')?.value) || 35;
    advisorState.retireAge = Math.max(advisorState.age + 1, Number(document.getElementById('adv-retire')?.value) || 65);
    advisorState.monthlyInvest = Math.max(0, Number(document.getElementById('adv-monthly')?.value) || 0);
    advisorState.currentCapital = Math.max(0, Number(document.getElementById('adv-capital')?.value) || 0);
    advisorState.riskProfile = document.getElementById('adv-risk')?.value || 'moderate';
    advisorState.targetMonthlyCashflow = Math.max(5000, Number(document.getElementById('adv-target')?.value) || 50000);
    renderAiAdvisorView(container);
  });
}
