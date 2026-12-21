// Multi-label ETF classifier ("依名稱與指數多標籤判定、不硬分")

export const ETF_CATEGORY_GROUPS = [
  {
    groupId: 'market_type',
    groupTitle: '市場與類型',
    description: '依掛牌市場與基金法定資產架構多標籤歸類',
    subgroups: [
      {
        title: '市場與核心類型',
        tags: ['上市', '上櫃', '股票型', '債券型', '主動式', '槓桿反向', '期貨型', '平衡型', '海外成分']
      }
    ]
  },
  {
    groupId: 'theme',
    groupTitle: '投資方向',
    description: '依基金名稱、追蹤指數與前十大成分股多標籤判定，一檔可同時屬於多個主題',
    subgroups: [
      {
        title: '熱門產業與主題',
        tags: ['AI', '半導體', '科技', '電力基建', '金融', '高股息', 'ESG', '電動車', '醫療生技', '綠能', '航太衛星', 'REITs', '黃金原物料', '特別股']
      },
      {
        title: '各市場區域',
        tags: ['台灣市場', '美國市場', '日本市場', '中港市場', '歐洲市場', '印度與新興', '全球跨國']
      },
      {
        title: '債券細分類',
        tags: ['美國公債', '投資等級債', '非投等債', '金融與產業債', '長天期債', '短中天期債']
      }
    ]
  },
  {
    groupId: 'advanced',
    groupTitle: '進階細分',
    description: '依配息、費用、規模、含息績效、風險波動、台積電占比與債券信用等量化指標細分',
    subgroups: [
      {
        title: '配息頻率',
        tags: ['月配息', '季配息', '半年配', '年配息', '不配息']
      },
      {
        title: '整年配息殖利率',
        tags: ['殖利率 >8%', '殖利率 5%–8%', '殖利率 3%–5%', '殖利率 <3%']
      },
      {
        title: '發行公司',
        tags: ['元大投信', '國泰投信', '富邦投信', '群益投信', '復華投信', '凱基投信', '中信投信', '統一投信', '永豐投信', '台新投信', '野村投信', '兆豐投信', '第一金投信', '新光投信', '街口投信', '外資與其他投信']
      },
      {
        title: '資產規模',
        tags: ['規模 >1000億', '規模 300–1000億', '規模 100–300億', '規模 30–100億', '規模 <30億']
      },
      {
        title: '經理費率級距',
        tags: ['低經理費 ≤0.2%', '中經理費 0.2%–0.5%', '較高經理費 >0.5%']
      },
      {
        title: '成立年限',
        tags: ['成立未滿1年', '成立 1–3年', '成立 3–5年', '成立 5–10年', '成立 >10年']
      },
      {
        title: '近1月／3月／1年含息漲跌',
        tags: ['近1月含息上漲', '近3月含息上漲', '近1年含息 >20%', '近1年含息 0%–20%', '近1年含息下跌']
      },
      {
        title: '風險（年化波動度）',
        tags: ['低波動 <12%', '中波動 12%–22%', '高波動 >22%']
      },
      {
        title: '折溢價狀態',
        tags: ['折價 <-0.3%', '合理折溢價 ±0.3%', '溢價 0.3%–1%', '高溢價 >1%']
      },
      {
        title: '成交量熱度',
        tags: ['日均量 >1萬張', '日均量 1千–1萬張', '日均量 <1千張']
      },
      {
        title: '台積電占比',
        tags: ['台積電 >30%', '台積電 10%–30%', '台積電 0.1%–10%', '無台積電']
      },
      {
        title: '前十大持股集中度',
        tags: ['高集中 >60%', '中集中 35%–60%', '高分散 <35%']
      },
      {
        title: '債券年期與信用評級',
        tags: ['債券 15年以上', '債券 5–15年', '債券 1–5年', '主權公債級', 'AAA–A 評級債', 'BBB 投資級債', 'BB以下非投等債']
      },
      {
        title: '主動式發行公司與經理人',
        tags: ['主動式・國泰', '主動式・統一', '主動式・群益', '主動式・野村', '主動式・聯博/外資', '主動式・其他投信', '已揭露經理人主動ETF']
      }
    ]
  }
];

export function normalizeIssuerShort(issuerFull, etfName) {
  const s = `${issuerFull || ''} ${etfName || ''}`;
  if (s.includes('元大')) return '元大投信';
  if (s.includes('國泰')) return '國泰投信';
  if (s.includes('富邦')) return '富邦投信';
  if (s.includes('群益')) return '群益投信';
  if (s.includes('復華')) return '復華投信';
  if (s.includes('凱基')) return '凱基投信';
  if (s.includes('中國信託') || s.includes('中信')) return '中信投信';
  if (s.includes('統一')) return '統一投信';
  if (s.includes('永豐')) return '永豐投信';
  if (s.includes('台新')) return '台新投信';
  if (s.includes('野村')) return '野村投信';
  if (s.includes('兆豐')) return '兆豐投信';
  if (s.includes('第一金')) return '第一金投信';
  if (s.includes('新光')) return '新光投信';
  if (s.includes('街口')) return '街口投信';
  return '外資與其他投信';
}

export function classifyEtfTags(etf) {
  const tags = new Set();
  const code = etf.code || '';
  const text = `${etf.name || ''} ${etf.fullName || ''} ${etf.benchmark || ''} ${etf.category || ''}`;
  const regionText = `${etf.investRegion || ''} ${text}`;
  const holdingsNames = (etf.top10Holdings || []).map(h => `${h.code} ${h.name}`).join(' ');

  // 1. 市場與類型
  if (etf.market === '上市') tags.add('上市');
  if (etf.market === '上櫃') tags.add('上櫃');

  const isLeveragedInverse = /[LR]$/.test(code) || /(正2|反1|單日正向|單日反向|槓桿|反向)/.test(text);
  const isFutures = /U$/.test(code) || /(期貨|原油|黃豆|黃金ER|白銀|銅ER|VIX|日圓期|美元指數)/.test(text);
  const isActive = /A$/.test(code) || /(主動)/.test(etf.name || '') || /(主動式)/.test(text);
  const isBond = /B$/.test(code) || /(債券|公債|公司債|金融債|投等債|非投等|高收益債|美債|新興債)/.test(text) || Number(etf.assetAllocation?.bond || 0) >= 60;
  const isBalanced = /(平衡|多重資產|股債)/.test(text) || (Number(etf.assetAllocation?.stock || 0) >= 20 && Number(etf.assetAllocation?.bond || 0) >= 20);

  if (isActive) tags.add('主動式');
  if (isLeveragedInverse) tags.add('槓桿反向');
  if (isFutures) tags.add('期貨型');
  if (isBalanced) tags.add('平衡型');
  if (isBond) tags.add('債券型');
  if (!isBond && !isFutures) tags.add('股票型');

  // 海外成分判定
  const isOverseas =
    (etf.investRegion && !['台灣', '臺灣', 'taiwan'].includes(etf.investRegion.toLowerCase())) ||
    /(美國|美股|S&P|標普|那斯達克|費城|道瓊|日本|日經|東證|中國|滬深|上證|恒生|香港|國企|歐洲|印度|越南|全球|海外|美債|新興|亞太|科技巨頭|FANG)/.test(text);
  if (isOverseas) tags.add('海外成分');

  // 2. 投資方向 - 熱門主題
  if (/(AI|人工智慧|機器人|ChatGPT|算力|軟體|數位|雲端|FANG|前沿科技)/i.test(text)) tags.add('AI');
  if (/(半導體|晶片|費城半導體|IC設計|晶圓)/i.test(text) || (etf.tsmcWeight || 0) >= 25) tags.add('半導體');
  if (/(科技|電子|那斯達克|資訊|通訊|5G|網路|半導體|AI|研發|創新)/i.test(text)) tags.add('科技');
  if (/(電力|基建|基礎建設|公用事業|電網|能源轉型)/.test(text)) tags.add('電力基建');
  if (/(金融|銀行)/.test(text)) tags.add('金融');
  if (/(高股息|高息|優息|股利|存股|價值高息|動能高息|永續高息|高填息)/.test(text) || ((etf.dividendYield || 0) >= 5.5 && !isBond)) tags.add('高股息');
  if (/(ESG|永續|低碳|碳中和|公司治理|社會責任)/i.test(text)) tags.add('ESG');
  if (/(電動車|車用|自駕|智能車|綠能車|潔淨能源車)/.test(text)) tags.add('電動車');
  if (/(醫療|生技|基因|製藥|保健|健護)/.test(text)) tags.add('醫療生技');
  if (/(綠能|潔淨能源|太陽能|風電|環保|低碳|新能源)/.test(text)) tags.add('綠能');
  if (/(航太|衛星|防衛|國防|太空)/.test(text)) tags.add('航太衛星');
  if (/(不動產|REIT|房地產)/i.test(text)) tags.add('REITs');
  if (/(黃金|白銀|原油|石油|黃豆|銅|商品|原物料)/.test(text)) tags.add('黃金原物料');
  if (/(特別股)/.test(text)) tags.add('特別股');

  // 各市場區域
  if (!isOverseas || /(台灣|臺灣|台股|加權|櫃買|臺灣50|中型100)/.test(regionText)) tags.add('台灣市場');
  if (/(美國|美股|美債|S&P|標普|那斯達克|費城|道瓊|羅素)/i.test(regionText)) tags.add('美國市場');
  if (/(日本|日股|日經|東證|日圓)/.test(regionText)) tags.add('日本市場');
  if (/(中國|大陸|滬深|上證|深證|A50|恒生|香港|港股|中概)/.test(regionText)) tags.add('中港市場');
  if (/(歐洲|歐元|德國|英國)/.test(regionText)) tags.add('歐洲市場');
  if (/(印度|越南|新興|東南亞|亞太)/.test(regionText)) tags.add('印度與新興');
  if (/(全球|世界|跨國|國際|MSCI世界)/i.test(regionText)) tags.add('全球跨國');

  // 債券細分 & 債券年期／信用
  if (isBond) {
    if (/(美國政府|美債|美國公債|Treasury)/i.test(text)) {
      tags.add('美國公債');
      tags.add('主權公債級');
    }
    if (/(非投等|高收益|BB|HY)/i.test(text)) {
      tags.add('非投等債');
      tags.add('BB以下非投等債');
    } else if (!/(美國政府|美債|美國公債)/.test(text)) {
      tags.add('投資等級債');
    }
    if (/(金融債|銀行債|公司債|電信債|科技債|醫療債|公用事業債|產業債)/.test(text)) {
      tags.add('金融與產業債');
    }
    if (/(AAA|AA|A級|A\+|A-)/i.test(text)) {
      tags.add('AAA–A 評級債');
    }
    if (/(BBB|Baa|投資級|投等)/i.test(text) && !/(非投等)/.test(text)) {
      tags.add('BBB 投資級債');
    }
    // 年期判定
    if (/(15年|20年|25年|長天期|15\+|20\+)/.test(text)) {
      tags.add('長天期債');
      tags.add('債券 15年以上');
    } else if (/(0-1年|1-3年|0-3年|1-5年|短債|短天期|極短)/.test(text)) {
      tags.add('短中天期債');
      tags.add('債券 1–5年');
    } else {
      tags.add('短中天期債');
      tags.add('債券 5–15年');
    }
  }

  // 3. 進階細分
  // 配息頻率
  const freqMap = {
    '月配': '月配息',
    '季配': '季配息',
    '半年配': '半年配',
    '年配': '年配息',
    '不配息': '不配息'
  };
  tags.add(freqMap[etf.divFreqLabel] || '不配息');

  // 殖利率
  const yld = Number(etf.dividendYield || 0);
  if (yld > 8) tags.add('殖利率 >8%');
  else if (yld >= 5) tags.add('殖利率 5%–8%');
  else if (yld >= 3) tags.add('殖利率 3%–5%');
  else tags.add('殖利率 <3%');

  // 發行公司
  const issuerTag = normalizeIssuerShort(etf.issuer, etf.name);
  tags.add(issuerTag);

  // 資產規模 (億元)
  const aum = Number(etf.aumBillion || 0);
  if (aum >= 1000) tags.add('規模 >1000億');
  else if (aum >= 300) tags.add('規模 300–1000億');
  else if (aum >= 100) tags.add('規模 100–300億');
  else if (aum >= 30) tags.add('規模 30–100億');
  else if (aum > 0) tags.add('規模 <30億');

  // 經理費率級距
  if (etf.managementFeeNum != null) {
    if (etf.managementFeeNum <= 0.2) tags.add('低經理費 ≤0.2%');
    else if (etf.managementFeeNum <= 0.5) tags.add('中經理費 0.2%–0.5%');
    else tags.add('較高經理費 >0.5%');
  }

  // 成立年限
  if (etf.ageYears != null) {
    if (etf.ageYears < 1) tags.add('成立未滿1年');
    else if (etf.ageYears < 3) tags.add('成立 1–3年');
    else if (etf.ageYears < 5) tags.add('成立 3–5年');
    else if (etf.ageYears < 10) tags.add('成立 5–10年');
    else tags.add('成立 >10年');
  }

  // 近 1月 / 3月 / 1年 含息漲跌
  if (etf.returns?.m1 != null && etf.returns.m1 > 0) tags.add('近1月含息上漲');
  if (etf.returns?.m3 != null && etf.returns.m3 > 0) tags.add('近3月含息上漲');
  if (etf.returns?.y1 != null) {
    if (etf.returns.y1 > 20) tags.add('近1年含息 >20%');
    else if (etf.returns.y1 >= 0) tags.add('近1年含息 0%–20%');
    else tags.add('近1年含息下跌');
  }

  // 風險波動
  if (etf.volatility1Y != null) {
    if (etf.volatility1Y < 12) tags.add('低波動 <12%');
    else if (etf.volatility1Y <= 22) tags.add('中波動 12%–22%');
    else tags.add('高波動 >22%');
  }

  // 折溢價
  if (etf.premiumDiscountPct != null) {
    const pd = etf.premiumDiscountPct;
    if (pd < -0.3) tags.add('折價 <-0.3%');
    else if (pd <= 0.3) tags.add('合理折溢價 ±0.3%');
    else if (pd <= 1.0) tags.add('溢價 0.3%–1%');
    else tags.add('高溢價 >1%');
  }

  // 成交量 (20日均量或當日張數)
  const volLots = Number(etf.avgVol20dLots ?? etf.volumeLots ?? 0);
  if (volLots >= 10000) tags.add('日均量 >1萬張');
  else if (volLots >= 1000) tags.add('日均量 1千–1萬張');
  else tags.add('日均量 <1千張');

  // 台積電占比
  const tsmc = Number(etf.tsmcWeight || 0);
  if (tsmc > 30) tags.add('台積電 >30%');
  else if (tsmc >= 10) tags.add('台積電 10%–30%');
  else if (tsmc > 0 || holdingsNames.includes('2330')) tags.add('台積電 0.1%–10%');
  else tags.add('無台積電');

  // 前十大持股集中度
  const conc = Number(etf.top10Concentration || 0);
  if (conc > 0) {
    if (conc > 60) tags.add('高集中 >60%');
    else if (conc >= 35) tags.add('中集中 35%–60%');
    else tags.add('高分散 <35%');
  }

  // 主動式發行公司與經理人
  if (isActive) {
    if (issuerTag === '國泰投信') tags.add('主動式・國泰');
    else if (issuerTag === '統一投信') tags.add('主動式・統一');
    else if (issuerTag === '群益投信') tags.add('主動式・群益');
    else if (issuerTag === '野村投信') tags.add('主動式・野村');
    else if (/(聯博|摩根|安聯|富達|貝萊德)/.test(text + (etf.issuer || ''))) tags.add('主動式・聯博/外資');
    else tags.add('主動式・其他投信');

    if (etf.manager && etf.manager !== '無資料') {
      tags.add('已揭露經理人主動ETF');
    }
  }

  return Array.from(tags);
}
