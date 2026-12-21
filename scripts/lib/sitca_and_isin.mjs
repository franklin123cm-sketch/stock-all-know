// Helper to parse TWSE/TPEx ISIN listing tables and SITCA annual total expense ratios

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchBuffer(url, opts = {}) {
  const res = await fetch(url, {
    method: opts.method || 'GET',
    headers: {
      'User-Agent': UA,
      ...(opts.headers || {})
    },
    body: opts.body,
    signal: AbortSignal.timeout(opts.timeout || 30000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.arrayBuffer();
}

export async function fetchText(url, encoding = 'utf-8', opts = {}) {
  const buf = await fetchBuffer(url, opts);
  return new TextDecoder(encoding).decode(buf);
}

export async function fetchJson(url, opts = {}) {
  const text = await fetchText(url, 'utf-8', opts);
  return JSON.parse(text);
}

function stripHtml(s) {
  return (s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse ISIN HTML page (strMode=2 for Listed/TWSE, strMode=4 for OTC/TPEx)
 * Returns array of { code, name, market, section, listingDate, industry, isin, cfi }
 */
export async function fetchIsinMaster() {
  const sources = [
    { market: '上市', url: 'https://isin.twse.com.tw/isin/C_public.jsp?strMode=2' },
    { market: '上櫃', url: 'https://isin.twse.com.tw/isin/C_public.jsp?strMode=4' }
  ];

  const allowedSections = new Set([
    '股票',
    '特別股',
    '創新板',
    'ETF',
    '臺灣存託憑證(TDR)',
    '受益證券-不動產投資信託'
  ]);

  const items = new Map();

  for (const src of sources) {
    const html = await fetchText(src.url, 'big5', { timeout: 45000 });
    let currentSection = '';
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let m;
    while ((m = trRegex.exec(html)) !== null) {
      const rowHtml = m[1];
      const tds = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(x => stripHtml(x[1]));
      if (tds.length === 1 && tds[0]) {
        currentSection = tds[0];
        continue;
      }
      if (tds.length < 5) continue;
      if (!allowedSections.has(currentSection)) continue;

      // tds[0] format: "2330　台積電" or "0050  元大台灣50"
      const parts = tds[0].split(/[\u3000\s]+/).filter(Boolean);
      if (parts.length < 2) continue;
      const code = parts[0].trim();
      const name = parts.slice(1).join(' ').trim();
      // Skip pure warrants or malformed codes
      if (!/^[0-9A-Z]{4,6}$/.test(code)) continue;

      const isin = tds[1] || '';
      const listingDate = (tds[2] || '').replace(/\//g, '-');
      const industry = tds[4] || (currentSection === 'ETF' ? 'ETF' : currentSection);
      const cfi = tds[5] || '';

      items.set(code, {
        code,
        name,
        market: src.market,
        section: currentSection,
        isEtf: currentSection === 'ETF',
        listingDate,
        industry: currentSection === 'ETF' ? 'ETF' : (industry || '其他'),
        isin,
        cfi
      });
    }
  }

  return items;
}

/**
 * Attempt to parse SITCA (投信投顧公會) annual total expense ratio page (IN2212.aspx).
 * Honest rule: If a fund's official SITCA annual total expense ratio cannot be matched/retrieved,
 * return null so the UI honestly displays "無資料" (and never substitutes management fee as total expense ratio).
 */
export async function fetchSitcaAnnualExpenseRatios() {
  const result = new Map(); // fundName or code -> { year, totalExpenseRatio }
  try {
    const url = 'https://www.sitca.org.tw/ROC/Industry/IN2212.aspx';
    const res1 = await fetch(url, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(15000)
    });
    if (!res1.ok) return result;
    const cookies = (res1.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
    const html1 = await res1.text();

    const extractHidden = (name) => {
      const re = new RegExp(`name="${name}"[^>]*value="([^"]*)"`, 'i');
      const m = html1.match(re);
      return m ? m[1] : '';
    };

    const viewState = extractHidden('__VIEWSTATE');
    const viewStateGen = extractHidden('__VIEWSTATEGENERATOR');
    const eventValidation = extractHidden('__EVENTVALIDATION');

    // Find year select options (e.g. ctl00$ContentPlaceHolder1$ddlQ_Year)
    const yearSelectMatch = html1.match(/<select[^>]*name="([^"]*Year[^"]*)"[^>]*>([\s\S]*?)<\/select>/i);
    if (!viewState || !yearSelectMatch) return result;

    const yearFieldName = yearSelectMatch[1];
    const yearOpts = [...yearSelectMatch[2].matchAll(/value="(\d{4})"/g)].map(x => x[1]);
    // For annual total expense ratio, pick the latest completed full year (e.g. 2025)
    const currentYear = new Date().getFullYear();
    const targetYear = yearOpts.find(y => Number(y) < currentYear) || yearOpts[0];
    if (!targetYear) return result;

    // Also look for month=12 (full year Jan-Dec) if month dropdown exists
    const monthSelectMatch = html1.match(/<select[^>]*name="([^"]*Month[^"]*)"[^>]*>([\s\S]*?)<\/select>/i);
    const btnMatch = html1.match(/name="([^"]*btnQuery[^"]*)"/i);

    const form = new URLSearchParams();
    form.set('__VIEWSTATE', viewState);
    if (viewStateGen) form.set('__VIEWSTATEGENERATOR', viewStateGen);
    if (eventValidation) form.set('__EVENTVALIDATION', eventValidation);
    form.set(yearFieldName, targetYear);
    if (monthSelectMatch) form.set(monthSelectMatch[1], '12');
    if (btnMatch) form.set(btnMatch[1], '查詢');

    const res2 = await fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(cookies ? { Cookie: cookies } : {})
      },
      body: form.toString(),
      signal: AbortSignal.timeout(20000)
    });
    if (!res2.ok) return result;
    const html2 = await res2.text();

    // Parse rows containing fund name and total expense ratio (%)
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let m;
    while ((m = trRegex.exec(html2)) !== null) {
      const tds = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(x => stripHtml(x[1]));
      // SITCA IN2212 columns typically: 基金統編/代號, 基金名稱, 交易直接成本..., 會計帳列費用(經理費,保管費,...,合計總費用率%)
      if (tds.length >= 6) {
        const fundName = tds.find(t => t.includes('基金') || t.includes('ETF'));
        // Look for valid percentage numbers in trailing columns
        const nums = tds.slice(-5).map(t => parseFloat(t.replace(/,/g, ''))).filter(n => !Number.isNaN(n) && n >= 0.03 && n <= 8);
        if (fundName && nums.length > 0) {
          // Total expense ratio in SITCA IN2212 is the accounting expense subtotal or total ratio column
          const cleanKey = fundName.replace(/\s+/g, '');
          result.set(cleanKey, { year: targetYear, ratio: nums[nums.length - 1] });
        }
      }
    }
  } catch {
    // Fallback gracefully: return empty/partial map; missing entries will be shown as "無資料"
  }
  return result;
}
