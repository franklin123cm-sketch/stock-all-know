// Universal client-side ▲▼ table sorting helper for stock / ETF lists

function parseSortableValue(rawText) {
  const txt = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!txt || txt === '—' || txt === '-' || txt === '--' || txt === '無資料' || txt === '資料不足' || txt === '待公告') {
    return { type: 'empty', val: null };
  }

  // ISO date e.g. 2026-12-24
  if (/^\d{4}-\d{2}-\d{2}/.test(txt)) {
    return { type: 'str', val: txt.slice(0, 10) };
  }

  // Pure or formatted numeric value (including +, -, %, commas, 億, 張, 元)
  const cleanNum = txt.replace(/,/g, '').replace(/[+%\s億張元倍分年人]/g, '').replace(/^\((.*)\)$/, '$1');
  if (/^-?\d+(\.\d+)?$/.test(cleanNum)) {
    return { type: 'num', val: Number(cleanNum) };
  }

  // Price with parenthetical change e.g. "2125.00 (+1.67%)" -> sort by first number
  const leadNumMatch = txt.match(/^([+-]?\d[\d,]*(?:\.\d+)?)\s*(?:\(|\/|元|億|張|%)/);
  if (leadNumMatch) {
    return { type: 'num', val: Number(leadNumMatch[1].replace(/,/g, '')) };
  }

  // Code + Name e.g. "2330 台積電" or "#1"
  const hashNum = txt.match(/^#(\d+)$/);
  if (hashNum) return { type: 'num', val: Number(hashNum[1]) };

  return { type: 'str', val: txt };
}

function getColumnDefaultDir(th, tbodyRows, colIdx) {
  if (th.classList.contains('num-col')) return 'desc';
  let numCount = 0;
  let checked = 0;
  for (const tr of tbodyRows.slice(0, 8)) {
    const td = tr.children[colIdx];
    if (!td) continue;
    const p = parseSortableValue(td.textContent);
    if (p.type !== 'empty') {
      checked++;
      if (p.type === 'num') numCount++;
    }
  }
  return (checked > 0 && numCount / checked >= 0.6) ? 'desc' : 'asc';
}

function shouldSkipHeader(label) {
  const clean = String(label || '').replace(/\s+/g, '');
  return !clean || clean === '操作' || clean === '狀態標示' || clean === '公告來源' || clean === '比較項目' || clean === '模擬指標' || clean === '對比指標' || clean.includes('對照指標');
}

export function attachSortableTable(table) {
  if (!table || table.dataset.sortAttached === '1') return;
  const thead = table.querySelector('thead');
  const tbody = table.querySelector('tbody');
  if (!thead || !tbody) return;

  const headerRow = thead.querySelector('tr');
  if (!headerRow) return;
  const ths = Array.from(headerRow.children).filter(el => el.tagName === 'TH');
  const bodyRows = Array.from(tbody.querySelectorAll('tr'));
  if (ths.length < 2 || bodyRows.length < 2) return;

  // Skip vertical key-value or matrix tables where tbody rows use <th>
  if (bodyRows.some(tr => tr.querySelector('th'))) return;

  // Skip "no data" single-colspan rows
  if (bodyRows.some(tr => tr.children.length === 1 && tr.children[0].hasAttribute('colspan'))) return;

  table.dataset.sortAttached = '1';

  ths.forEach((th, colIdx) => {
    const labelText = th.textContent.trim();
    if (shouldSkipHeader(labelText)) return;

    th.classList.add('sortable-th');
    th.title = `點擊依「${labelText}」排序（升冪 / 降冪切換）`;

    const inner = document.createElement('span');
    inner.className = 'th-sort-inner';
    while (th.firstChild) inner.appendChild(th.firstChild);

    const arrows = document.createElement('span');
    arrows.className = 'sort-arrows';
    arrows.innerHTML = `<span class="arr-up">▲</span><span class="arr-down">▼</span>`;
    inner.appendChild(arrows);
    th.appendChild(inner);

    th.addEventListener('click', () => {
      const currentRows = Array.from(tbody.querySelectorAll('tr'));
      const curDir = th.getAttribute('data-sort-dir');
      const nextDir = curDir ? (curDir === 'asc' ? 'desc' : 'asc') : getColumnDefaultDir(th, currentRows, colIdx);

      // Clear active state from sibling headers
      ths.forEach(other => {
        if (other !== th) other.removeAttribute('data-sort-dir');
      });
      th.setAttribute('data-sort-dir', nextDir);

      // Keep any special non-sortable trailing summary row ("其他／未揭露") at the bottom
      const normalRows = [];
      const pinnedRows = [];
      for (const tr of currentRows) {
        if (tr.children.length < ths.length) pinnedRows.push(tr);
        else normalRows.push(tr);
      }

      const decorated = normalRows.map((tr, origIdx) => ({
        tr,
        origIdx,
        parsed: parseSortableValue(tr.children[colIdx]?.textContent || '')
      }));

      decorated.sort((a, b) => {
        const pa = a.parsed;
        const pb = b.parsed;
        // Empty / 無資料 always sink to the bottom
        if (pa.type === 'empty' && pb.type === 'empty') return a.origIdx - b.origIdx;
        if (pa.type === 'empty') return 1;
        if (pb.type === 'empty') return -1;

        let cmp = 0;
        if (pa.type === 'num' && pb.type === 'num') {
          cmp = pa.val - pb.val;
        } else {
          cmp = String(pa.val).localeCompare(String(pb.val), 'zh-Hant');
        }
        if (cmp === 0) return a.origIdx - b.origIdx;
        return nextDir === 'asc' ? cmp : -cmp;
      });

      const frag = document.createDocumentFragment();
      for (const d of decorated) frag.appendChild(d.tr);
      for (const pr of pinnedRows) frag.appendChild(pr);
      tbody.appendChild(frag);
    });
  });
}

export function enableSortableTables(root = document) {
  if (!root) return;
  root.querySelectorAll('table.data-table').forEach(attachSortableTable);
}
