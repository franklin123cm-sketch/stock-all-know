import {
  AppState,
  apiGet,
  fmtNum,
  fmtInt,
  fmtPct,
  colorCls,
  marketBadgeHtml,
  esc
} from './state.js';

/**
 * 1. 均線多頭篩選 (v1.5)
 */
let maScreenerState = {
  combo: '5_20_60',
  scope: 'all', // all | listed | otc | etf | stock
  aboveShortest: true,
  sortBy: 'strength',
  q: ''
};

const MA_COMBOS = [
  { id: '5_10_20', label: '短線三線 (5 > 10 > 20 日)' },
  { id: '5_20_60', label: '波段三線 (5 > 20 > 60 日) [預設]' },
  { id: '20_60_120', label: '中長線三線 (20 > 60 > 120 日)' },
  { id: '5_10_20_60', label: '四線多頭 (5 > 10 > 20 > 60 日)' },
  { id: '5_10_20_60_120', label: '五線全多頭 (5 > 10 > 20 > 60 > 120 日)' }
];

export async function renderMaScreenerView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  const qs = new URLSearchParams({
    combo: maScreenerState.combo,
    scope: maScreenerState.scope,
    aboveShortest: String(maScreenerState.aboveShortest),
    sortBy: maScreenerState.sortBy,
    q: maScreenerState.q
  });

  container.innerHTML = `<div class="card">正在掃描全市場上市＋上櫃均線多頭排列標的…</div>`;
  const data = await apiGet(`/api/ma-screener?${qs.toString()}`);
  const periods = data.periods || [5, 20, 60];

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:19px;">⚡ 均線多頭排列篩選器（v1.5）</h2>
          <div class="card-sub">盤後資料日期：<strong>${esc(data.dataDate)}</strong> ｜ 來源：證交所＋櫃買中心每日收盤行情（<strong>盤後、未還原</strong>）</div>
        </div>
        <span class="badge" style="background:rgba(245,158,11,0.16);color:#fde68a;">篩選結果僅供技術面狀態參考・非投資買賣建議</span>
      </div>

      <!-- Scope Quick Pills -->
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        ${[
          ['all', '全部（個股＋ETF）'],
          ['stock', '只看個股'],
          ['etf', '只看 ETF'],
          ['listed', '上市'],
          ['otc', '上櫃']
        ].map(([k, lbl]) => `
          <button type="button" class="ghost-btn sm ma-scope-btn ${maScreenerState.scope === k ? 'active' : ''}" data-scope="${k}">${lbl}</button>
        `).join('')}
      </div>

      <!-- Filter Controls -->
      <div class="form-row" style="background:var(--bg-card-alt);padding:12px;border-radius:8px;">
        <div class="field-group">
          <label>均線組合（5 種可選）</label>
          <select id="ma-combo-sel" class="select-ctrl">
            ${MA_COMBOS.map(c => `<option value="${c.id}" ${maScreenerState.combo === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label>股價站上最短均線 (${periods[0]}MA)</label>
          <select id="ma-above-sel" class="select-ctrl">
            <option value="true" ${maScreenerState.aboveShortest ? 'selected' : ''}>開啟（收盤價 > ${periods[0]}MA）</option>
            <option value="false" ${!maScreenerState.aboveShortest ? 'selected' : ''}>關閉（僅看均線排列）</option>
          </select>
        </div>
        <div class="field-group">
          <label>排序依據</label>
          <select id="ma-sort-sel" class="select-ctrl">
            <option value="strength" ${maScreenerState.sortBy === 'strength' ? 'selected' : ''}>排列發散強度 %（高→低）</option>
            <option value="volume" ${maScreenerState.sortBy === 'volume' ? 'selected' : ''}>成交量（高→低）</option>
            <option value="changePct" ${maScreenerState.sortBy === 'changePct' ? 'selected' : ''}>當日漲跌幅（高→低）</option>
            <option value="code" ${maScreenerState.sortBy === 'code' ? 'selected' : ''}>代號順序</option>
          </select>
        </div>
        <div class="field-group" style="flex:1;min-width:170px;">
          <label>結果內搜尋代號／名稱</label>
          <input type="text" id="ma-q-inp" class="input-ctrl" placeholder="輸入代號或關鍵字過濾…" value="${esc(maScreenerState.q)}" />
        </div>
        <button type="button" id="ma-apply-btn" class="btn">套用篩選</button>
      </div>

      <div style="font-size:12.5px;color:#cbd5e1;margin-top:10px;">
        目前條件共篩選出 <strong style="color:#38bdf8;font-size:15px;">${fmtInt(data.totalMatched)}</strong> 檔符合多頭排列（排列強度＝最短均線高於最長均線之百分比差距）。
      </div>
    </div>

    <div class="card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>代號 / 名稱</th>
              <th>市場</th>
              <th class="num-col">收盤價</th>
              <th class="num-col">當日漲跌</th>
              <th class="num-col">5MA</th>
              <th class="num-col">10MA</th>
              <th class="num-col">20MA</th>
              <th class="num-col">60MA</th>
              <th class="num-col">120MA</th>
              <th class="num-col">排列強度</th>
              <th class="num-col">成交量(張)</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${(data.items || []).length > 0 ? data.items.map(it => `
              <tr>
                <td><strong style="color:#7dd3fc;font-family:Consolas,monospace;">${esc(it.code)}</strong> <strong>${esc(it.name)}</strong></td>
                <td>${marketBadgeHtml(it)}</td>
                <td class="num-col"><strong>${fmtNum(it.close, 2)}</strong></td>
                <td class="num-col ${colorCls(it.changePct)}">${fmtPct(it.changePct)}</td>
                <td class="num-col">${fmtNum(it.ma5, 2, '—')}</td>
                <td class="num-col">${fmtNum(it.ma10, 2, '—')}</td>
                <td class="num-col">${fmtNum(it.ma20, 2, '—')}</td>
                <td class="num-col">${fmtNum(it.ma60, 2, '—')}</td>
                <td class="num-col">${fmtNum(it.ma120, 2, '—')}</td>
                <td class="num-col" style="color:#fbbf24;font-weight:700;">+${fmtNum(it.strengthPct, 2)}%</td>
                <td class="num-col">${fmtInt(it.volumeLots)}</td>
                <td>
                  <div style="display:flex;gap:5px;">
                    <button type="button" class="btn sm ma-jump-stock" data-code="${esc(it.code)}">分析</button>
                    ${it.isEtf ? `<button type="button" class="ghost-btn sm ma-jump-etf" data-code="${esc(it.code)}">ETF詳情</button>` : ''}
                  </div>
                </td>
              </tr>
            `).join('') : `<tr><td colspan="12" style="text-align:center;padding:24px;color:#94a3b8;">目前條件下無符合多頭排列之標的，可放寬均線組合或切換市場範圍。</td></tr>`}
          </tbody>
        </table>
      </div>
      <div style="font-size:12px;color:#64748b;margin-top:10px;">${esc(data.note)}</div>
    </div>
  `;

  container.querySelectorAll('.ma-scope-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      maScreenerState.scope = btn.getAttribute('data-scope');
      renderMaScreenerView(container, navigateFn);
    });
  });

  const applyFilters = () => {
    maScreenerState.combo = document.getElementById('ma-combo-sel')?.value || '5_20_60';
    maScreenerState.aboveShortest = document.getElementById('ma-above-sel')?.value === 'true';
    maScreenerState.sortBy = document.getElementById('ma-sort-sel')?.value || 'strength';
    maScreenerState.q = document.getElementById('ma-q-inp')?.value || '';
    renderMaScreenerView(container, navigateFn);
  };

  document.getElementById('ma-apply-btn')?.addEventListener('click', applyFilters);
  document.getElementById('ma-combo-sel')?.addEventListener('change', applyFilters);
  document.getElementById('ma-above-sel')?.addEventListener('change', applyFilters);
  document.getElementById('ma-sort-sel')?.addEventListener('change', applyFilters);
  document.getElementById('ma-q-inp')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') applyFilters();
  });

  container.querySelectorAll('.ma-jump-stock').forEach(btn => {
    btn.addEventListener('click', () => {
      navigateFn('stock', { code: btn.getAttribute('data-code'), tab: 'overview' });
    });
  });
  container.querySelectorAll('.ma-jump-etf').forEach(btn => {
    btn.addEventListener('click', () => {
      AppState.previousRoute = { view: 'ma-screener' };
      navigateFn('etf-detail', { code: btn.getAttribute('data-code') });
    });
  });
}

/**
 * 2. 三大法人買賣超前 30 名排行 (v1.5.1)
 */
let instRankState = {
  investor: 'foreign', // foreign | trust | dealer | total
  days: 1,             // 1 | 5 | 20
  includeEtf: false    // default false ("預設只看個股，可切換含 ETF")
};

const INVESTOR_LABELS = {
  foreign: '外資及陸資',
  trust: '投信',
  dealer: '自營商',
  total: '三大法人合計'
};

export async function renderInstRankingView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  const qs = new URLSearchParams({
    investor: instRankState.investor,
    days: String(instRankState.days),
    includeEtf: String(instRankState.includeEtf)
  });

  container.innerHTML = `<div class="card">正在載入證交所 T86 與櫃買中心三大法人買賣超前 30 名排行…</div>`;
  const data = await apiGet(`/api/institutional-ranking?${qs.toString()}`);
  const invTitle = INVESTOR_LABELS[instRankState.investor] || '外資';
  const daysTitle = instRankState.days === 1 ? `最近 1 交易日 (${data.dataDate})` : `近 ${instRankState.days} 交易日累計`;

  const renderRankTable = (list, isBuy) => `
    <div class="table-scroll">
      <table class="data-table" style="font-size:12.5px;">
        <thead>
          <tr>
            <th style="padding:7px 6px;">#</th>
            <th style="padding:7px 6px;">代號 / 名稱</th>
            <th class="num-col" style="padding:7px 6px;">${isBuy ? '買超(張)' : '賣超(張)'}</th>
            <th class="num-col" style="padding:7px 6px;">估算金額</th>
            <th class="num-col" style="padding:7px 6px;">收盤(漲跌)</th>
            <th style="padding:7px 6px;">操作</th>
          </tr>
        </thead>
        <tbody>
          ${list.length > 0 ? list.map(r => `
            <tr>
              <td style="padding:7px 6px;"><strong>${r.rank}</strong></td>
              <td style="padding:7px 6px;">
                <strong style="color:#7dd3fc;font-family:Consolas,monospace;">${esc(r.code)}</strong>
                <strong>${esc(r.name)}</strong>
                ${r.isEtf ? '<span class="badge badge-etf">ETF</span>' : ''}
              </td>
              <td class="num-col ${isBuy ? 'up' : 'down'}" style="padding:7px 6px;">
                <strong>${r.netLots > 0 ? '+' : ''}${fmtInt(r.netLots)}</strong>
              </td>
              <td class="num-col" style="padding:7px 6px;">${r.estAmountBillion != null ? `${r.estAmountBillion > 0 ? '+' : ''}${fmtNum(r.estAmountBillion, 1)}億` : '無資料'}</td>
              <td class="num-col ${colorCls(r.changePct)}" style="padding:7px 6px;">${fmtNum(r.close, 2)} (${fmtPct(r.changePct, 1)})</td>
              <td style="padding:7px 6px;">
                <button type="button" class="btn sm inst-jump-stock" data-code="${esc(r.code)}">分析</button>
              </td>
            </tr>
          `).join('') : `<tr><td colspan="6" style="text-align:center;color:#94a3b8;padding:18px;">無資料</td></tr>`}
        </tbody>
      </table>
    </div>
  `;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:19px;">🏛️ 三大法人買賣超前 30 名排行榜（v1.5.1）</h2>
          <div class="card-sub">盤後資料日期：<strong>${esc(data.dataDate)}</strong> ｜ 來源：${esc(data.source)}</div>
        </div>
        <span class="badge" style="background:rgba(245,158,11,0.16);color:#fde68a;">排行僅供籌碼觀察參考・非投資建議・不預測漲跌</span>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;background:var(--bg-card-alt);padding:11px 12px;border-radius:8px;">
        <!-- Investor Type Tabs -->
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${Object.entries(INVESTOR_LABELS).map(([k, lbl]) => `
            <button type="button" class="ghost-btn sm inst-type-btn ${instRankState.investor === k ? 'active' : ''}" data-inv="${k}">${lbl}</button>
          `).join('')}
        </div>

        <!-- Days & ETF Toggle -->
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          ${[[1, '近 1 日'], [5, '近 5 日累計'], [20, '近 20 日累計']].map(([d, lbl]) => `
            <button type="button" class="ghost-btn sm inst-days-btn ${instRankState.days === d ? 'active' : ''}" data-days="${d}">${lbl}</button>
          `).join('')}
          <span style="color:#334155;">|</span>
          <button type="button" id="inst-toggle-etf-btn" class="ghost-btn sm ${instRankState.includeEtf ? 'active' : ''}">
            ${instRankState.includeEtf ? '✓ 已含 ETF（個股＋ETF）' : '只看個股（點此含 ETF）'}
          </button>
        </div>
      </div>

      <div style="font-size:12px;color:#94a3b8;margin-top:8px;">
        統計涵蓋交易日區間：${esc((data.datesIncluded || []).join('、'))} ｜ ${esc(data.disclaimer)}
      </div>
    </div>

    <div class="grid-2" style="margin-top:14px;">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title up">▲ ${esc(invTitle)}・買超前 30 名（${esc(daysTitle)}）</h3>
          <span class="card-sub">${instRankState.includeEtf ? '含個股與 ETF' : '僅統計上市櫃個股'}</span>
        </div>
        ${renderRankTable(data.topBuy || [], true)}
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title down">▼ ${esc(invTitle)}・賣超前 30 名（${esc(daysTitle)}）</h3>
          <span class="card-sub">${instRankState.includeEtf ? '含個股與 ETF' : '僅統計上市櫃個股'}</span>
        </div>
        ${renderRankTable(data.topSell || [], false)}
      </div>
    </div>
  `;

  container.querySelectorAll('.inst-type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      instRankState.investor = btn.getAttribute('data-inv');
      renderInstRankingView(container, navigateFn);
    });
  });

  container.querySelectorAll('.inst-days-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      instRankState.days = Number(btn.getAttribute('data-days'));
      renderInstRankingView(container, navigateFn);
    });
  });

  document.getElementById('inst-toggle-etf-btn')?.addEventListener('click', () => {
    instRankState.includeEtf = !instRankState.includeEtf;
    renderInstRankingView(container, navigateFn);
  });

  container.querySelectorAll('.inst-jump-stock').forEach(btn => {
    btn.addEventListener('click', () => {
      navigateFn('stock', { code: btn.getAttribute('data-code'), tab: 'overview' });
    });
  });
}
