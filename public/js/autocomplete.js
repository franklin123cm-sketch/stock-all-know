import { AppState, marketBadgeHtml, fmtNum, esc, showToast } from './state.js';

/**
 * Search securities master list (Stocks + all ETFs) with relevance ranking.
 * Optional filterFn allows restricting to ETFs only (e.g. on ETF Compare page).
 */
export function searchSecurities(query, filterFn = null, limit = 30) {
  const qRaw = String(query || '').trim();
  if (!qRaw) return [];
  const q = qRaw.toLowerCase();
  const qNorm = q.replace(/臺/g, '台');

  const scored = [];
  for (const s of AppState.securities) {
    if (filterFn && !filterFn(s)) continue;
    const codeLow = s.code.toLowerCase();
    const nameLow = (s.name || '').toLowerCase();
    const nameNorm = nameLow.replace(/臺/g, '台');

    let score = -1;
    if (codeLow === q || nameLow === q || nameNorm === qNorm) {
      score = 1000;
    } else if (codeLow.startsWith(q)) {
      score = 800 - codeLow.length;
    } else if (nameLow.startsWith(q) || nameNorm.startsWith(qNorm)) {
      score = 750 - nameLow.length;
    } else if (nameLow.includes(q) || nameNorm.includes(qNorm)) {
      score = 600 - nameLow.indexOf(qNorm >= 0 ? qNorm : q) * 5 - nameLow.length;
      // Prioritize primary non-leveraged flagship (e.g. 0050 元大台灣50 above 正2/反1)
      if (!/[LR]$/.test(s.code) && !/(正2|反1)/.test(s.name)) score += 35;
    } else if (codeLow.includes(q)) {
      score = 450;
    }

    if (score >= 0) {
      scored.push({ sec: s, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || (b.sec.tradeValue || 0) - (a.sec.tradeValue || 0));
  return scored.slice(0, limit).map(x => x.sec);
}

/**
 * Open Disambiguation Modal ("多個相近結果列出讓使用者選，不猜")
 */
export function openDisambiguationModal(query, matches, onSelect) {
  const modal = document.getElementById('disambig-modal');
  const title = document.getElementById('disambig-title');
  const list = document.getElementById('disambig-list');
  const closeBtn = document.getElementById('disambig-close');
  if (!modal || !list) return;

  title.textContent = `輸入「${query}」找到 ${matches.length} 個相近結果，請選擇：`;
  list.innerHTML = matches.map(s => `
    <button type="button" class="disambig-btn" data-code="${esc(s.code)}">
      <div style="display:flex;align-items:center;gap:8px;min-width:0;">
        <strong style="color:#7dd3fc;font-family:Consolas,monospace;font-size:14px;">${esc(s.code)}</strong>
        <span style="font-weight:600;">${esc(s.name)}</span>
        ${marketBadgeHtml(s)}
      </div>
      <span style="font-family:Consolas,monospace;color:#cbd5e1;font-size:13px;">${s.close != null ? fmtNum(s.close, 2) : '—'}</span>
    </button>
  `).join('');

  const close = () => modal.classList.add('hidden');
  closeBtn.onclick = close;
  modal.onclick = (e) => { if (e.target === modal) close(); };

  list.querySelectorAll('.disambig-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const code = btn.getAttribute('data-code');
      const chosen = AppState.secMap.get(code);
      close();
      if (chosen) onSelect(chosen);
    });
  });

  modal.classList.remove('hidden');
}

/**
 * Mount unified Stock / ETF Code + Name Autocomplete input anywhere in the app!
 * Options:
 *  - placeholder: string
 *  - buttonText: string (e.g. '分析', '加入', '搜尋')
 *  - filterFn: (sec) => boolean (optional, e.g. only ETFs)
 *  - clearOnSelect: boolean
 *  - initialValue: string
 *  - onSelect: (sec) => void
 */
export function mountAutocomplete(container, opts = {}) {
  if (!container) return null;
  const placeholder = opts.placeholder || '輸入股票或 ETF 代號／名稱（如 2330、台積、0050、台灣50）';
  const buttonText = opts.buttonText ?? '查詢';
  const filterFn = opts.filterFn || null;
  const clearOnSelect = opts.clearOnSelect ?? false;
  const onSelect = opts.onSelect || (() => {});

  container.innerHTML = `
    <div class="ac-wrapper">
      <div class="ac-input-group">
        <span class="ac-icon">🔍</span>
        <input type="text" class="ac-input" placeholder="${esc(placeholder)}" value="${esc(opts.initialValue || '')}" autocomplete="off" />
        ${buttonText ? `<button type="button" class="ac-submit-btn">${esc(buttonText)}</button>` : ''}
      </div>
      <div class="ac-dropdown hidden"></div>
    </div>
  `;

  const input = container.querySelector('.ac-input');
  const submitBtn = container.querySelector('.ac-submit-btn');
  const dropdown = container.querySelector('.ac-dropdown');

  let currentMatches = [];
  let highlightIdx = -1;

  function hideDropdown() {
    dropdown.classList.add('hidden');
    highlightIdx = -1;
  }

  function commitSelection(sec) {
    hideDropdown();
    if (clearOnSelect) {
      input.value = '';
    } else {
      input.value = `${sec.code} ${sec.name}`;
    }
    onSelect(sec);
  }

  function renderDropdown(q) {
    const trimmed = q.trim();
    if (!trimmed) {
      hideDropdown();
      return;
    }
    currentMatches = searchSecurities(trimmed, filterFn, 20);
    highlightIdx = -1;

    if (currentMatches.length === 0) {
      dropdown.innerHTML = `<div class="ac-empty-msg">查無符合「${esc(trimmed)}」的${filterFn ? ' ETF ' : '股票或 ETF'}，請確認代號或名稱。</div>`;
      dropdown.classList.remove('hidden');
      return;
    }

    dropdown.innerHTML = currentMatches.map((s, idx) => `
      <div class="ac-option" data-idx="${idx}">
        <div class="ac-opt-left">
          <span class="ac-opt-code">${esc(s.code)}</span>
          <span class="ac-opt-name">${esc(s.name)}</span>
        </div>
        <div class="ac-opt-right">
          ${marketBadgeHtml(s)}
          <span style="font-family:Consolas,monospace;font-size:12px;color:#cbd5e1;">${s.close != null ? fmtNum(s.close, 2) : ''}</span>
        </div>
      </div>
    `).join('');

    dropdown.querySelectorAll('.ac-option').forEach(el => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault(); // prevent blur before click
        const idx = Number(el.getAttribute('data-idx'));
        if (currentMatches[idx]) commitSelection(currentMatches[idx]);
      });
    });

    dropdown.classList.remove('hidden');
  }

  function updateHighlight() {
    const items = dropdown.querySelectorAll('.ac-option');
    items.forEach((el, idx) => {
      if (idx === highlightIdx) {
        el.classList.add('highlighted');
        el.scrollIntoView({ block: 'nearest' });
      } else {
        el.classList.remove('highlighted');
      }
    });
  }

  function handleSubmit() {
    // Allow user who already selected "2330 台積電" to press Enter again cleanly
    const raw = input.value.trim();
    if (!raw) {
      showToast('請輸入股票或 ETF 代號／名稱');
      return;
    }

    // If user navigated with Up/Down arrow keys to highlight an item, select it!
    if (!dropdown.classList.contains('hidden') && highlightIdx >= 0 && currentMatches[highlightIdx]) {
      commitSelection(currentMatches[highlightIdx]);
      return;
    }

    // Check if input starts with "CODE NAME" format from previous selection
    const splitToken = raw.split(/\s+/)[0].toUpperCase();
    if (raw.includes(' ') && AppState.secMap.has(splitToken)) {
      const s0 = AppState.secMap.get(splitToken);
      if (!filterFn || filterFn(s0)) {
        commitSelection(s0);
        return;
      }
    }

    const qLow = raw.toLowerCase();
    const qNorm = qLow.replace(/臺/g, '台');

    // 1. Check exact code or exact full name match ("完整名稱或唯一符合可直接 Enter")
    const exact = AppState.securities.filter(s => {
      if (filterFn && !filterFn(s)) return false;
      const c = s.code.toLowerCase();
      const n = (s.name || '').toLowerCase();
      return c === qLow || n === qLow || n.replace(/臺/g, '台') === qNorm;
    });
    if (exact.length === 1) {
      commitSelection(exact[0]);
      return;
    }

    // 2. Partial matches
    const matches = searchSecurities(raw, filterFn, 25);
    if (matches.length === 0) {
      dropdown.innerHTML = `<div class="ac-empty-msg">查無符合「${esc(raw)}」的${filterFn ? ' ETF ' : '股票或 ETF'}，請確認代號或名稱。</div>`;
      dropdown.classList.remove('hidden');
      showToast(`查無符合「${raw}」的標的`);
      return;
    }

    if (matches.length === 1) {
      // Unique match -> directly enter!
      commitSelection(matches[0]);
      return;
    }

    // Multiple similar results -> NEVER guess, open selection modal!
    hideDropdown();
    openDisambiguationModal(raw, matches, (chosen) => {
      commitSelection(chosen);
    });
  }

  input.addEventListener('input', () => renderDropdown(input.value));
  input.addEventListener('focus', () => {
    if (input.value.trim() && !input.value.includes(' ')) renderDropdown(input.value);
  });
  input.addEventListener('blur', () => {
    setTimeout(hideDropdown, 160);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      if (dropdown.classList.contains('hidden')) renderDropdown(input.value);
      if (currentMatches.length > 0) {
        e.preventDefault();
        highlightIdx = (highlightIdx + 1) % currentMatches.length;
        updateHighlight();
      }
    } else if (e.key === 'ArrowUp') {
      if (!dropdown.classList.contains('hidden') && currentMatches.length > 0) {
        e.preventDefault();
        highlightIdx = (highlightIdx - 1 + currentMatches.length) % currentMatches.length;
        updateHighlight();
      }
    } else if (e.key === 'Escape') {
      hideDropdown();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  });

  if (submitBtn) {
    submitBtn.addEventListener('click', handleSubmit);
  }

  return {
    setValue(text) { input.value = text; },
    getInput() { return input; }
  };
}
