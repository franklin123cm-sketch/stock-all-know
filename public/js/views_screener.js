import {
  apiGet,
  apiPost,
  fmtNum,
  fmtInt,
  fmtPct,
  colorCls,
  marketBadgeHtml,
  esc
} from './state.js';

/**
 * 1. 閃電選股 (五條件自由組合：技術指標 / 價量指標 / 籌碼指標)
 */
const COND_CATALOG = {
  tech: {
    label: '一、技術指標',
    types: [
      {
        id: 'ma_bull',
        label: '均線多頭排列',
        params: [
          ['5_10_20', '短線三線 (5 > 10 > 20)'],
          ['5_20_60', '波段三線 (5 > 20 > 60)'],
          ['20_60_120', '中長線三線 (20 > 60 > 120)'],
          ['5_10_20_60', '四線多頭 (5 > 10 > 20 > 60)'],
          ['5_10_20_60_120', '五線全多頭 (5 > 10 > 20 > 60 > 120)']
        ]
      },
      {
        id: 'macd_cross',
        label: 'MACD 交叉／狀態',
        params: [
          ['golden', '黃金交叉（今日上穿）'],
          ['death', '死亡交叉（今日下穿）'],
          ['above', '多方區域（DIF > DEA）'],
          ['below', '空方區域（DIF < DEA）']
        ]
      },
      {
        id: 'kd_cross',
        label: 'KD 交叉／狀態',
        params: [
          ['golden', '黃金交叉（今日上穿）'],
          ['death', '死亡交叉（今日下穿）'],
          ['above', '多方區域（K > D）'],
          ['below', '空方區域（K < D）']
        ]
      },
      {
        id: 'rsi_zone',
        label: 'RSI(14) 過熱／過冷',
        params: [
          ['overbought70', '高檔過熱 (≥ 70)'],
          ['overbought80', '極端過熱 (≥ 80)'],
          ['oversold30', '低檔過冷 (≤ 30)'],
          ['oversold20', '極端過冷 (≤ 20)']
        ]
      },
      {
        id: 'bias20',
        label: '20日正負乖離率',
        params: [
          ['gt5', '正乖離 > +5%'],
          ['gt10', '正乖離 > +10%'],
          ['lt-5', '負乖離 < -5%'],
          ['lt-10', '負乖離 < -10%']
        ]
      }
    ]
  },
  pv: {
    label: '二、價量指標',
    types: [
      { id: 'close_gt_ma', label: '收盤價 > 均線', params: [['5', '5日線'], ['10', '10日線'], ['20', '20日線'], ['60', '60日線']] },
      { id: 'close_lt_ma', label: '收盤價 < 均線', params: [['5', '5日線'], ['10', '10日線'], ['20', '20日線'], ['60', '60日線']] },
      { id: 'ret_pos', label: '區間漲跌幅為正 (>0%)', params: [['5', '近 5 日'], ['10', '近 10 日'], ['15', '近 15 日'], ['20', '近 20 日']] },
      { id: 'ret_neg', label: '區間漲跌幅為負 (<0%)', params: [['5', '近 5 日'], ['10', '近 10 日'], ['15', '近 15 日'], ['20', '近 20 日']] },
      { id: 'near_high', label: '距區間最高價 3% 內', params: [['5', '近 5 日'], ['10', '近 10 日'], ['15', '近 15 日'], ['20', '近 20 日']] },
      { id: 'near_low', label: '距區間最低價 3% 內', params: [['5', '近 5 日'], ['10', '近 10 日'], ['15', '近 15 日'], ['20', '近 20 日']] },
      { id: 'vol_inc', label: '當日量 > 日均量 (放量)', params: [['5', '與近 5 日比較'], ['10', '與近 10 日比較'], ['15', '與近 15 日比較'], ['20', '與近 20 日比較']] },
      { id: 'vol_dec', label: '當日量 < 日均量 (量縮)', params: [['5', '與近 5 日比較'], ['10', '與近 10 日比較'], ['15', '與近 15 日比較'], ['20', '與近 20 日比較']] },
      { id: 'day_trade_gt', label: '現股當沖比', params: [['20', '> 20%'], ['40', '> 40%'], ['60', '> 60%'], ['80', '> 80%']] }
    ]
  },
  chip: {
    label: '三、籌碼指標',
    types: [
      { id: 'foreign_buy', label: '外資連續買超', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'foreign_sell', label: '外資連續賣超', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'trust_buy', label: '投信連續買超', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'trust_sell', label: '投信連續賣超', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'dealer_buy', label: '自營商連續買超', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'dealer_sell', label: '自營商連續賣超', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'margin_inc', label: '融資連續增加', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'margin_dec', label: '融資連續減少', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'short_inc', label: '融券連續增加', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] },
      { id: 'short_dec', label: '融券連續減少', params: [['5', '≥ 5 日'], ['10', '≥ 10 日'], ['15', '≥ 15 日'], ['20', '≥ 20 日']] }
    ]
  }
};

const SLOT_NAMES = ['條件一', '條件二', '條件三', '條件四'];

let lightningState = {
  scope: 'all',
  sortBy: 'ret5d',
  sortDir: 'desc',
  q: '',
  conditions: [
    { cat: 'tech', type: 'ma_bull', param: '5_20_60' },
    { cat: 'none', type: '', param: '' },
    { cat: 'none', type: '', param: '' },
    { cat: 'none', type: '', param: '' }
  ]
};
let lastLightningData = null;

function renderConditionSlotHtml(slot, idx) {
  const catDef = COND_CATALOG[slot.cat];
  const types = catDef ? catDef.types : [];
  const activeType = types.find(t => t.id === slot.type) || types[0];
  const params = activeType ? activeType.params : [];
  return `
    <div class="ls-cond-slot ${slot.cat !== 'none' ? 'active' : ''}" data-slot="${idx}">
      <div class="ls-slot-label">${SLOT_NAMES[idx]}</div>
      <select class="select-ctrl ls-cat-sel" data-slot="${idx}">
        <option value="none" ${slot.cat === 'none' ? 'selected' : ''}>不使用</option>
        <option value="tech" ${slot.cat === 'tech' ? 'selected' : ''}>一、技術指標</option>
        <option value="pv" ${slot.cat === 'pv' ? 'selected' : ''}>二、價量指標</option>
        <option value="chip" ${slot.cat === 'chip' ? 'selected' : ''}>三、籌碼指標</option>
      </select>
      ${slot.cat !== 'none' ? `
        <select class="select-ctrl ls-type-sel" data-slot="${idx}">
          ${types.map(t => `<option value="${t.id}" ${t.id === (activeType?.id) ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
        </select>
        <select class="select-ctrl ls-param-sel" data-slot="${idx}">
          ${params.map(([k, lbl]) => `<option value="${k}" ${k === (slot.param || params[0][0]) ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
        </select>
      ` : `<div class="ls-slot-empty">選擇類別啟用條件</div>`}
    </div>
  `;
}

export async function renderMaScreenerView(container, navigateFn, skipFetch = false) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  let data = lastLightningData;
  if (!skipFetch || !data) {
    container.innerHTML = `<div class="card">正在執行閃電選股條件掃描…</div>`;
    try {
      data = await apiPost('/api/lightning-screener', lightningState);
      lastLightningData = data;
    } catch (err) {
      container.innerHTML = `<div class="card" style="color:#fda4af;">閃電選股載入失敗：${esc(err?.message || '請稍後再試')}</div>`;
      return;
    }
  }

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:21px;">⚡ 閃電選股</h2>
          <div class="card-sub">盤後資料日期：<strong>${esc(data.dataDate)}</strong> ｜ 自由組合最多 4 項條件（技術指標 / 價量指標 / 籌碼指標）</div>
        </div>
        <span class="badge" style="background:rgba(245,158,11,0.16);color:#fde68a;">篩選結果僅供研究參考・非投資買賣建議</span>
      </div>

      <!-- Scope Quick Pills -->
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;">
        ${[
          ['all', '全部（個股＋ETF）'],
          ['stock', '只看個股'],
          ['etf', '只看 ETF'],
          ['listed', '上市'],
          ['otc', '上櫃']
        ].map(([k, lbl]) => `
          <button type="button" class="ghost-btn sm ls-scope-btn ${lightningState.scope === k ? 'active' : ''}" data-scope="${k}">${lbl}</button>
        `).join('')}
      </div>

      <!-- 5-Slot Condition Builder -->
      <div class="ls-cond-grid">
        ${lightningState.conditions.map((c, i) => renderConditionSlotHtml(c, i)).join('')}
      </div>

      <!-- Sort / Search / Actions -->
      <div class="form-row" style="margin-top:12px;background:var(--bg-card-alt);padding:10px 12px;border-radius:8px;align-items:flex-end;">
        <div class="field-group">
          <label>排列依據</label>
          <select id="ls-sort-sel" class="select-ctrl">
            <option value="ret5d" ${lightningState.sortBy === 'ret5d' ? 'selected' : ''}>近 5 日表現</option>
            <option value="ret15d" ${lightningState.sortBy === 'ret15d' ? 'selected' : ''}>近 15 日表現</option>
            <option value="ret1m" ${lightningState.sortBy === 'ret1m' ? 'selected' : ''}>近 1 月表現</option>
            <option value="ret3m" ${lightningState.sortBy === 'ret3m' ? 'selected' : ''}>近 3 月表現</option>
            <option value="changePct" ${lightningState.sortBy === 'changePct' ? 'selected' : ''}>當日漲跌</option>
            <option value="volume" ${lightningState.sortBy === 'volume' ? 'selected' : ''}>成交量(張)</option>
            <option value="dayTradeRatio" ${lightningState.sortBy === 'dayTradeRatio' ? 'selected' : ''}>現股當沖比</option>
            <option value="strength" ${lightningState.sortBy === 'strength' ? 'selected' : ''}>均線發散強度</option>
            <option value="code" ${lightningState.sortBy === 'code' ? 'selected' : ''}>代號順序</option>
          </select>
        </div>
        <div class="field-group">
          <label>方向</label>
          <select id="ls-dir-sel" class="select-ctrl">
            <option value="desc" ${lightningState.sortDir === 'desc' ? 'selected' : ''}>高 → 低</option>
            <option value="asc" ${lightningState.sortDir === 'asc' ? 'selected' : ''}>低 → 高</option>
          </select>
        </div>
        <div class="field-group" style="flex:1;min-width:170px;">
          <label>結果內搜尋代號／名稱</label>
          <input type="text" id="ls-q-inp" class="input-ctrl" placeholder="輸入代號或名稱…" value="${esc(lightningState.q)}" />
        </div>
        <button type="button" id="ls-clear-btn" class="ghost-btn">清除條件</button>
        <button type="button" id="ls-apply-btn" class="btn">套用篩選</button>
      </div>

      ${data.missingDataUsed ? `<div style="margin-top:10px;padding:8px 12px;border-radius:7px;background:rgba(244,63,94,0.12);border:1px solid rgba(251,113,133,0.45);color:#fecdd3;font-size:13px;">⚠ 您勾選了免費盤後資料源目前暫無提供之欄位（現股當沖比／內外盤均量／個股融資融券連續序列），系統遵循誠實原則不編造數據，故無符合結果。</div>` : ''}

      <div style="font-size:14px;color:#cbd5e1;margin-top:10px;">
        目前條件共篩選出 <strong style="color:#38bdf8;font-size:17px;">${fmtInt(data.totalMatched)}</strong> 檔標的。
      </div>
    </div>

    <div class="card">
      <div class="table-scroll">
        <table class="data-table ls-result-table">
          <thead>
            <tr>
              <th>代號 / 名稱</th>
              <th>市場</th>
              <th class="num-col">收盤價</th>
              <th class="num-col">當日漲跌</th>
              <th class="num-col">近 5 日</th>
              <th class="num-col">近 15 日</th>
              <th class="num-col">近 1 月</th>
              <th class="num-col">近 3 月</th>
              <th class="num-col">現股當沖比</th>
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
                <td class="num-col ${colorCls(it.ret5d)}">${it.ret5d != null ? fmtPct(it.ret5d) : '—'}</td>
                <td class="num-col ${colorCls(it.ret15d)}">${it.ret15d != null ? fmtPct(it.ret15d) : '—'}</td>
                <td class="num-col ${colorCls(it.ret1m)}">${it.ret1m != null ? fmtPct(it.ret1m) : '—'}</td>
                <td class="num-col ${colorCls(it.ret3m)}">${it.ret3m != null ? fmtPct(it.ret3m) : '—'}</td>
                <td class="num-col" style="color:#94a3b8;">${it.dayTradeRatio != null ? `${fmtNum(it.dayTradeRatio, 1)}%` : '無資料'}</td>
                <td class="num-col">${fmtInt(it.volumeLots)}</td>
                <td>
                  <div style="display:flex;gap:5px;">
                    <button type="button" class="btn sm ls-jump-stock" data-code="${esc(it.code)}">分析</button>
                    ${it.isEtf ? `<button type="button" class="ghost-btn sm ls-jump-etf" data-code="${esc(it.code)}">ETF詳情</button>` : ''}
                  </div>
                </td>
              </tr>
            `).join('') : `<tr><td colspan="11" style="text-align:center;padding:26px;color:#94a3b8;font-size:15px;">目前條件下無符合標的，可調整或關閉部分條件。</td></tr>`}
          </tbody>
        </table>
      </div>
      <div style="font-size:12.5px;color:#64748b;margin-top:10px;">${esc(data.note)}</div>
    </div>
  `;

  container.querySelectorAll('.ls-scope-btn').forEach(btn => btn.addEventListener('click', () => {
    lightningState.scope = btn.dataset.scope;
    renderMaScreenerView(container, navigateFn);
  }));

  container.querySelectorAll('.ls-cat-sel').forEach(sel => sel.addEventListener('change', () => {
    const idx = Number(sel.dataset.slot);
    const cat = sel.value;
    if (cat === 'none') {
      lightningState.conditions[idx] = { cat: 'none', type: '', param: '' };
    } else {
      const firstType = COND_CATALOG[cat].types[0];
      lightningState.conditions[idx] = { cat, type: firstType.id, param: firstType.params[0][0] };
    }
    renderMaScreenerView(container, navigateFn, true);
  }));

  container.querySelectorAll('.ls-type-sel').forEach(sel => sel.addEventListener('change', () => {
    const idx = Number(sel.dataset.slot);
    const cat = lightningState.conditions[idx].cat;
    const tObj = COND_CATALOG[cat]?.types.find(t => t.id === sel.value);
    lightningState.conditions[idx].type = sel.value;
    lightningState.conditions[idx].param = tObj ? tObj.params[0][0] : '';
    renderMaScreenerView(container, navigateFn, true);
  }));

  container.querySelectorAll('.ls-param-sel').forEach(sel => sel.addEventListener('change', () => {
    const idx = Number(sel.dataset.slot);
    lightningState.conditions[idx].param = sel.value;
  }));

  const applyFilters = () => {
    lightningState.sortBy = document.getElementById('ls-sort-sel')?.value || 'ret5d';
    lightningState.sortDir = document.getElementById('ls-dir-sel')?.value || 'desc';
    lightningState.q = document.getElementById('ls-q-inp')?.value || '';
    renderMaScreenerView(container, navigateFn);
  };

  document.getElementById('ls-apply-btn')?.addEventListener('click', applyFilters);
  document.getElementById('ls-sort-sel')?.addEventListener('change', applyFilters);
  document.getElementById('ls-dir-sel')?.addEventListener('change', applyFilters);
  document.getElementById('ls-q-inp')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') applyFilters(); });
  document.getElementById('ls-clear-btn')?.addEventListener('click', () => {
    lightningState.conditions = lightningState.conditions.map(() => ({ cat: 'none', type: '', param: '' }));
    lightningState.q = '';
    renderMaScreenerView(container, navigateFn);
  });

  container.querySelectorAll('.ls-jump-stock').forEach(btn => btn.addEventListener('click', () => {
    navigateFn('stock', { code: btn.dataset.code, tab: 'overview' });
  }));
  container.querySelectorAll('.ls-jump-etf').forEach(btn => btn.addEventListener('click', () => {
    navigateFn('etf-detail', { code: btn.dataset.code });
  }));
}

/**
 * 2. 三大法人買賣超前30名排行 (v1.5.1)
 */
let instRankState = {
  days: '1', // 1 | 5 | 20
  party: 'foreign', // foreign | trust | dealer | total
  side: 'buy', // buy | sell
  includeEtf: false
};

export async function renderInstRankingView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  const qs = new URLSearchParams({
    days: instRankState.days,
    investor: instRankState.party,
    includeEtf: String(instRankState.includeEtf)
  });

  container.innerHTML = `<div class="card">正在載入三大法人買賣超排行（T86 盤後資料）…</div>`;
  let data;
  try {
    data = await apiGet(`/api/institutional-ranking?${qs.toString()}`);
  } catch (err) {
    container.innerHTML = `<div class="card" style="color:#fda4af;">三大法人排行載入失敗：${esc(err?.message || '請稍後再試')}</div>`;
    return;
  }

  const items = instRankState.side === 'buy' ? (data.topBuy || []) : (data.topSell || []);
  const startDate = (data.datesIncluded && data.datesIncluded.length > 0) ? data.datesIncluded[0] : data.dataDate;
  const partyLbl = { foreign: '外資', trust: '投信', dealer: '自營商', total: '三大法人合計' }[instRankState.party];
  const sideLbl = instRankState.side === 'buy' ? '買超' : '賣超';

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:19px;">🏛️ 三大法人${sideLbl}前 30 名排行（${partyLbl}）</h2>
          <div class="card-sub">
            盤後資料日期：<strong>${esc(data.dataDate)}</strong> ｜ 統計區間：<strong>${esc(startDate)} ～ ${esc(data.dataDate)}（近 ${data.days} 日）</strong> ｜ 來源：${esc(data.source || '證交所 T86 等盤後資料')}
          </div>
        </div>
        <span class="badge" style="background:rgba(245,158,11,0.16);color:#fde68a;">排行僅供參考・非投資建議，不預測漲跌</span>
      </div>

      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
        <div class="seg-group">
          ${[['foreign', '外資'], ['trust', '投信'], ['dealer', '自營商'], ['total', '合計']].map(([k, lbl]) => `
            <button type="button" class="seg-btn ir-party-btn ${instRankState.party === k ? 'active' : ''}" data-party="${k}">${lbl}</button>
          `).join('')}
        </div>

        <div class="seg-group">
          <button type="button" class="seg-btn ir-side-btn ${instRankState.side === 'buy' ? 'active' : ''}" data-side="buy">買超前 30</button>
          <button type="button" class="seg-btn ir-side-btn ${instRankState.side === 'sell' ? 'active' : ''}" data-side="sell">賣超前 30</button>
        </div>

        <div class="seg-group">
          ${[['1', '近 1 日'], ['5', '近 5 日'], ['20', '近 20 日']].map(([d, lbl]) => `
            <button type="button" class="seg-btn ir-days-btn ${instRankState.days === d ? 'active' : ''}" data-days="${d}">${lbl}</button>
          `).join('')}
        </div>

        <label style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;color:#e2e8f0;">
          <input type="checkbox" id="ir-inc-etf" ${instRankState.includeEtf ? 'checked' : ''} />
          <span>含 ETF（預設只看個股）</span>
        </label>
      </div>
    </div>

    <div class="card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:52px;">名次</th>
              <th>代號 / 名稱</th>
              <th>市場</th>
              <th class="num-col">${partyLbl}${sideLbl}(張)</th>
              <th class="num-col">估算金額(億)</th>
              <th class="num-col">收盤價</th>
              <th class="num-col">當日漲跌</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${items.length > 0 ? items.map(it => `
              <tr>
                <td><span class="badge" style="background:${it.rank <= 3 ? 'rgba(245,158,11,0.22)' : 'rgba(255,255,255,0.06)'};color:${it.rank <= 3 ? '#fde68a' : '#cbd5e1'};">${it.rank}</span></td>
                <td><strong style="color:#7dd3fc;font-family:Consolas,monospace;">${esc(it.code)}</strong> <strong>${esc(it.name)}</strong></td>
                <td>${marketBadgeHtml(it)}</td>
                <td class="num-col ${colorCls(it.netLots)}"><strong>${it.netLots > 0 ? '+' : ''}${fmtInt(it.netLots)}</strong></td>
                <td class="num-col ${colorCls(it.estAmountBillion)}">${it.estAmountBillion != null ? `${it.estAmountBillion > 0 ? '+' : ''}${fmtNum(it.estAmountBillion, 2)} 億` : '無資料'}</td>
                <td class="num-col">${fmtNum(it.close, 2, '—')}</td>
                <td class="num-col ${colorCls(it.changePct)}">${fmtPct(it.changePct)}</td>
                <td>
                  <button type="button" class="btn sm ir-jump-btn" data-code="${esc(it.code)}">分析</button>
                </td>
              </tr>
            `).join('') : `<tr><td colspan="8" style="text-align:center;padding:24px;color:#94a3b8;">目前無資料</td></tr>`}
          </tbody>
        </table>
      </div>
      <div style="font-size:12px;color:#64748b;margin-top:10px;">${esc(data.disclaimer || '')}</div>
    </div>
  `;

  container.querySelectorAll('.ir-party-btn').forEach(btn => btn.addEventListener('click', () => {
    instRankState.party = btn.getAttribute('data-party');
    renderInstRankingView(container, navigateFn);
  }));
  container.querySelectorAll('.ir-side-btn').forEach(btn => btn.addEventListener('click', () => {
    instRankState.side = btn.getAttribute('data-side');
    renderInstRankingView(container, navigateFn);
  }));
  container.querySelectorAll('.ir-days-btn').forEach(btn => btn.addEventListener('click', () => {
    instRankState.days = btn.getAttribute('data-days');
    renderInstRankingView(container, navigateFn);
  }));
  document.getElementById('ir-inc-etf')?.addEventListener('change', (e) => {
    instRankState.includeEtf = e.target.checked;
    renderInstRankingView(container, navigateFn);
  });
  container.querySelectorAll('.ir-jump-btn').forEach(btn => btn.addEventListener('click', () => {
    navigateFn('stock', { code: btn.getAttribute('data-code'), tab: 'overview' });
  }));
}
