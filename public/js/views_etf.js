import {
  AppState,
  apiGet,
  apiPost,
  isInWatchlist,
  toggleWatchlist,
  addToCompareList,
  setCompareList,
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
import { renderMultiLineSvg, renderMonthlyBarSvg } from './charts.js';

export async function ensureEtfsLoaded() {
  if (!AppState.etfsData) {
    const data = await apiGet('/api/etfs');
    AppState.etfsData = data;
    AppState.etfMap = new Map((data.etfs || []).map(e => [e.code, e]));
  }
  return AppState.etfsData;
}

function renderEtfSquareCard(e) {
  const watched = isInWatchlist(e.code);
  const ret1y = e.returns?.y1;
  return `
    <div class="etf-square-card" data-etf-card="${esc(e.code)}">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:6px;">
        <div style="min-width:0;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong style="color:#7dd3fc;font-family:Consolas,monospace;font-size:15px;">${esc(e.code)}</strong>
            <span class="badge ${e.market === '上市' ? 'badge-listed' : 'badge-otc'}">${esc(e.market)}</span>
            ${e.isNewListing ? '<span class="badge badge-new">新上市</span>' : ''}
            ${belowMa60TagHtml(e)}
          </div>
          <div style="font-weight:700;font-size:14.5px;margin-top:3px;color:#f8fafc;">${esc(e.name)}</div>
        </div>
        <button type="button" class="ghost-btn sm etf-watch-btn" data-watch="${esc(e.code)}" title="加入或移除自選股">
          ${watched ? '★ 已自選' : '☆ 自選'}
        </button>
      </div>

      <div style="font-size:11.5px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
        指數：${esc(e.benchmark || '無資料')}
      </div>

      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:rgba(9,14,26,0.55);padding:7px 8px;border-radius:6px;font-size:12px;">
        <div>
          <div style="color:#64748b;font-size:10.5px;">市價 / 漲跌</div>
          <div class="${colorCls(e.changePct)}" style="font-weight:700;font-family:Consolas,monospace;">
            ${fmtNum(e.close, 2)}<br/><span style="font-size:11px;">${fmtPct(e.changePct)}</span>
          </div>
        </div>
        <div>
          <div style="color:#64748b;font-size:10.5px;">整年殖利率</div>
          <div style="font-weight:700;font-family:Consolas,monospace;color:#e2e8f0;">
            ${e.dividendYield > 0 ? fmtNum(e.dividendYield, 2) + '%' : '—'}
            <div style="font-size:10.5px;color:#94a3b8;">${esc(e.divFreqLabel)}</div>
          </div>
        </div>
        <div>
          <div style="color:#64748b;font-size:10.5px;">近1年(含息)</div>
          <div class="${colorCls(ret1y)}" style="font-weight:700;font-family:Consolas,monospace;">
            ${ret1y != null ? fmtPct(ret1y) : '未滿1年'}
          </div>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:#94a3b8;">
        <span>規模：${e.aumBillion != null ? fmtNum(e.aumBillion, 1) + ' 億' : '無資料'}</span>
        <span>折溢價：<strong class="${colorCls(e.premiumDiscountPct)}">${e.premiumDiscountPct != null ? fmtPct(e.premiumDiscountPct) : '無資料'}</strong></span>
      </div>
    </div>
  `;
}

function bindEtfCardEvents(container, navigateFn, fromRoute) {
  container.querySelectorAll('.etf-watch-btn').forEach(btn => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const code = btn.getAttribute('data-watch');
      const nowIn = toggleWatchlist(code);
      btn.textContent = nowIn ? '★ 已自選' : '☆ 自選';
    });
  });

  container.querySelectorAll('[data-etf-card]').forEach(card => {
    card.addEventListener('click', () => {
      const code = card.getAttribute('data-etf-card');
      AppState.previousRoute = fromRoute;
      navigateFn('etf-detail', { code });
    });
  });
}

/**
 * 1. ETF 介紹首頁（分類方格牆 ＋ 多標籤疊加取交集 ＋ 個股分析明顯入口）
 */
export async function renderEtfHomeView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  const data = await ensureEtfsLoaded();
  const allEtfs = data.etfs || [];
  const overlayTags = AppState.etfOverlayTags || [];
  const isOverlayMode = AppState.etfOverlayMode;

  // Filter ETFs by intersection of overlayTags
  const matchedEtfs = overlayTags.length > 0
    ? allEtfs.filter(e => overlayTags.every(t => (e.tags || []).includes(t)))
    : [];

  // Count helper: in overlay mode, show intersection count if this tag is added; in normal mode, show total count for tag
  const countForTag = (tag) => {
    if (!isOverlayMode || overlayTags.length === 0) {
      return allEtfs.filter(e => (e.tags || []).includes(tag)).length;
    }
    const nextTags = overlayTags.includes(tag) ? overlayTags : [...overlayTags, tag];
    return allEtfs.filter(e => nextTags.every(t => (e.tags || []).includes(t))).length;
  };

  container.innerHTML = `
    <div class="card" style="background:linear-gradient(135deg,#121a2f,#172544);">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div>
          <h2 style="margin:0;font-size:20px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span>台股上市＋上櫃全部 ETF 總覽</span>
            <span class="badge badge-etf">共收錄 ${data.count} 檔</span>
          </h2>
          <div style="font-size:12.5px;color:#94a3b8;margin-top:4px;">
            盤後資料日期：<strong>${esc(data.dataDate)}</strong>（每日約 18:30 後自動更新，新上市自動標「新上市」、下市自動移除）｜全站漲跌皆採<strong>配息再投入＋分割還原之含息口徑</strong>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="etf-goto-stock-btn" class="btn accent">📊 前往個股 AI 分析・技術面 →</button>
          <button type="button" id="etf-goto-compare-btn" class="ghost-btn">⇄ ETF 並排比較</button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;margin-top:14px;align-items:center;" class="etf-home-bar">
        <div id="etf-local-search"></div>
        <button type="button" id="toggle-overlay-mode-btn" class="${isOverlayMode ? 'btn' : 'ghost-btn'}">
          ${isOverlayMode ? '✓ 多分類疊加交集模式（開啟中）' : '⊕ 開啟多分類疊加取交集'}
        </button>
      </div>

      ${isOverlayMode ? `
        <div class="info-banner" style="margin-top:12px;margin-bottom:0;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <div>
              <strong>疊加取交集模式：</strong>點選下方任意多個分類方格可取交集篩選。
              ${overlayTags.length > 0
                ? `目前已選：${overlayTags.map(t => `<span class="badge badge-etf" style="margin-right:5px;">${esc(t)}</span>`).join('')} → 符合交集共 <strong>${matchedEtfs.length}</strong> 檔`
                : '尚未點選條件，請點選下方分類方格進行疊加（例如：上市 ＋ 高股息 ＋ 季配息）。'}
            </div>
            <div style="display:flex;gap:6px;">
              ${overlayTags.length > 0 ? `
                <button type="button" id="open-overlay-catpage-btn" class="btn sm">進入此交集獨立分類頁 (${matchedEtfs.length})</button>
                <button type="button" id="clear-overlay-tags-btn" class="ghost-btn sm">清除條件</button>
              ` : ''}
            </div>
          </div>
        </div>
      ` : `
        <div style="font-size:12px;color:#94a3b8;margin-top:10px;">
          💡 點擊任一分類方格直接進入「獨立分類頁」；若想同時勾選多個標籤取交集（如「半導體 ∩ 月配息」），請點右上方「開啟多分類疊加取交集」。
        </div>
      `}
    </div>

    ${isOverlayMode && overlayTags.length > 0 ? `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">疊加交集結果：${overlayTags.map(esc).join(' ∩ ')}（共 ${matchedEtfs.length} 檔）</h3>
          <span class="card-sub">報酬口徑：含息（配息再投入＋分割還原）｜資料日期：${esc(data.dataDate)}</span>
        </div>
        ${matchedEtfs.length > 0
          ? `<div class="etf-card-grid" id="overlay-result-grid">${matchedEtfs.map(renderEtfSquareCard).join('')}</div>`
          : `<div style="padding:20px;text-align:center;color:#94a3b8;">目前疊加的條件交集為 0 檔，請點擊上方已選分類取消部分條件。</div>`}
      </div>
    ` : ''}

    ${(data.categoryGroups || []).map(grp => `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${esc(grp.groupTitle)}</h3>
          <span class="card-sub">${esc(grp.description)}</span>
        </div>
        ${grp.subgroups.map(sub => `
          <div style="margin-bottom:12px;">
            <div style="font-size:12px;font-weight:700;color:#7dd3fc;margin-bottom:6px;">${esc(sub.title)}</div>
            <div class="cat-wall-grid">
              ${sub.tags.map(tag => {
                const cnt = countForTag(tag);
                const selected = isOverlayMode && overlayTags.includes(tag);
                return `
                  <button type="button" class="cat-tile ${selected ? 'selected' : ''}" data-cat-tag="${esc(tag)}">
                    <span class="cat-tile-name">${esc(tag)}</span>
                    <span class="cat-tile-count">${cnt} 檔</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    `).join('')}
  `;

  // Mount ETF Search Autocomplete
  mountAutocomplete(document.getElementById('etf-local-search'), {
    placeholder: '搜尋全部 ETF 代號或名稱（如 0050、台灣50、0056、高股息、美債）',
    buttonText: '查看詳情',
    filterFn: (s) => s.isEtf,
    onSelect: (sec) => {
      AppState.previousRoute = { view: 'etf-home' };
      navigateFn('etf-detail', { code: sec.code });
    }
  });

  document.getElementById('etf-goto-stock-btn')?.addEventListener('click', () => {
    navigateFn('stock', { code: AppState.currentStockCode || '2330', tab: 'overview' });
  });
  document.getElementById('etf-goto-compare-btn')?.addEventListener('click', () => {
    navigateFn('etf-compare');
  });

  document.getElementById('toggle-overlay-mode-btn')?.addEventListener('click', () => {
    AppState.etfOverlayMode = !AppState.etfOverlayMode;
    if (!AppState.etfOverlayMode) AppState.etfOverlayTags = [];
    renderEtfHomeView(container, navigateFn);
  });

  document.getElementById('clear-overlay-tags-btn')?.addEventListener('click', () => {
    AppState.etfOverlayTags = [];
    renderEtfHomeView(container, navigateFn);
  });

  document.getElementById('open-overlay-catpage-btn')?.addEventListener('click', () => {
    if (AppState.etfOverlayTags.length > 0) {
      navigateFn('etf-category', { tags: [...AppState.etfOverlayTags] });
    }
  });

  container.querySelectorAll('[data-cat-tag]').forEach(tile => {
    tile.addEventListener('click', () => {
      const tag = tile.getAttribute('data-cat-tag');
      if (AppState.etfOverlayMode) {
        const idx = AppState.etfOverlayTags.indexOf(tag);
        if (idx >= 0) AppState.etfOverlayTags.splice(idx, 1);
        else AppState.etfOverlayTags.push(tag);
        renderEtfHomeView(container, navigateFn);
      } else {
        navigateFn('etf-category', { tags: [tag] });
      }
    });
  });

  const overlayGrid = document.getElementById('overlay-result-grid');
  if (overlayGrid) {
    bindEtfCardEvents(overlayGrid, navigateFn, { view: 'etf-home' });
  }
}

/**
 * 2. ETF 獨立分類頁
 * STRICT RULE: "點分類進新頁，上方只留回首頁按鈕與分類標題，下面直接是方格，不要搜尋與篩選列；詳情返回回到分類頁。"
 */
export async function renderEtfCategoryPageView(container, navigateFn) {
  // Hide global top search/filter bar so the category page ONLY has Back button + Category Title + ETF Squares!
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.add('hidden');

  const data = await ensureEtfsLoaded();
  const tags = AppState.currentCategoryTags?.length ? AppState.currentCategoryTags : ['高股息'];
  const matched = (data.etfs || []).filter(e => tags.every(t => (e.tags || []).includes(t)));
  const titleText = tags.join(' ∩ ');

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px;flex-wrap:wrap;padding-bottom:12px;border-bottom:1px solid var(--border);">
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <button type="button" id="cat-back-home-btn" class="ghost-btn">← 回 ETF 首頁</button>
        <h2 style="margin:0;font-size:20px;font-weight:800;color:#f8fafc;">
          ${esc(titleText)} <span style="font-size:14px;color:#7dd3fc;font-weight:600;">（共 ${matched.length} 檔）</span>
        </h2>
      </div>
      <span style="font-size:12px;color:#94a3b8;">近1年漲跌為含息口徑｜盤後日期：${esc(data.dataDate)}（證交所／櫃買中心）</span>
    </div>

    ${matched.length > 0
      ? `<div class="etf-card-grid" id="cat-etf-grid">${matched.map(renderEtfSquareCard).join('')}</div>`
      : `<div class="card" style="text-align:center;color:#94a3b8;padding:30px;">此分類目前無符合之掛牌 ETF。</div>`}
  `;

  document.getElementById('cat-back-home-btn')?.addEventListener('click', () => {
    if (topbar) topbar.classList.remove('hidden');
    navigateFn('etf-home');
  });

  const grid = document.getElementById('cat-etf-grid');
  if (grid) {
    bindEtfCardEvents(grid, navigateFn, { view: 'etf-category', tags: [...tags] });
  }
}

/**
 * 3. ETF 詳情頁
 */
export async function renderEtfDetailView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  await ensureEtfsLoaded();
  const code = AppState.currentEtfCode || '0050';
  container.innerHTML = `<div class="card">正在載入 ${esc(code)} 完整盤後詳情…</div>`;

  let payload;
  try {
    payload = await apiGet(`/api/etf/${encodeURIComponent(code)}`);
  } catch (err) {
    container.innerHTML = `<div class="card"><p class="up">載入失敗：${esc(err.message)}</p><button class="btn" id="err-back">返回 ETF 首頁</button></div>`;
    document.getElementById('err-back')?.addEventListener('click', () => navigateFn('etf-home'));
    return;
  }

  const e = payload.etf;
  const watched = isInWatchlist(e.code);
  const prev = AppState.previousRoute;
  const backLabel = (prev && prev.view === 'etf-category' && prev.tags?.length)
    ? `← 返回「${prev.tags.join(' ∩ ')}」分類頁`
    : '← 返回 ETF 首頁';

  const instDaily = (payload.institutional?.daily || []).slice().reverse();
  const tdcc = e.tdcc;

  // Price & Total-Return chart lines
  const chartBars = (payload.bars || []).slice(-180);
  const priceChartHtml = chartBars.length >= 5
    ? renderMultiLineSvg(chartBars, [
        { key: 'close', label: '每日收盤市價', color: '#38bdf8' },
        { key: 'adjClose', label: '含息還原價格序列', color: '#fbbf24', dashed: true }
      ], { yFormat: v => v.toFixed(2) })
    : '<div style="padding:16px;color:#94a3b8;">歷史日線資料不足</div>';

  container.innerHTML = `
    <div class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
        <button type="button" id="etf-detail-back-btn" class="ghost-btn">${esc(backLabel)}</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="etf-detail-watch-btn" class="ghost-btn">${watched ? '★ 已在自選股' : '☆ 加入自選股'}</button>
          <button type="button" id="etf-detail-cmp-btn" class="ghost-btn">⇄ 加入 ETF 比較</button>
          <button type="button" id="etf-jump-ai-btn" class="btn accent">📊 一鍵跳個股 AI 分析（技術面）→</button>
        </div>
      </div>

      <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:14px;flex-wrap:wrap;">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span style="font-size:24px;font-weight:900;color:#7dd3fc;font-family:Consolas,monospace;">${esc(e.code)}</span>
            <h2 style="margin:0;font-size:22px;font-weight:800;">${esc(e.name)}</h2>
            <span class="badge ${e.market === '上市' ? 'badge-listed' : 'badge-otc'}">${esc(e.market)} ETF</span>
            ${e.isNewListing ? '<span class="badge badge-new">新上市</span>' : ''}
            ${belowMa60TagHtml(e)}
          </div>
          <div style="font-size:12.5px;color:#94a3b8;margin-top:4px;">${esc(e.fullName)}</div>
          <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;">
            ${(e.tags || []).map(t => `<span class="badge" style="background:rgba(255,255,255,0.06);color:#cbd5e1;">${esc(t)}</span>`).join('')}
          </div>
        </div>
        <div style="text-align:right;">
          <div class="${colorCls(e.change)}" style="font-size:28px;font-weight:900;font-family:Consolas,monospace;">
            ${fmtNum(e.close, 2)}
            <span style="font-size:15px;">${e.change > 0 ? '+' : ''}${fmtNum(e.change, 2, '0.00')} (${fmtPct(e.changePct)})</span>
          </div>
          <div style="font-size:12px;color:#94a3b8;">
            盤後資料日期：<strong>${esc(e.dataDate)}</strong> ｜ 來源：證交所／櫃買中心盤後行情與 e添富
          </div>
        </div>
      </div>
    </div>

    <!-- KPI Grid: NAV, Premium/Discount, AUM, Dividend Yield -->
    <div class="kpi-row">
      <div class="kpi-box">
        <div class="kpi-label">官方每單位淨值 (NAV)</div>
        <div class="kpi-val">${fmtNum(e.nav, 2)}</div>
        <div class="kpi-sub ${colorCls(e.navChangePct)}">日變化：${e.navChange != null ? (e.navChange > 0 ? '+' : '') + e.navChange : '—'} (${fmtPct(e.navChangePct, 2, '—')})｜${esc(e.navDate)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">折溢價率</div>
        <div class="kpi-val ${colorCls(e.premiumDiscountPct)}">${fmtPct(e.premiumDiscountPct)}</div>
        <div class="kpi-sub">${e.premiumDiscountPct > 0.5 ? '溢價偏高（市價高於淨值）' : (e.premiumDiscountPct < -0.5 ? '折價中（市價低於淨值）' : '位於 ±0.5% 合理區間')}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">基金資產規模</div>
        <div class="kpi-val">${e.aumBillion != null ? fmtNum(e.aumBillion, 2) + ' 億' : '無資料'}</div>
        <div class="kpi-sub">成交量：${fmtInt(e.volumeLots)} 張</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">整年配息殖利率（近12月）</div>
        <div class="kpi-val" style="color:#fbbf24;">${e.dividendYield > 0 ? fmtNum(e.dividendYield, 2) + '%' : '0.00%'}</div>
        <div class="kpi-sub">近12月合計配息 ${fmtNum(e.last12MDividend, 3)} 元｜${esc(e.divFreqLabel)}</div>
      </div>
    </div>

    <!-- Basic Info & Honest Expense Breakdown -->
    <div class="grid-2">
      <div class="card">
        <div class="card-header"><h3 class="card-title">基本資料與追蹤指數</h3></div>
        <table class="data-table">
          <tr><th>追蹤指數</th><td style="white-space:normal;">${esc(e.benchmark)}</td></tr>
          <tr><th>發行投信公司</th><td>${esc(e.issuer)}</td></tr>
          <tr><th>基金經理人</th><td>${esc(e.manager)}</td></tr>
          <tr><th>成立／掛牌日期</th><td>${esc(e.inceptionDate || e.listingDate || '無資料')}（約 ${e.ageYears != null ? e.ageYears + ' 年' : '—'}）</td></tr>
          <tr><th>主要投資區域</th><td>${esc(e.investRegion)}</td></tr>
          <tr><th>收益分配頻率</th><td>${esc(e.divFreqLabel)}</td></tr>
          ${payload.splits?.length ? `<tr><th>歷史分割紀錄</th><td>${payload.splits.map(s => `${s.date} 分割比例 ${s.ratio}（含息報酬已完整還原）`).join('；')}</td></tr>` : ''}
        </table>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">費用結構（嚴格區分總費用率與管理費）</h3>
        </div>
        <table class="data-table">
          <tr>
            <th>投信投顧公會年度總費用率</th>
            <td>
              ${e.sitcaTotalExpenseRatio != null
                ? `<strong>${fmtNum(e.sitcaTotalExpenseRatio, 2)}%</strong>（${esc(e.sitcaExpenseYear)} 年度）`
                : `<span style="color:#fbbf24;font-weight:700;">無資料</span> <span style="font-size:11.5px;color:#94a3b8;">（官方免授權 API 未揭露或未滿完整會計年度）</span>`}
            </td>
          </tr>
          <tr>
            <th>經理費（管理費，另列）</th>
            <td><strong>${esc(e.managementFee)}</strong></td>
          </tr>
          <tr>
            <th>保管費（另列）</th>
            <td style="white-space:normal;font-size:12px;">${esc(e.custodianFee)}</td>
          </tr>
        </table>
        <div class="honest-banner" style="margin-top:10px;margin-bottom:0;">
          <strong>誠實標示說明：</strong>「經理費（管理費）」僅為投信固定管理費率，不包含交易手續費、指數授權費與其他帳列實支費用，<strong>絕不可將管理費直接當作年度總費用率</strong>。
        </div>
      </div>
    </div>

    <!-- Total-Return Multi-Period Performance & Price/NAV History -->
    <div class="card" style="margin-top:14px;">
      <div class="card-header">
        <h3 class="card-title">各期間含息總報酬（配息再投入＋分割還原口徑）</h3>
        <span class="card-sub">資料日期：${esc(e.dataDate)} ｜ 來源：證交所／櫃買中心／Yahoo Finance 還原權息序列</span>
      </div>
      <div class="kpi-row">
        ${[
          ['近 1 週 (含息)', e.returns?.w1],
          ['近 1 月 (含息)', e.returns?.m1],
          ['近 3 月 (含息)', e.returns?.m3],
          ['近 6 月 (含息)', e.returns?.m6],
          ['近 1 年 (含息)', e.returns?.y1],
          ['近 3 年 (含息)', e.returns?.y3],
          ['近 5 年 (含息)', e.returns?.y5],
          ['今年以來 (含息)', e.returns?.ytd]
        ].map(([lbl, val]) => `
          <div class="kpi-box">
            <div class="kpi-label">${lbl}</div>
            <div class="kpi-val ${colorCls(val)}" style="font-size:16px;">${val != null ? fmtPct(val) : '資料不足'}</div>
            <div class="kpi-sub">${val == null ? '成立未滿該期間' : '含息還原口徑'}</div>
          </div>
        `).join('')}
      </div>
      <div class="chart-box">${priceChartHtml}</div>
      <div style="margin-top:10px;font-size:12px;color:#94a3b8;">
        <strong>每日淨值與折溢價累積紀錄（自建置日起累積，目前已累積 ${payload.navHistory?.length || 0} 日快照）：</strong>
        ${(payload.navHistory || []).slice(-5).map(n => `[${esc(n.date)} 市價 ${fmtNum(n.price, 2)} / 淨值 ${fmtNum(n.nav, 2)} / 折溢價 ${fmtPct(n.premiumDiscountPct)}]`).join(' 、 ') || '無資料'}
      </div>
    </div>

    <!-- Top 10 Holdings + Industry Classification + Snapshot Changelog -->
    <div class="grid-2" style="margin-top:14px;">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">前十大成分股與行業分類</h3>
          <span class="card-sub">僅揭露前十大（合計占 ${fmtNum(e.top10Concentration, 2)}%｜台積電占 ${fmtNum(e.tsmcWeight, 2)}%）｜資料日：${esc(e.top10Date)}</span>
        </div>
        ${e.top10Holdings?.length ? `
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>排名</th><th>代號</th><th>成分名稱</th><th>行業類別</th><th class="num-col">權重 %</th></tr></thead>
              <tbody>
                ${e.top10Holdings.map(h => `
                  <tr>
                    <td>#${h.rank}</td>
                    <td style="font-family:Consolas,monospace;color:#7dd3fc;">
                      ${AppState.secMap.has(h.code) ? `<a href="#" data-jump-stock="${esc(h.code)}">${esc(h.code)}</a>` : esc(h.code)}
                    </td>
                    <td>${esc(h.name)}</td>
                    <td><span class="badge" style="background:rgba(56,189,248,0.1);color:#bae6fd;">${esc(h.industry)}</span></td>
                    <td class="num-col"><strong>${fmtNum(h.weight, 2)}%</strong></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : `<div style="color:#94a3b8;padding:12px 0;">此類型 ETF（如期貨型或新掛牌）目前無公開前十大股票/債券明細。</div>`}
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">成分股進出紀錄（每日快照比對・僅前十大）</h3>
        </div>
        <div class="honest-banner">
          <strong>範圍標明：</strong>本紀錄以每日盤後抓取之<strong>前十大成分股快照</strong>自動比對進出變化（僅涵蓋前十大，第 11 名以後之權重調整不在前十大快照範圍內）。
        </div>
        ${e.holdingsChangelog?.length ? `
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${e.holdingsChangelog.map(log => `
              <div style="padding:8px 10px;background:var(--bg-card-alt);border-radius:6px;font-size:12.5px;">
                <div style="font-weight:700;color:#7dd3fc;">比對日期：${esc(log.date)}（對照 ${esc(log.comparedTo)}）</div>
                ${log.entered?.length ? `<div class="up">＋ 新進前十大：${esc(log.entered.join('、'))}</div>` : ''}
                ${log.exited?.length ? `<div class="down">－ 移出前十大：${esc(log.exited.join('、'))}</div>` : ''}
              </div>
            `).join('')}
          </div>
        ` : `
          <div style="padding:14px;background:var(--bg-card-alt);border-radius:8px;color:#cbd5e1;font-size:13px;">
            ✓ 已建立 <strong>${esc(e.dataDate)}</strong> 前十大成分股基準快照（共 ${e.top10Holdings?.length || 0} 檔）。自建置日起，每日傍晚盤後更新時將自動比對並累積前十大成分股新增與剔除紀錄。
          </div>
        `}

        ${e.industryWeights?.length ? `
          <div style="margin-top:14px;">
            <div style="font-size:13px;font-weight:700;margin-bottom:6px;">整體產業分布權重</div>
            ${e.industryWeights.slice(0, 6).map(iw => `
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;font-size:12px;">
                <span style="width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(iw.name)}</span>
                <div style="flex:1;height:7px;background:#0b1120;border-radius:4px;overflow:hidden;">
                  <div style="width:${Math.min(100, iw.weight)}%;height:100%;background:#38bdf8;"></div>
                </div>
                <span style="width:48px;text-align:right;font-family:Consolas,monospace;">${fmtNum(iw.weight, 1)}%</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    </div>

    <!-- Three Institutional Investors & TDCC Big Shareholders (集保千張大戶) -->
    <div class="grid-2" style="margin-top:14px;">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">三大法人近期買賣超紀錄（單位：張）</h3>
          <span class="card-sub">來源：證交所 T86／櫃買中心盤後日報</span>
        </div>
        ${instDaily.length ? `
          <div class="table-scroll" style="max-height:260px;overflow-y:auto;">
            <table class="data-table">
              <thead><tr><th>日期</th><th class="num-col">外資</th><th class="num-col">投信</th><th class="num-col">自營商</th><th class="num-col">合計</th></tr></thead>
              <tbody>
                ${instDaily.slice(0, 12).map(r => `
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
        ` : `<div style="color:#94a3b8;">目前無三大法人買賣超資料</div>`}
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">大股東動向（集保千張大戶與受益人結構）</h3>
          <span class="card-sub">集保統計日：${esc(tdcc?.date || payload.tdccDate || '無資料')}｜來源：集保結算所 Open Data</span>
        </div>
        ${tdcc ? `
          <div class="kpi-row">
            <div class="kpi-box">
              <div class="kpi-label">總受益人（股東）人數</div>
              <div class="kpi-val">${fmtInt(tdcc.totalHolders)} 人</div>
            </div>
            <div class="kpi-box">
              <div class="kpi-label">千張以上大戶人數</div>
              <div class="kpi-val" style="color:#7dd3fc;">${fmtInt(tdcc.big1000Holders)} 人</div>
              <div class="kpi-sub">持有比率：<strong>${fmtNum(tdcc.big1000Pct, 2)}%</strong></div>
            </div>
          </div>
          <div style="font-size:12.5px;color:#cbd5e1;margin-top:8px;">
            <div>• <strong>千張大戶（1,000 張以上）持股占比：</strong>${fmtNum(tdcc.big1000Pct, 2)}%</div>
            <div>• <strong>中實戶（100～1,000 張）持股占比：</strong>${fmtNum(tdcc.mid100To1000Pct, 2)}%</div>
            <div>• <strong>小額散戶（10 張以下）人數與占比：</strong>${fmtInt(tdcc.retailUnder10Holders)} 人（占 ${fmtNum(tdcc.retailUnder10Pct, 2)}%）</div>
          </div>
        ` : `<div style="color:#94a3b8;">集保結算所尚無此標的之股權分散資料（無資料）</div>`}
      </div>
    </div>

    <!-- Dividend History & Fill-Dividend Days -->
    <div class="card" style="margin-top:14px;">
      <div class="card-header">
        <h3 class="card-title">歷次配息與填息紀錄（整年配息殖利率：${fmtNum(e.dividendYield, 2)}%）</h3>
        <span class="card-sub">填息定義：除息交易日起（第 1 天）盤中最高價／收盤價回到除息前一日收盤價所需交易日數</span>
      </div>
      ${e.dividendHistory?.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>除息日</th><th class="num-col">每單位配息(元)</th><th>發放日</th><th class="num-col">除息前一日收盤</th><th>填息狀態／天數</th><th>資料來源</th></tr></thead>
            <tbody>
              ${e.dividendHistory.slice(0, 20).map(d => `
                <tr>
                  <td><strong>${esc(d.exDate)}</strong></td>
                  <td class="num-col" style="color:#fbbf24;font-weight:700;">${fmtNum(d.amount, 3)}</td>
                  <td>${esc(d.payDate || '—')}</td>
                  <td class="num-col">${d.preExClose != null ? fmtNum(d.preExClose, 2) : '—'}</td>
                  <td>
                    ${d.recoveryDays != null && d.recoveryDays > 0
                      ? `<span class="badge" style="background:rgba(16,185,129,0.18);color:#6ee7b7;">✓ ${fmtInt(d.recoveryDays)} 天填息</span>`
                      : (d.isFilled === false ? `<span class="badge" style="background:rgba(245,158,11,0.18);color:#fde68a;">未填息</span>` : '—')}
                  </td>
                  <td style="font-size:12px;color:#94a3b8;">${esc(d.source || '公開配息紀錄')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div style="color:#94a3b8;">此 ETF 為不配息型或成立以來尚無配息紀錄。</div>`}
    </div>
  `;

  document.getElementById('etf-detail-back-btn')?.addEventListener('click', () => {
    if (prev && prev.view === 'etf-category' && prev.tags?.length) {
      navigateFn('etf-category', { tags: prev.tags });
    } else {
      navigateFn('etf-home');
    }
  });

  document.getElementById('etf-detail-watch-btn')?.addEventListener('click', (ev) => {
    const nowIn = toggleWatchlist(e.code);
    ev.currentTarget.textContent = nowIn ? '★ 已在自選股' : '☆ 加入自選股';
  });

  document.getElementById('etf-detail-cmp-btn')?.addEventListener('click', () => {
    addToCompareList(e.code);
    navigateFn('etf-compare');
  });

  document.getElementById('etf-jump-ai-btn')?.addEventListener('click', () => {
    navigateFn('stock', { code: e.code, tab: 'overview' });
  });

  container.querySelectorAll('[data-jump-stock]').forEach(a => {
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      navigateFn('stock', { code: a.getAttribute('data-jump-stock'), tab: 'overview' });
    });
  });
}

/**
 * 4. ETF 比較頁 (v1.1 + v1.4: 2-5 檔並排 + 前十大重疊白話結論 + 共同/獨有持股圖 + 共同基準 100 含息績效走勢圖)
 */
let currentComparePeriod = '5y';

export async function renderEtfCompareView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  await ensureEtfsLoaded();
  if (AppState.compareList.length < 2) {
    setCompareList(['0050', '006208']);
  }

  container.innerHTML = `<div class="card">正在計算 ETF 並排比較、前十大重疊率與含息績效曲線…</div>`;

  let cmp;
  try {
    cmp = await apiPost('/api/etf/compare', {
      codes: AppState.compareList,
      period: currentComparePeriod
    });
  } catch (err) {
    container.innerHTML = `<div class="card up">比較失敗：${esc(err.message)}</div>`;
    return;
  }

  const etfs = cmp.etfs || [];
  const lineConfigs = etfs.map((e, idx) => ({
    key: e.code,
    label: `${e.code} ${e.name} (含息)`,
    color: ['#38bdf8', '#fb7185', '#fbbf24', '#34d399', '#a78bfa'][idx % 5]
  }));

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:19px;">⇄ ETF 多維度並排比較（2–5 檔・含息還原口徑）</h2>
          <div class="card-sub">盤後資料日期：${esc(cmp.dataDate)} ｜ 來源：證交所、櫃買中心與公開基金說明書</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="ghost-btn sm preset-cmp" data-preset="0050,006208">範例：0050 vs 006208</button>
          <button type="button" class="ghost-btn sm preset-cmp" data-preset="0056,00878,00919">範例：0056 vs 00878 vs 00919</button>
          <button type="button" class="ghost-btn sm preset-cmp" data-preset="0050,0056,00679B">範例：市值＋高息＋美債</button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:minmax(0,420px) 1fr;gap:12px;align-items:center;" class="grid-2">
        <div id="etf-compare-add-mount"></div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          ${etfs.map(e => `
            <span class="badge badge-etf" style="padding:5px 10px;font-size:12.5px;display:inline-flex;align-items:center;gap:6px;">
              <strong>${esc(e.code)}</strong> ${esc(e.name)}
              ${etfs.length > 2 ? `<button type="button" data-rm-cmp="${esc(e.code)}" style="background:none;border:none;color:#fda4af;cursor:pointer;font-weight:900;">✕</button>` : ''}
            </span>
          `).join('')}
        </div>
      </div>

      <!-- v1.4 Plain-Language Overlap Conclusion -->
      <div class="info-banner" style="margin-top:12px;margin-bottom:0;">
        <strong>💡 前十大持股重疊白話結論：</strong>${esc(cmp.plainConclusion)}
        <div style="font-size:11.5px;color:#94a3b8;margin-top:3px;">（註：僅依各 ETF 公開之前十大持股計算，非全持股重疊，亦非買賣建議）</div>
      </div>
    </div>

    <!-- Total-Return Normalized Performance Chart (Common Base = 100) -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">含息績效走勢圖（共同基準 = 100・配息再投入＋分割還原）</h3>
          <div class="card-sub">${esc(cmp.chart?.shortenedNote || '')}</div>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          ${[['3m','3個月'],['6m','6個月'],['1y','1年'],['3y','3年'],['5y','5年']].map(([k, lbl]) => `
            <button type="button" class="ghost-btn sm cmp-period-btn ${currentComparePeriod === k ? 'active' : ''}" data-p="${k}">${lbl}</button>
          `).join('')}
        </div>
      </div>
      <div class="chart-box">
        ${renderMultiLineSvg(cmp.chart?.series || [], lineConfigs, { baseline: 100, yFormat: v => v.toFixed(1) })}
      </div>
    </div>

    <!-- Side-by-Side Full Comparison Table -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">核心規格、費用、配息與含息報酬並排總表</h3>
        <span class="card-sub">所有報酬率與最大回撤皆為含息還原口徑（資料不足時誠實標示）</span>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>比較項目</th>
              ${etfs.map(e => `<th><a href="#" data-open-etf="${esc(e.code)}">${esc(e.code)} ${esc(e.name)}</a></th>`).join('')}
            </tr>
          </thead>
          <tbody>
            <tr><th>市場與類型</th>${etfs.map(e => `<td>${esc(e.market)}｜${esc((e.tags || []).slice(1, 3).join('・'))}</td>`).join('')}</tr>
            <tr><th>追蹤指數</th>${etfs.map(e => `<td style="white-space:normal;min-width:160px;">${esc(e.benchmark)}</td>`).join('')}</tr>
            <tr><th>發行公司</th>${etfs.map(e => `<td>${esc(e.issuerShort)}</td>`).join('')}</tr>
            <tr><th>收盤市價 / 淨值</th>${etfs.map(e => `<td><strong>${fmtNum(e.close, 2)}</strong> ／ ${fmtNum(e.nav, 2)}</td>`).join('')}</tr>
            <tr><th>折溢價率</th>${etfs.map(e => `<td class="${colorCls(e.premiumDiscountPct)}">${fmtPct(e.premiumDiscountPct)}</td>`).join('')}</tr>
            <tr><th>基金規模</th>${etfs.map(e => `<td>${e.aumBillion != null ? fmtNum(e.aumBillion, 2) + ' 億元' : '無資料'}</td>`).join('')}</tr>
            <tr><th>投信公會年度總費用率</th>${etfs.map(e => `<td>${e.sitcaTotalExpenseRatio != null ? fmtNum(e.sitcaTotalExpenseRatio, 2) + '%' : '<span style="color:#fbbf24;">無資料</span>'}</td>`).join('')}</tr>
            <tr><th>經理費（管理費，另列）</th>${etfs.map(e => `<td><strong>${esc(e.managementFee)}</strong></td>`).join('')}</tr>
            <tr><th>保管費（另列）</th>${etfs.map(e => `<td style="white-space:normal;max-width:210px;font-size:11.5px;">${esc((e.custodianFee || '').slice(0, 42))}${(e.custodianFee || '').length > 42 ? '…' : ''}</td>`).join('')}</tr>
            <tr><th>配息頻率</th>${etfs.map(e => `<td>${esc(e.divFreqLabel)}</td>`).join('')}</tr>
            <tr><th>近 12 月配息 / 殖利率</th>${etfs.map(e => `<td>${fmtNum(e.last12MDividend, 3)} 元（<strong style="color:#fbbf24;">${fmtNum(e.dividendYield, 2)}%</strong>）</td>`).join('')}</tr>
            <tr><th>近 3 月含息報酬</th>${etfs.map(e => `<td class="${colorCls(e.returns?.m3)}">${fmtPct(e.returns?.m3, 2, '資料不足')}</td>`).join('')}</tr>
            <tr><th>近 1 年含息報酬</th>${etfs.map(e => `<td class="${colorCls(e.returns?.y1)}"><strong>${fmtPct(e.returns?.y1, 2, '成立未滿1年')}</strong></td>`).join('')}</tr>
            <tr><th>近 3 年含息報酬</th>${etfs.map(e => `<td class="${colorCls(e.returns?.y3)}">${fmtPct(e.returns?.y3, 2, '成立未滿3年')}</td>`).join('')}</tr>
            <tr><th>近 5 年含息報酬</th>${etfs.map(e => `<td class="${colorCls(e.returns?.y5)}"><strong>${fmtPct(e.returns?.y5, 2, '成立未滿5年')}</strong></td>`).join('')}</tr>
            <tr><th>年化波動度 (1Y)</th>${etfs.map(e => `<td>${fmtPct(e.volatility1Y)}</td>`).join('')}</tr>
            <tr><th>最大回撤 (含息 3Y/1Y)</th>${etfs.map(e => `<td class="down">${fmtPct(e.maxDrawdown3Y ?? e.maxDrawdown1Y)}</td>`).join('')}</tr>
            <tr><th>20 日均量 / 今日成交</th>${etfs.map(e => `<td>${fmtInt(e.avgVol20dLots)} 張 ／ ${fmtInt(e.volumeLots)} 張</td>`).join('')}</tr>
            <tr><th>台積電 (2330) 占比</th>${etfs.map(e => `<td><strong>${fmtNum(e.tsmcWeight, 2)}%</strong></td>`).join('')}</tr>
            <tr><th>前十大集中度</th>${etfs.map(e => `<td>${fmtNum(e.top10Concentration, 2)}%</td>`).join('')}</tr>
            <tr>
              <th>前五大成分股</th>
              ${etfs.map(e => `<td style="white-space:normal;font-size:12px;">${(e.top10Holdings || []).slice(0, 5).map(h => `${esc(h.name)}(${h.weight}%)`).join('、') || '無揭露'}</td>`).join('')}
            </tr>
            <tr>
              <th>主要產業分布</th>
              ${etfs.map(e => `<td style="white-space:normal;font-size:12px;">${(e.industryWeights || []).slice(0, 3).map(w => `${esc(w.name)} ${w.weight}%`).join('、') || '依資產類別'}</td>`).join('')}
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Top 10 Overlap Matrix + v1.4 Common vs Unique Holdings Visual Chart -->
    <div class="grid-2" style="margin-top:14px;">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">前十大持股重疊矩陣（非全持股重疊）</h3>
        </div>
        <div style="font-size:12px;color:#94a3b8;margin-bottom:8px;">${esc(cmp.overlapFormulaNote)}</div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr><th>ETF</th>${etfs.map(e => `<th>${esc(e.code)}</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${etfs.map((eRow, rIdx) => `
                <tr>
                  <th>${esc(eRow.code)} ${esc(eRow.name)}</th>
                  ${cmp.overlapMatrix[rIdx].map((cell, cIdx) => `
                    <td style="background:${rIdx === cIdx ? 'rgba(255,255,255,0.03)' : `rgba(56,189,248,${Math.min(0.35, cell.overlapPct / 220)})`};">
                      <strong>${cell.overlapPct}%</strong>
                      <div style="font-size:10.5px;color:#94a3b8;">共同 ${cell.commonCount} 檔</div>
                    </td>
                  `).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">共同持股 vs 各自獨有持股結構圖（僅前十大）</h3>
        </div>
        <div style="display:flex;gap:12px;font-size:11.5px;margin-bottom:10px;flex-wrap:wrap;">
          <span><span style="display:inline-block;width:10px;height:10px;background:#fb7185;border-radius:2px;"></span> 共同前十大持股</span>
          <span><span style="display:inline-block;width:10px;height:10px;background:#38bdf8;border-radius:2px;"></span> 各自獨有前十大持股</span>
          <span><span style="display:inline-block;width:10px;height:10px;background:#334155;border-radius:2px;"></span> 前十大以外／其他持股</span>
        </div>
        ${(cmp.commonVsUniqueBars || []).map(b => `
          <div style="margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:4px;">
              <strong>${esc(b.code)} ${esc(b.name)}</strong>
              <span style="color:#94a3b8;">共同 ${b.commonWeightPct}% ｜ 獨有前十 ${b.uniqueTop10WeightPct}% ｜ 其他 ${b.otherUnrevealedPct}%</span>
            </div>
            <div style="display:flex;height:18px;border-radius:6px;overflow:hidden;background:#1e293b;">
              <div style="width:${b.commonWeightPct}%;background:#fb7185;" title="共同前十大 ${b.commonWeightPct}%"></div>
              <div style="width:${b.uniqueTop10WeightPct}%;background:#38bdf8;" title="獨有前十大 ${b.uniqueTop10WeightPct}%"></div>
              <div style="width:${b.otherUnrevealedPct}%;background:#334155;" title="其他/未揭露 ${b.otherUnrevealedPct}%"></div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- Common Holdings Detail Table -->
    <div class="card" style="margin-top:14px;">
      <div class="card-header">
        <h3 class="card-title">共同前十大持股明細清單（共 ${cmp.commonHoldings?.length || 0} 檔）</h3>
      </div>
      ${cmp.commonHoldings?.length ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr><th>成分股代號</th><th>成分股名稱</th><th>行業類別</th>${etfs.map(e => `<th class="num-col">${esc(e.code)} 權重</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${cmp.commonHoldings.map(ch => `
                <tr>
                  <td style="font-family:Consolas,monospace;color:#7dd3fc;">${esc(ch.code)}</td>
                  <td><strong>${esc(ch.name)}</strong></td>
                  <td>${esc(ch.industry)}</td>
                  ${etfs.map(e => `<td class="num-col">${ch.weights[e.code] != null ? fmtNum(ch.weights[e.code], 2) + '%' : '—'}</td>`).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div style="color:#94a3b8;">所選 ETF 之前十大持股無共同重疊標的。</div>`}
    </div>
  `;

  mountAutocomplete(document.getElementById('etf-compare-add-mount'), {
    placeholder: '輸入 ETF 代號或名稱加入並排比較（最多 5 檔）',
    buttonText: '＋加入比較',
    filterFn: (s) => s.isEtf,
    clearOnSelect: true,
    onSelect: (sec) => {
      if (addToCompareList(sec.code)) renderEtfCompareView(container, navigateFn);
    }
  });

  container.querySelectorAll('[data-rm-cmp]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rm = btn.getAttribute('data-rm-cmp');
      const next = AppState.compareList.filter(c => c !== rm);
      if (next.length >= 2) {
        setCompareList(next);
        renderEtfCompareView(container, navigateFn);
      }
    });
  });

  container.querySelectorAll('.preset-cmp').forEach(btn => {
    btn.addEventListener('click', () => {
      setCompareList(btn.getAttribute('data-preset').split(','));
      renderEtfCompareView(container, navigateFn);
    });
  });

  container.querySelectorAll('.cmp-period-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      currentComparePeriod = btn.getAttribute('data-p');
      renderEtfCompareView(container, navigateFn);
    });
  });

  container.querySelectorAll('[data-open-etf]').forEach(a => {
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      AppState.previousRoute = { view: 'etf-home' };
      navigateFn('etf-detail', { code: a.getAttribute('data-open-etf') });
    });
  });
}

/**
 * 5. 配息行事曆頁 (v1.1: 未來60天已公告除息 + 全部/只看自選 + 未來月份歷史推估 + 填息紀錄查詢 + 月現金流組合試算)
 */
let divCalState = {
  onlyWatchlist: false,
  fillQueryCode: '0056',
  cashflowMode: 'lots', // 'lots' (張數) or 'amount' (金額)
  cashflowItems: [
    { code: '0056', lots: 10, amount: 450000 },
    { code: '00878', lots: 15, amount: 450000 },
    { code: '00919', lots: 15, amount: 450000 }
  ]
};

export async function renderDividendCalendarView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  container.innerHTML = `<div class="card">正在載入證交所 e添富與櫃買中心配息行事曆資料…</div>`;
  const cal = await apiGet('/api/dividend-calendar');
  const etfDivMap = new Map((cal.etfDivSummaries || []).map(e => [e.code, e]));

  const upcomingList = (cal.announcedUpcoming || []).filter(item =>
    !divCalState.onlyWatchlist || isInWatchlist(item.code)
  );
  const projList = (cal.estimatedProjections || []).filter(item =>
    !divCalState.onlyWatchlist || isInWatchlist(item.code)
  ).slice(0, 40);

  const fillTarget = etfDivMap.get(divCalState.fillQueryCode) || etfDivMap.get('0056') || cal.etfDivSummaries?.[0];
  const fillRecords = fillTarget?.dividendHistory || [];
  const filledOnes = fillRecords.filter(d => d.recoveryDays != null && d.recoveryDays > 0);
  const avgFillDays = filledOnes.length > 0
    ? (filledOnes.reduce((s, d) => s + d.recoveryDays, 0) / filledOnes.length).toFixed(1)
    : '—';

  // Calculate Monthly Cashflow Builder (1..12 months based on trailing 12M actual dividend ex-dates)
  const oneYrCutoff = new Date(new Date((cal.dataDate || '2026-12-18') + 'T00:00:00Z').getTime() - 370 * 86400000).toISOString().slice(0, 10);
  const monthlyTotals = new Array(12).fill(0);
  let totalPortfolioCost = 0;
  const itemRows = divCalState.cashflowItems.map((it, idx) => {
    const info = etfDivMap.get(it.code);
    if (!info) return null;
    const price = info.close || 20;
    const shares = divCalState.cashflowMode === 'lots' ? (Number(it.lots) || 0) * 1000 : ((Number(it.amount) || 0) / price);
    const mv = shares * price;
    totalPortfolioCost += mv;
    const divs12m = (info.dividendHistory || []).filter(d => d.exDate >= oneYrCutoff && d.amount > 0);
    const monthsPaid = [];
    let itemAnnualDiv = 0;
    for (const d of divs12m) {
      const mIdx = Number(d.exDate.slice(5, 7)) - 1;
      const payout = shares * d.amount;
      if (mIdx >= 0 && mIdx < 12) {
        monthlyTotals[mIdx] += payout;
        monthsPaid.push(`${mIdx + 1}月`);
        itemAnnualDiv += payout;
      }
    }
    return {
      idx,
      code: info.code,
      name: info.name,
      price,
      freq: info.divFreqLabel,
      lots: it.lots,
      amount: it.amount,
      mv: Math.round(mv),
      monthsPaid: [...new Set(monthsPaid)].sort((a, b) => parseInt(a) - parseInt(b)).join('、') || '無近12月配息',
      annualDiv: Math.round(itemAnnualDiv)
    };
  }).filter(Boolean);

  const totalAnnualDiv = Math.round(monthlyTotals.reduce((a, b) => a + b, 0));
  const monthlyChartData = monthlyTotals.map((amt, i) => ({ month: `${i + 1}月`, amount: Math.round(amt) }));

  container.innerHTML = `
    <!-- Section 1: Upcoming 60-day Officially Announced Ex-Dividends -->
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:19px;">📅 ETF 配息行事曆（未來約 60 天已公告除息清單）</h2>
          <div class="card-sub">資料日期：${esc(cal.dataDate)} ｜ 上市來源：證交所 e添富收益分配公告與 TWT48U；上櫃來源：櫃買中心除權息預告表</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" id="cal-all-btn" class="ghost-btn sm ${!divCalState.onlyWatchlist ? 'active' : ''}">全部 ETF (${cal.announcedUpcoming?.length || 0})</button>
          <button type="button" id="cal-wl-btn" class="ghost-btn sm ${divCalState.onlyWatchlist ? 'active' : ''}">★ 只看自選股</button>
        </div>
      </div>

      ${upcomingList.length > 0 ? `
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>除息日</th>
                <th>代號 / 名稱</th>
                <th>市場 / 頻率</th>
                <th class="num-col">每單位配息金額</th>
                <th class="num-col">最新市價</th>
                <th class="num-col">單次配息占股價比</th>
                <th>收益發放日</th>
                <th>公告來源</th>
              </tr>
            </thead>
            <tbody>
              ${upcomingList.map(u => `
                <tr>
                  <td><strong style="color:#7dd3fc;">${esc(u.exDate)}</strong></td>
                  <td><a href="#" data-open-etf="${esc(u.code)}"><strong>${esc(u.code)}</strong> ${esc(u.name)}</a></td>
                  <td><span class="badge ${u.market === '上市' ? 'badge-listed' : 'badge-otc'}">${esc(u.market)}</span> <span style="font-size:12px;color:#cbd5e1;">${esc(u.frequency)}</span></td>
                  <td class="num-col">
                    ${u.amount != null
                      ? `<strong style="color:#fbbf24;">${fmtNum(u.amount, 3)} 元</strong>`
                      : `<span class="badge" style="background:rgba(245,158,11,0.18);color:#fde68a;">待公告</span>`}
                  </td>
                  <td class="num-col">${fmtNum(u.price, 2, '—')}</td>
                  <td class="num-col">${u.periodYieldPct != null ? fmtNum(u.periodYieldPct, 2) + '%' : '待公告'}</td>
                  <td>${esc(u.payDate || '待公告')}</td>
                  <td style="font-size:11.5px;color:#94a3b8;">${esc(u.source)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div style="padding:18px;text-align:center;color:#94a3b8;">${divCalState.onlyWatchlist ? '您的自選股中目前無未來 60 天已正式公告之除息項目。' : '目前無未來已公告除息紀錄。'}</div>`}
    </div>

    <!-- Section 2: Monthly Cashflow Portfolio Simulator (0056 / 00878 / 00919 staggered demo!) -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">💰 月現金流組合試算（季配錯開／自訂配息組合）</h3>
          <div class="card-sub">依各 ETF 近 12 個月實際歷史除息月份與每單位金額估算 1～12 月現金流分布</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" id="cf-preset-stagger" class="ghost-btn sm">範例：0056＋00878＋00919 錯開月月領</button>
          <button type="button" id="cf-mode-lots" class="ghost-btn sm ${divCalState.cashflowMode === 'lots' ? 'active' : ''}">依張數輸入</button>
          <button type="button" id="cf-mode-amt" class="ghost-btn sm ${divCalState.cashflowMode === 'amount' ? 'active' : ''}">依金額輸入</button>
        </div>
      </div>

      <div class="honest-banner">
        <strong>誠實標明：</strong>本試算完全依據過去 12 個月實際已發生之配息月份與金額進行<strong>歷史估算，並非未來配息保證</strong>；ETF 未來配息率可能隨成分股股利與平準金政策變動，且領息不等於含息總報酬。
      </div>

      <div style="max-width:440px;margin-bottom:12px;" id="cf-add-etf-mount"></div>

      <div class="table-scroll" style="margin-bottom:12px;">
        <table class="data-table">
          <thead>
            <tr>
              <th>ETF</th>
              <th>配息頻率</th>
              <th>近12月實際除息月份</th>
              <th>${divCalState.cashflowMode === 'lots' ? '持有張數 (張)' : '投入金額 (元)'}</th>
              <th class="num-col">約當市值</th>
              <th class="num-col">近12月估算年領息</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${itemRows.map(r => `
              <tr>
                <td><strong>${esc(r.code)}</strong> ${esc(r.name)}</td>
                <td>${esc(r.freq)}</td>
                <td style="color:#7dd3fc;font-weight:600;">${esc(r.monthsPaid)}</td>
                <td>
                  <input type="number" min="0" step="${divCalState.cashflowMode === 'lots' ? '1' : '10000'}" class="input-ctrl cf-val-input" data-idx="${r.idx}" style="width:120px;" value="${divCalState.cashflowMode === 'lots' ? r.lots : r.amount}" />
                </td>
                <td class="num-col">${fmtInt(r.mv)} 元</td>
                <td class="num-col" style="color:#fbbf24;font-weight:700;">${fmtInt(r.annualDiv)} 元</td>
                <td><button type="button" class="ghost-btn sm cf-rm-btn" data-idx="${r.idx}">移除</button></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="kpi-row">
        <div class="kpi-box"><div class="kpi-label">組合總市值</div><div class="kpi-val">${fmtInt(totalPortfolioCost)} 元</div></div>
        <div class="kpi-box"><div class="kpi-label">全年歷史估算總配息</div><div class="kpi-val" style="color:#fbbf24;">${fmtInt(totalAnnualDiv)} 元</div></div>
        <div class="kpi-box"><div class="kpi-label">平均每月現金流</div><div class="kpi-val" style="color:#38bdf8;">${fmtInt(totalAnnualDiv / 12)} 元/月</div></div>
        <div class="kpi-box"><div class="kpi-label">組合加權歷史殖利率</div><div class="kpi-val">${totalPortfolioCost > 0 ? fmtNum((totalAnnualDiv / totalPortfolioCost) * 100, 2) + '%' : '0%'}</div></div>
      </div>

      <div class="chart-box">${renderMonthlyBarSvg(monthlyChartData)}</div>
    </div>

    <!-- Section 3: Fill-Dividend (填息紀錄) Lookup -->
    <div class="grid-2" style="margin-top:14px;">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🎯 歷史填息紀錄查詢：${esc(fillTarget?.code || '')} ${esc(fillTarget?.name || '')}</h3>
            <div class="card-sub">填息算法：除息日起第 N 個交易日盤中最高價／收盤價 ≥ 除息前一日收盤參考價即為填息；尚未達標則標「未填息」</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <div style="flex:1;min-width:220px;" id="fill-query-mount"></div>
          <button type="button" class="ghost-btn sm fill-preset" data-code="0056">0056</button>
          <button type="button" class="ghost-btn sm fill-preset" data-code="00878">00878</button>
          <button type="button" class="ghost-btn sm fill-preset" data-code="00919">00919</button>
          <button type="button" class="ghost-btn sm fill-preset" data-code="0050">0050</button>
        </div>
        <div style="font-size:12.5px;color:#cbd5e1;margin-bottom:8px;">
          近 ${fillRecords.length} 次除息中，已完成填息 <strong>${filledOnes.length}</strong> 次，平均填息天數約 <strong>${avgFillDays}</strong> 個交易日。
        </div>
        <div class="table-scroll" style="max-height:290px;overflow-y:auto;">
          <table class="data-table">
            <thead><tr><th>除息日</th><th class="num-col">配息(元)</th><th class="num-col">除息前收盤</th><th>填息結果與天數</th></tr></thead>
            <tbody>
              ${fillRecords.map(d => `
                <tr>
                  <td>${esc(d.exDate)}</td>
                  <td class="num-col" style="color:#fbbf24;">${fmtNum(d.amount, 3)}</td>
                  <td class="num-col">${d.preExClose != null ? fmtNum(d.preExClose, 2) : '—'}</td>
                  <td>
                    ${d.recoveryDays != null && d.recoveryDays > 0
                      ? `<span style="color:#34d399;font-weight:700;">✓ ${d.recoveryDays} 天完成填息</span>`
                      : `<span style="color:#fbbf24;font-weight:700;">未填息（尚未回到 ${fmtNum(d.preExClose, 2)}）</span>`}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Section 4: Future Months Historical Projection (Explicitly marked NOT officially announced!) -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🔮 未來 3 個月除息月份推估（非已公告）</h3>
            <div class="card-sub">僅供行事曆預留資金參考，實際除息日與金額以投信正式公告為準</div>
          </div>
        </div>
        <div class="honest-banner">
          <strong>重要區隔標明：</strong>以下清單係<strong>依過去 12 個月歷史實際除息月份推估，並非投信已正式公告之除息資訊</strong>！已正式公告者請見本頁最上方表格。
        </div>
        <div class="table-scroll" style="max-height:285px;overflow-y:auto;">
          <table class="data-table">
            <thead><tr><th>推估月份</th><th>ETF</th><th>頻率</th><th class="num-col">去年同月配息</th><th>狀態標示</th></tr></thead>
            <tbody>
              ${projList.map(p => `
                <tr>
                  <td><strong>${esc(p.estimatedMonth)}</strong></td>
                  <td><a href="#" data-open-etf="${esc(p.code)}">${esc(p.code)} ${esc(p.name)}</a></td>
                  <td>${esc(p.frequency)}</td>
                  <td class="num-col">${fmtNum(p.lastSameMonthAmount, 3)} 元</td>
                  <td><span class="badge" style="background:rgba(148,163,184,0.16);color:#cbd5e1;">歷史月份推估（非公告）</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  document.getElementById('cal-all-btn')?.addEventListener('click', () => {
    divCalState.onlyWatchlist = false;
    renderDividendCalendarView(container, navigateFn);
  });
  document.getElementById('cal-wl-btn')?.addEventListener('click', () => {
    divCalState.onlyWatchlist = true;
    renderDividendCalendarView(container, navigateFn);
  });

  document.getElementById('cf-preset-stagger')?.addEventListener('click', () => {
    divCalState.cashflowMode = 'lots';
    divCalState.cashflowItems = [
      { code: '0056', lots: 10, amount: 450000 },
      { code: '00878', lots: 15, amount: 450000 },
      { code: '00919', lots: 15, amount: 450000 }
    ];
    renderDividendCalendarView(container, navigateFn);
  });
  document.getElementById('cf-mode-lots')?.addEventListener('click', () => {
    divCalState.cashflowMode = 'lots';
    renderDividendCalendarView(container, navigateFn);
  });
  document.getElementById('cf-mode-amt')?.addEventListener('click', () => {
    divCalState.cashflowMode = 'amount';
    renderDividendCalendarView(container, navigateFn);
  });

  mountAutocomplete(document.getElementById('cf-add-etf-mount'), {
    placeholder: '輸入 ETF 代號或名稱加入月現金流組合試算…',
    buttonText: '＋加入組合',
    filterFn: (s) => s.isEtf,
    clearOnSelect: true,
    onSelect: (sec) => {
      divCalState.cashflowItems.push({ code: sec.code, lots: 10, amount: 300000 });
      renderDividendCalendarView(container, navigateFn);
    }
  });

  container.querySelectorAll('.cf-val-input').forEach(inp => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.getAttribute('data-idx'));
      const val = Math.max(0, Number(inp.value) || 0);
      if (divCalState.cashflowItems[idx]) {
        if (divCalState.cashflowMode === 'lots') divCalState.cashflowItems[idx].lots = val;
        else divCalState.cashflowItems[idx].amount = val;
        renderDividendCalendarView(container, navigateFn);
      }
    });
  });

  container.querySelectorAll('.cf-rm-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-idx'));
      divCalState.cashflowItems.splice(idx, 1);
      renderDividendCalendarView(container, navigateFn);
    });
  });

  mountAutocomplete(document.getElementById('fill-query-mount'), {
    placeholder: '輸入 ETF 代號或名稱查詢歷次填息天數…',
    buttonText: '查填息',
    filterFn: (s) => s.isEtf,
    clearOnSelect: true,
    onSelect: (sec) => {
      divCalState.fillQueryCode = sec.code;
      renderDividendCalendarView(container, navigateFn);
    }
  });

  container.querySelectorAll('.fill-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      divCalState.fillQueryCode = btn.getAttribute('data-code');
      renderDividendCalendarView(container, navigateFn);
    });
  });

  container.querySelectorAll('[data-open-etf]').forEach(a => {
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      AppState.previousRoute = { view: 'dividend-calendar' };
      navigateFn('etf-detail', { code: a.getAttribute('data-open-etf') });
    });
  });
}
