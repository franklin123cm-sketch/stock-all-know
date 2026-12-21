import {
  AppState,
  initLocalStorageState,
  updateGlobalBadges,
  apiGet,
  esc
} from './state.js';
import { mountAutocomplete } from './autocomplete.js';
import {
  renderEtfHomeView,
  renderEtfCategoryPageView,
  renderEtfDetailView,
  renderEtfCompareView,
  renderDividendCalendarView
} from './views_etf.js';
import {
  renderMarketThermometerView,
  renderPortfolioXrayView,
  renderDcaSimulatorView,
  renderAiAdvisorView
} from './views_tools.js';
import {
  renderMaScreenerView,
  renderInstRankingView
} from './views_screener.js';
import { renderStockAnalysisView } from './views_stock.js';
import { renderManualView } from './views_manual.js';

let globalSearchCtrl = null;

function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.add('hidden');
}

function openMobileSidebar() {
  document.getElementById('sidebar')?.classList.add('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('hidden');
}

function syncNavHighlight() {
  const view = AppState.currentView;
  const tab = AppState.currentStockTab;

  // Map sub-views (etf-category, etf-detail) to etf-home highlight in sidebar & mobile nav
  const navKey = (view === 'etf-category' || view === 'etf-detail') ? 'etf-home' : view;

  document.querySelectorAll('.sidebar .nav-item').forEach(btn => {
    const bNav = btn.getAttribute('data-nav');
    const bTab = btn.getAttribute('data-tab');
    const active = (bNav === navKey) && (navKey !== 'stock' || bTab === tab);
    btn.classList.toggle('active', active);
  });

  document.querySelectorAll('#mobile-quick-nav .m-nav-pill').forEach(btn => {
    const bNav = btn.getAttribute('data-nav');
    const active = bNav === navKey;
    btn.classList.toggle('active', active);
  });
}

export async function navigate(view, params = {}) {
  closeMobileSidebar();
  AppState.currentView = view;

  if (view === 'stock') {
    if (params.code) AppState.currentStockCode = String(params.code).toUpperCase();
    if (params.tab) AppState.currentStockTab = params.tab;
    const sec = AppState.secMap.get(AppState.currentStockCode);
    if (sec && globalSearchCtrl) globalSearchCtrl.setValue(`${sec.code} ${sec.name}`);
  } else if (view === 'etf-category') {
    if (params.tags) AppState.currentCategoryTags = params.tags;
  } else if (view === 'etf-detail') {
    if (params.code) AppState.currentEtfCode = String(params.code).toUpperCase();
  }

  syncNavHighlight();
  window.scrollTo({ top: 0, behavior: 'instant' });

  const main = document.getElementById('main-content');
  if (!main) return;

  if (view === 'etf-home') await renderEtfHomeView(main, navigate);
  else if (view === 'etf-category') await renderEtfCategoryPageView(main, navigate);
  else if (view === 'etf-detail') await renderEtfDetailView(main, navigate);
  else if (view === 'etf-compare') await renderEtfCompareView(main, navigate);
  else if (view === 'dividend-calendar') await renderDividendCalendarView(main, navigate);
  else if (view === 'market-thermometer') await renderMarketThermometerView(main, navigate);
  else if (view === 'portfolio-xray') await renderPortfolioXrayView(main, navigate);
  else if (view === 'dca-sim') await renderDcaSimulatorView(main, navigate);
  else if (view === 'ai-advisor') await renderAiAdvisorView(main, navigate);
  else if (view === 'ma-screener') await renderMaScreenerView(main, navigate);
  else if (view === 'inst-ranking') await renderInstRankingView(main, navigate);
  else if (view === 'manual') renderManualView(main, navigate);
  else await renderStockAnalysisView(main, navigate);
}

async function bootstrapApp() {
  const hadSavedWl = Boolean(localStorage.getItem('sak_watchlist_v152'));
  initLocalStorageState();

  const main = document.getElementById('main-content');
  try {
    const boot = await apiGet('/api/bootstrap');
    AppState.meta = boot.meta || {};
    AppState.thermometerSummary = boot.thermometerSummary || null;
    AppState.securities = boot.securities || [];
    AppState.secMap = new Map(AppState.securities.map(s => [s.code, s]));

    // Ensure starter watchlist (only on first run) includes both an above-60MA stock AND a below-60MA stock + ETFs!
    if (!hadSavedWl && AppState.securities.length > 0) {
      const aboveStock = AppState.securities.find(s => !s.isEtf && s.has60d && !s.belowMa60 && (s.volumeLots || 0) > 5000);
      const belowStock = AppState.securities.find(s => !s.isEtf && s.has60d && s.belowMa60 && (s.volumeLots || 0) > 5000 && s.code !== '2330');
      const starter = ['2330'];
      if (aboveStock && !starter.includes(aboveStock.code)) starter.push(aboveStock.code);
      if (belowStock && !starter.includes(belowStock.code)) starter.push(belowStock.code);
      for (const c of ['2317', '0050', '0056']) {
        if (!starter.includes(c) && AppState.secMap.has(c)) starter.push(c);
      }
      AppState.watchlist = starter;
      localStorage.setItem('sak_watchlist_v152', JSON.stringify(starter));
    }

    // Populate metadata badges in sidebar & topbar
    const etfCount = AppState.meta.totalEtfs || 378;
    const dDate = AppState.meta.dataDate || '--';
    document.getElementById('nav-etf-count').textContent = String(etfCount);
    document.getElementById('m-etf-count').textContent = String(etfCount);
    document.getElementById('sidebar-data-date').textContent = `盤後資料日：${dDate}`;
    document.getElementById('topbar-date-pill').textContent = `盤後資料日：${dDate}`;
    if (AppState.thermometerSummary?.score != null) {
      document.getElementById('nav-thermo-badge').textContent = `${AppState.thermometerSummary.score}分`;
    }
    updateGlobalBadges();

    // Mount Global Topbar Stock/ETF Code + Name Autocomplete
    globalSearchCtrl = mountAutocomplete(document.getElementById('global-search-mount'), {
      placeholder: '全站搜尋股票或 ETF 代號／名稱（如：台積、2330、台灣50、0050、0056）',
      buttonText: 'AI分析',
      initialValue: '2330 台積電',
      onSelect: (sec) => {
        // Unified Entry rule: analyzing in Stock AI Analysis shows full technical/overview AND offers 1-click jump back to ETF detail if it's an ETF!
        navigate('stock', { code: sec.code, tab: AppState.currentView === 'stock' ? AppState.currentStockTab : 'overview' });
      }
    });

    // Bind Sidebar & Mobile Navigation clicks
    document.querySelectorAll('[data-nav]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetView = btn.getAttribute('data-nav');
        const targetTab = btn.getAttribute('data-tab');
        navigate(targetView, targetTab ? { tab: targetTab } : {});
      });
    });

    document.getElementById('topbar-watchlist-btn')?.addEventListener('click', () => {
      navigate('stock', { code: AppState.currentStockCode, tab: 'watchlist' });
    });
    document.getElementById('topbar-help-btn')?.addEventListener('click', () => {
      navigate('manual');
    });
    document.getElementById('mobile-help-btn')?.addEventListener('click', () => {
      navigate('manual');
    });

    // Mobile drawer events
    document.getElementById('mobile-menu-btn')?.addEventListener('click', openMobileSidebar);
    document.getElementById('sidebar-close-btn')?.addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

    // Unified Entry Rule: "開啟 app 直接進個股 AI 分析總覽"
    await navigate('stock', { code: '2330', tab: 'overview' });
  } catch (err) {
    if (main) {
      main.innerHTML = `<div class="card up">系統初始化失敗：${esc(err.message)}</div>`;
    }
  }
}

bootstrapApp();
