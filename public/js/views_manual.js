import { esc } from './state.js';

// 4 Educational SVG Diagrams for "如何看懂曲線圖" chapter
const SVG_KBANG_DIAGRAM = `
<svg viewBox="0 0 560 200" style="max-width:560px;background:#0b1120;border:1px solid #23304f;border-radius:8px;padding:8px;margin:10px 0;">
  <text x="280" y="22" fill="#7dd3fc" font-size="14" font-weight="700" text-anchor="middle">圖解 ①：台股 K 棒構造示意圖（紅漲綠跌）</text>
  <!-- Red Candle (Up) -->
  <line x1="140" y1="42" x2="140" y2="172" stroke="#fb7185" stroke-width="3"/>
  <rect x="114" y="74" width="52" height="64" fill="#fb7185" rx="2"/>
  <text x="140" y="190" fill="#fb7185" font-size="13" font-weight="700" text-anchor="middle">紅 K 棒（收盤 ＞ 開盤＝當天收漲）</text>
  <text x="180" y="47" fill="#cbd5e1" font-size="11.5">← 最高價（上影線頂端）</text>
  <text x="180" y="79" fill="#fda4af" font-size="11.5" font-weight="700">← 收盤價（紅柱上緣）</text>
  <text x="180" y="138" fill="#fda4af" font-size="11.5" font-weight="700">← 開盤價（紅柱下緣）</text>
  <text x="180" y="172" fill="#cbd5e1" font-size="11.5">← 最低價（下影線底端）</text>

  <!-- Green Candle (Down) -->
  <line x1="400" y1="42" x2="400" y2="172" stroke="#34d399" stroke-width="3"/>
  <rect x="374" y="74" width="52" height="64" fill="#34d399" rx="2"/>
  <text x="400" y="190" fill="#34d399" font-size="13" font-weight="700" text-anchor="middle">綠/黑 K 棒（收盤 ＜ 開盤＝當天收跌）</text>
  <text x="438" y="47" fill="#cbd5e1" font-size="11.5">← 最高價</text>
  <text x="438" y="79" fill="#6ee7b7" font-size="11.5" font-weight="700">← 開盤價（綠柱上緣）</text>
  <text x="438" y="138" fill="#6ee7b7" font-size="11.5" font-weight="700">← 收盤價（綠柱下緣）</text>
  <text x="438" y="172" fill="#cbd5e1" font-size="11.5">← 最低價</text>
</svg>
`;

const SVG_MA_BULL_DIAGRAM = `
<svg viewBox="0 0 560 190" style="max-width:560px;background:#0b1120;border:1px solid #23304f;border-radius:8px;padding:8px;margin:10px 0;">
  <text x="280" y="22" fill="#7dd3fc" font-size="14" font-weight="700" text-anchor="middle">圖解 ②：均線多頭排列示意圖（短線在上、長線在下依序上揚）</text>
  <line x1="40" y1="162" x2="520" y2="162" stroke="#1e293b"/>
  <!-- Price -->
  <path d="M 50 138 Q 180 112 310 76 T 470 42" fill="none" stroke="#f8fafc" stroke-width="2.5" stroke-dasharray="4 3"/>
  <!-- 5MA -->
  <path d="M 50 145 Q 180 122 310 92 T 470 62" fill="none" stroke="#38bdf8" stroke-width="2.5"/>
  <!-- 20MA -->
  <path d="M 50 152 Q 180 136 310 114 T 470 90" fill="none" stroke="#fbbf24" stroke-width="2.5"/>
  <!-- 60MA -->
  <path d="M 50 158 Q 180 148 310 135 T 470 120" fill="none" stroke="#c084fc" stroke-width="2.5"/>
  <text x="476" y="45" fill="#f8fafc" font-size="11.5" font-weight="700">現價</text>
  <text x="476" y="66" fill="#38bdf8" font-size="11.5" font-weight="700">5MA (週線)</text>
  <text x="476" y="94" fill="#fbbf24" font-size="11.5" font-weight="700">20MA (月線)</text>
  <text x="476" y="124" fill="#c084fc" font-size="11.5" font-weight="700">60MA (季線)</text>
  <text x="280" y="180" fill="#94a3b8" font-size="11.5" text-anchor="middle">現價 ＞ 5MA ＞ 20MA ＞ 60MA 代表近週、近月、近季買進的人平均都在賺錢（若現價掉到 60MA 下方則標「跌破季線」）</text>
</svg>
`;

const SVG_KD_ZONE_DIAGRAM = `
<svg viewBox="0 0 560 190" style="max-width:560px;background:#0b1120;border:1px solid #23304f;border-radius:8px;padding:8px;margin:10px 0;">
  <text x="280" y="22" fill="#7dd3fc" font-size="14" font-weight="700" text-anchor="middle">圖解 ③：KD 指標區間示意圖（80 高檔偏熱區 ／ 20 低檔偏冷區）</text>
  <!-- 80+ Hot Zone -->
  <rect x="48" y="36" width="470" height="28" fill="rgba(244,63,94,0.13)"/>
  <line x1="48" y1="64" x2="518" y2="64" stroke="#fb7185" stroke-dasharray="4 3"/>
  <text x="42" y="68" fill="#fb7185" font-size="11" text-anchor="end">80</text>
  <text x="510" y="54" fill="#fda4af" font-size="11" text-anchor="end">＞80 短線超買／高檔強勢區</text>

  <!-- 20- Cold Zone -->
  <rect x="48" y="128" width="470" height="28" fill="rgba(16,185,129,0.13)"/>
  <line x1="48" y1="128" x2="518" y2="128" stroke="#34d399" stroke-dasharray="4 3"/>
  <text x="42" y="132" fill="#34d399" font-size="11" text-anchor="end">20</text>
  <text x="510" y="146" fill="#6ee7b7" font-size="11" text-anchor="end">＜20 短線超賣／跌深區</text>

  <!-- K and D curves -->
  <path d="M 60 142 C 130 148, 170 50, 250 48 C 330 46, 380 135, 490 88" fill="none" stroke="#38bdf8" stroke-width="2.3"/>
  <path d="M 60 148 C 140 150, 185 65, 260 58 C 340 55, 395 130, 490 98" fill="none" stroke="#fbbf24" stroke-width="2"/>
  <circle cx="122" cy="133" r="4.5" fill="#fb7185"/>
  <text x="130" y="122" fill="#fde68a" font-size="11">K 向上穿過 D（黃金交叉）</text>
  <circle cx="288" cy="60" r="4.5" fill="#34d399"/>
  <text x="296" y="75" fill="#cbd5e1" font-size="11">K 向下跌破 D（死亡交叉）</text>
</svg>
`;

const SVG_VOL_CONE_DIAGRAM = `
<svg viewBox="0 0 560 190" style="max-width:560px;background:#0b1120;border:1px solid #23304f;border-radius:8px;padding:8px;margin:10px 0;">
  <text x="280" y="22" fill="#7dd3fc" font-size="14" font-weight="700" text-anchor="middle">圖解 ④：波動錐（波動區間分析）示意圖 — 看波動範圍、不是猜漲跌</text>
  <!-- Historical price -->
  <path d="M 45 125 L 95 112 L 145 118 L 195 98 L 245 102" fill="none" stroke="#f8fafc" stroke-width="2.4"/>
  <circle cx="245" cy="102" r="4.5" fill="#38bdf8"/>
  <text x="235" y="90" fill="#7dd3fc" font-size="11" text-anchor="end">今日收盤</text>
  <!-- 2 Sigma Outer Cone -->
  <path d="M 245 102 Q 360 55 485 38 L 485 166 Q 360 149 245 102 Z" fill="rgba(129,140,248,0.14)" stroke="#818cf8" stroke-dasharray="3 3"/>
  <!-- 1 Sigma Inner Cone -->
  <path d="M 245 102 Q 360 76 485 68 L 485 136 Q 360 128 245 102 Z" fill="rgba(56,189,248,0.22)" stroke="#38bdf8"/>
  <text x="490" y="44" fill="#a5b4fc" font-size="11">+2σ 寬幅上緣</text>
  <text x="490" y="73" fill="#7dd3fc" font-size="11">+1σ 常態上緣(68%)</text>
  <text x="490" y="138" fill="#7dd3fc" font-size="11">-1σ 常態下緣</text>
  <text x="490" y="166" fill="#a5b4fc" font-size="11">-2σ 寬幅下緣(95%)</text>
  <text x="280" y="183" fill="#fde68a" font-size="11" text-anchor="middle">開口越大代表這檔股票平常震盪越劇烈；它是歷史波動傘，絕不是預測未來會往哪邊走！</text>
</svg>
`;

const MANUAL_SECTIONS = [
  {
    secId: 'sec-three',
    secTitle: '一、先搞懂三件事（必讀核心原則）',
    items: [
      {
        title: '1. 本系統是「盤後資料」，不是盤中即時跳動看盤軟體',
        keywords: '盤後 即時 更新時間 18:30 資料日期 證交所 櫃買',
        html: `<p>股海萬事通專門用來做<strong>收盤後的冷靜研究與風險檢視</strong>，不是讓你在盤中盯著紅綠閃爍衝動下單的軟體。台股下午 13:30 收盤後，證交所、櫃買中心、投信淨值與三大法人日報會在傍晚陸續公布，系統於<strong>每日傍晚盤後自動更新（畫面統一標示今日資料約晚間 18:30 後換上）</strong>。每個頁面都會清楚標出實際資料日期與官方來源。</p>`
      },
      {
        title: '2. 全站績效統一採用「含息還原口徑（配息再投入＋分割還原）」',
        keywords: '含息 報酬 除息 分割 0050 1拆4 還原 均線未還原',
        html: `<p>很多新手只看股價線圖，會誤以為常配息的高股息 ETF 或進行過股票分割的 ETF（例如 <strong>0050 在 2025 年 1 拆 4</strong>）「價格怎麼變低了」。其實除息與分割都不是虧錢！因此本 App 在分類漲跌、ETF 詳情、ETF 比較、雙股對比、定期定額、策略回測與任務報告中，<strong>一律採用「假設配息在除息日再投入、並把分割比例完整還原」的含息總報酬口徑</strong>；若某檔新股票資料不足以算該期間含息報酬，會誠實標示「資料不足／成立未滿」，絕不偷偷拿未還原價格充數。（唯一例外：「均線多頭篩選」與「跌破季線」依台股技術看盤慣例，採用每日盤後未還原除息之實際收盤價計算均線，並已在頁面清楚標明。）</p>`
      },
      {
        title: '3. 所有分數與 AI 研判都是「公開透明規則」，絕非投資買賣建議',
        keywords: 'AI 規則 非投資建議 買賣 預測 免責 誠實 無資料 總費用率 管理費',
        html: `<p>我們不宣稱擁有任何能預測明天漲跌的神秘黑盒 AI。站內所有評分（大盤風險溫度計 15 指標、投資組合健檢、個股四維度 AI 研判）全部把<strong>權重與加減分公式公開在頁面上</strong>。遇到官方公開免授權管道拿不到的資料（例如部分基金的投信投顧公會年度總費用率、或全市場整戶融資維持率），一律誠實標示<strong>「無資料」</strong>，絕不編造數字，也絕不把「管理費（經理費）」魚目混珠當成「年度總費用率」。</p>`
      }
    ]
  },
  {
    secId: 'sec-5min',
    secTitle: '二、新手五分鐘上手路線',
    items: [
      {
        title: '跟著這 5 步走一遍，五分鐘看懂整個台股與自己的部位風險',
        keywords: '新手 五分鐘 路線 入門 怎麼開始',
        html: `
          <ol style="padding-left:20px;line-height:1.8;">
            <li><strong>第一步（看天氣）：</strong>先點開「大盤風險」，看看現在台股整體是偏冷、中性還是過熱，心裡有個底。 <button type="button" class="ghost-btn sm manual-jump" data-nav="market-thermometer">前往大盤風險 →</button></li>
            <li><strong>第二步（找工具）：</strong>點左側欄最上方的「ETF介紹」，用分類方格牆逛高股息、市值型、半導體或美債，也能開啟「多分類疊加交集」。 <button type="button" class="ghost-btn sm manual-jump" data-nav="etf-home">前往 ETF 介紹 →</button></li>
            <li><strong>第三步（比高下）：</strong>把猶豫不決的 2～5 檔 ETF（例如 0050 vs 006208）丟進「ETF比較」，一秒看穿前十大持股重疊率與 5 年含息報酬。 <button type="button" class="ghost-btn sm manual-jump" data-nav="etf-compare">前往 ETF 比較 →</button></li>
            <li><strong>第四步（照 X 光）：</strong>到「投資組合」輸入你手上的股票與 ETF，看看穿透後是不是默默重押了同一檔台積電、健檢幾分、遇到 2008 或 2022 股災會跌多少。 <button type="button" class="ghost-btn sm manual-jump" data-nav="portfolio-xray">前往投資組合 →</button></li>
            <li><strong>第五步（查個股）：</strong>在最上方搜尋框直接輸入名稱（例如打「台積」或「台灣50」），看一屏 9 面板總覽、自選股三欄與含息回測！ <button type="button" class="ghost-btn sm manual-jump" data-nav="stock" data-tab="overview">前往個股總覽 →</button></li>
          </ol>
        `
      }
    ]
  },
  {
    secId: 'sec-features',
    secTitle: '三、全部功能逐項說明（是什麼／怎麼用／怎麼看／注意）',
    items: [
      {
        title: 'ETF 介紹、多標籤分類方格牆與獨立分類頁',
        keywords: 'ETF介紹 分類 方格牆 疊加 交集 高股息 費用 折溢價 千張大戶 成分股進出',
        jump: { nav: 'etf-home', label: '前往 ETF 介紹' },
        html: `
          <p><strong>• 是什麼：</strong>收錄台股全部上市＋上櫃掛牌 ETF（約 378 檔，隨每日盤後自動增減新上市與下市標的），依名稱、追蹤指數與量化指標做多標籤歸類，不硬分單一類別。</p>
          <p><strong>• 怎麼用：</strong>直接點任一分類方格會進入乾淨無干擾的「獨立分類頁」（從詳情頁按返回會精準回到原分類頁）；若想同時篩選「上市 ＋ 高股息 ＋ 季配息」，點右上角「開啟多分類疊加取交集」即可疊加。</p>
          <p><strong>• 怎麼看：</strong>詳情頁可看追蹤指數、規模、折溢價、前十大成分股與每日快照進出比對、三大法人買賣、集保千張大戶與歷次配息填息。</p>
          <p><strong>• 注意：</strong>成分股與進出比對僅涵蓋公開之「前十大成分股」；投信投顧公會年度總費用率若無公開免授權資料會標「無資料」，經理費與保管費另列。</p>
        `
      },
      {
        title: 'ETF 比較（2–5 檔並排＋前十大重疊白話結論）',
        keywords: 'ETF比較 重疊 矩陣 0050 006208 共同持股 獨有持股 基準100',
        jump: { nav: 'etf-compare', label: '前往 ETF 比較' },
        html: `
          <p><strong>• 是什麼：</strong>把 2 到 5 檔 ETF 並排比規格、費用、殖利率、含息報酬與持股重疊度。</p>
          <p><strong>• 怎麼用：</strong>輸入代號或中文名稱加入比較，也可從任何 ETF 詳情頁按「加入 ETF 比較」一鍵帶入。</p>
          <p><strong>• 怎麼看：</strong>看頂部「白話結論」與「共同持股 vs 各自獨有持股圖」。若兩檔前十大重疊超過 60%（如 0050 與 006208 約 79.7%），代表買兩檔其實買到同一批公司，長期擇一即可。</p>
          <p><strong>• 注意：</strong>重疊矩陣為「前十大持股權重重疊」，非全部數十檔成分股重疊。</p>
        `
      },
      {
        title: '配息行事曆、填息紀錄與月現金流組合試算',
        keywords: '配息行事曆 除息 e添富 待公告 填息 0056 月現金流 00878 00919',
        jump: { nav: 'dividend-calendar', label: '前往配息行事曆' },
        html: `
          <p><strong>• 是什麼：</strong>彙整證交所 e添富與櫃買中心未來約 60 天已正式公告的 ETF 除息清單，並提供歷次填息天數查詢與 1～12 月領息組合試算。</p>
          <p><strong>• 怎麼用：</strong>上方可切換「全部 ETF」或「只看自選股」；下方月現金流試算可點「0056＋00878＋00919 錯開範例」或自己輸入張數／金額。</p>
          <p><strong>• 怎麼看：</strong>已公告但投信尚未公布第二階段金額者會標「待公告」；填息天數越短代表除息後股價越快回到除息前一日收盤價。</p>
          <p><strong>• 注意：</strong>頁面右下角的「未來月份推估」是依過去 12 個月歷史月份推算，並非投信已公告資訊；歷史配息估算亦非未來保證。</p>
        `
      },
      {
        title: '大盤風險溫度計（v1.4 擴充版 15 指標）',
        keywords: '大盤風險 溫度計 15指標 VIX Fed RSI 乖離 季線比例 融資 期貨 避坑',
        jump: { nav: 'market-thermometer', label: '前往大盤風險溫度計' },
        html: `
          <p><strong>• 是什麼：</strong>綜合台股指數距高點、均線乖離、漲跌家數、站上季線股票比例、量能比、三大法人、融資變化、外資台指期、大盤 RSI、VIX 恐慌指數與美國利率方向共 15 項指標，換算成 0–100 分五區溫度（冰冷／偏冷／中性／偏熱／過熱）。</p>
          <p><strong>• 怎麼用：</strong>從個股總覽最上方橫幅或左側欄「大盤風險」點入，逐張閱讀白話指標卡與近 1 年溫度走勢。</p>
          <p><strong>• 怎麼看：</strong>分數高（偏熱／過熱）代表市場亢奮、正乖離大，要小心追高與槓桿風險；分數低（偏冷／冰冷）代表市場跌深恐慌高。</p>
          <p><strong>• 注意：</strong>冰冷絕不代表已經落底，過熱也不代表明天就會崩盤，嚴禁當成抄底摸頭訊號。v1.4 升級為 15 指標口徑，不可與舊版 12 指標分數直接比較。</p>
        `
      },
      {
        title: '投資組合透視（X-Ray）、組合健檢、國家曝險與壓力測試',
        keywords: '投資組合 穿透 X-Ray 健檢 重複持股 國家曝險 壓力測試 2008 2020 2022',
        jump: { nav: 'portfolio-xray', label: '前往投資組合透視' },
        html: `
          <p><strong>• 是什麼：</strong>幫你的全部持股照 X 光！把每檔 ETF 按前十大持股拆開，跟直接買的個股加總，算出真正的單一個股曝險、國家曝險、健檢分數與三大歷史股災壓力測試。</p>
          <p><strong>• 怎麼用：</strong>用名稱或代號加入持股（可切金額／張數／股數），按「儲存組合」即保存在你的瀏覽器本機；點「範例組合（0050＋0056 各 50 萬）」可預覽而不覆蓋你原本存好的組合。</p>
          <p><strong>• 怎麼看：</strong>重點看「單一個股穿透排行」、「重複持股明細」、「健檢四大分項與問題清單」以及「若重演 2020 疫情／2022 升息／2008 海嘯會剩多少錢」。</p>
          <p><strong>• 注意：</strong>ETF 穿透以前十大公開持股估算，第 11 名以後歸入「其他／未揭露」；過去股災跌幅不代表未來。</p>
        `
      },
      {
        title: '定期定額試算與 AI 投資顧問（教育試算）',
        keywords: '定期定額 XIRR 年化報酬 一次投入 AI投資顧問 退休 現金流缺口 配置',
        jump: { nav: 'dca-sim', label: '前往定期定額試算' },
        html: `
          <p><strong>• 是什麼：</strong>「定期定額」用真實歷史含息價格逐月模擬 1～3 檔標的扣款成果並對照期初一次投入；「AI 投資顧問」依年齡與風險承受度試算核心／衛星／債券／現金配置（合計 100%）與退休現金流缺口。</p>
          <p><strong>• 怎麼用：</strong>設定每月扣款金額、回溯年數（1/3/5/10 年）與扣款日即可並排比較（若標的成立未滿設定年數會自動縮短並標示實際起算日）。</p>
          <p><strong>• 怎麼看：</strong>觀察長期微笑曲線累積效果、最差單一年度表現，以及 XIRR 資金加權年化報酬率。</p>
          <p><strong>• 注意：</strong>試算未計入個人股利所得稅與二代健保補充保費；顧問頁面純屬財務數學教育試算，非個人化投資建議亦不保證獲利。</p>
        `
      },
      {
        title: '均線多頭篩選（v1.5）與三大法人買賣超前 30 名排行（v1.5.1）',
        keywords: '均線多頭篩選 多頭排列 排列強度 三大法人排行 外資 投信 自營商 買超 賣超 前30名 T86',
        jump: { nav: 'inst-ranking', label: '前往三大法人排行' },
        html: `
          <p><strong>• 是什麼：</strong>「均線多頭篩選」找出短、中、長均線依序向上排列的強勢結構個股或 ETF（5 種均線組合可選）；「三大法人排行」依證交所 T86 與櫃買日報列出外資、投信、自營商及合計的買超前 30 名與賣超前 30 名（可切換近 1 日、近 5 日、近 20 日累計，以及只看個股／含 ETF）。</p>
          <p><strong>• 怎麼用：</strong>切換法人類別與天數觀察機構大資金連續布局或調節的方向，點任一列「分析」即可跳入個股總覽。</p>
          <p><strong>• 注意：</strong>均線多頭篩選採用每日盤後未還原收盤價計算；法人買超排行代表過去已發生之籌碼統計，切勿看到上榜就盲目追價。</p>
        `
      },
      {
        title: '個股 AI 分析 16 功能、自選表三欄、跌破季線標籤與回測對照（v1.5.2）',
        keywords: '個股分析 9面板 自選股 本益比 殖利率 外資近5日 跌破季線 季線 策略回測 最大回撤 一直抱著不動 波動區間 自由現金流 負債比 任務報告',
        jump: { nav: 'stock', tab: 'watchlist', label: '前往共用自選股表' },
        html: `
          <p><strong>• 是什麼：</strong>涵蓋一屏 9 面板總覽（含 06 波動區間分析）、K 線工作台、主力動能、法人動向、雙股對比、策略回測、持倉警示、自選選股、任務報告（可下載 PNG／CSV／離線 HTML）、產業星鏈、產業比較、基本面（含自由現金流、負債比、近 5 年營收成長與估值結論）、財報估值、籌碼熱區、透明規則 AI 研判與相關新聞共 16 項工具。</p>
          <p><strong>• v1.5.2 重點升級怎麼看：</strong></p>
          <ul style="padding-left:18px;">
            <li><strong>自選股表格補齊三欄：</strong>同時顯示「本益比（ETF 無本益比標 —）」、「殖利率（ETF 採整年配息殖利率）」、「外資買賣超（近 5 日累計，張）」，桌機與手機都能完整看見且不破版溢出。</li>
            <li><strong>「跌破季線」位置標籤：</strong>當收盤價低於 60 日均線（季線）且歷史滿 60 日時，會在自選股表格與個股總覽同步標示「跌破季線」提醒目前位於近一季平均成本下方；站上季線則不標（純位置提示，非買賣建議）。</li>
            <li><strong>策略回測雙邊對照：</strong>期初若 5 日均線已在 20 日均線上方就直接建倉持有（不等下一次交叉），扣除每趟 0.585% 來回成本並採含息口徑，將策略與「一直抱著不動（買進持有）」的總報酬與<strong>最大回撤</strong>並列對照！</li>
          </ul>
        `
      }
    ]
  },
  {
    secId: 'sec-charts',
    secTitle: '四、「如何看懂曲線圖」白話圖解專章（附 4 張視覺示意圖）',
    items: [
      {
        title: 'K 線圖（蠟燭線）與均線（MA）、布林通道怎麼看？',
        keywords: 'K線圖 K 線圖 K棒 紅K 黑K 綠K 影線 均線 MA 月線 季線 多頭排列 布林通道',
        html: `
          <p><strong>1. K 線圖（K 棒）：</strong>一根 K 棒記錄一天的四個價格——開盤價、收盤價、最高價、最低價。<strong>台股習慣「紅漲綠跌」</strong>：收盤比開盤高就是紅 K 棒；收盤比開盤低就是綠（黑）K 棒。柱子上下伸出去的細線叫「上影線（曾衝高遇到賣壓）」與「下影線（曾跌下去遇到買盤支撐）」。</p>
          ${SVG_KBANG_DIAGRAM}
          <p><strong>2. 均線（MA）與多頭排列：</strong>5MA 是過去 5 個交易日收盤平均價（週線），20MA 是月線，60MA 是季線（一季約三個月的平均成本）。當「現價 ＞ 5MA ＞ 20MA ＞ 60MA」依序排好往上走，就叫<strong>均線多頭排列</strong>；反之跌到 60MA 下方就是<strong>跌破季線</strong>。</p>
          ${SVG_MA_BULL_DIAGRAM}
          <p><strong>3. 布林通道：</strong>以 20 日月線為中心，上下各加兩個標準差畫出通道。股價碰到上軌代表短線衝很快，碰到下軌代表短線急跌偏離均線；通道突然張開代表大波動開始。</p>
        `
      },
      {
        title: 'KD、RSI 與 MACD 動能副圖怎麼看？',
        keywords: 'K 線圖 KD RSI MACD 黃金交叉 死亡交叉 超買 超賣 鈍化 柱狀圖',
        html: `
          <p><strong>1. KD 與 RSI 強弱指標（0～100）：</strong>把最近價格放在近期高低區間裡打分數。KD 高於 <strong>80</strong>（或 RSI 高於 70）代表短線買盤很熱（超買區，強勢股也可能高檔鈍化）；KD 低於 <strong>20</strong>（或 RSI 低於 30）代表短線跌很急（超賣區）。K 線由下往上穿過 D 線稱為「黃金交叉」，往下跌破稱為「死亡交叉」。</p>
          ${SVG_KD_ZONE_DIAGRAM}
          <p><strong>2. MACD 趨勢動能：</strong>由快慢指數均線差值（DIF）與訊號線（DEA）組成。中間紅柱變長代表上漲動能增強，紅柱縮短或轉綠柱代表動能降溫或轉弱，適合用來觀察波段大方向而非搶極短線。</p>
        `
      },
      {
        title: '波動區間分析（波動錐）與正規化含息走勢圖（基準 100）怎麼看？',
        keywords: '波動區間 波動錐 標準差 正規化 基準100 含息走勢 雷達圖 籌碼熱區 法人累積 融資券',
        html: `
          <p><strong>1. 波動區間分析（波動錐）：</strong>在總覽 06 面板中，我們用過去 60 天真實波動率算出未來 20 個交易日的 ±1 個標準差（約涵蓋 68% 常態震盪）與 ±2 個標準差（約涵蓋 95% 寬幅震盪）扇形傘。<strong>它幫你評估「這檔股票一個月正常晃動有多大」，絕對不是預測股價會漲到上緣或跌到下緣！</strong></p>
          ${SVG_VOL_CONE_DIAGRAM}
          <p><strong>2. 正規化含息走勢圖（共同基準 = 100）：</strong>在「ETF 比較」與「雙股對比」中，一檔股價 2,000 元、另一檔 45 元沒辦法直接放同一張座標比。所以系統把大家在起點那天都當成 <strong>100 元</strong>，並把配息再投入與分割都還原進去；終點走到 250 就代表含息賺了 +150%，一眼分出高下！</p>
          <p><strong>3. 法人累積、籌碼成本熱區與五維雷達圖：</strong>「法人累積線」看外資與投信是連續買還是逢高賣；「籌碼熱區（Volume Profile）」把價格橫著切十格，哪一格成交量橫條最長，就代表最多人的成本卡在那裡；「雷達圖」越飽滿均衡代表技術、籌碼、基本面、估值與流動性越少短板。</p>
        `
      }
    ]
  },
  {
    secId: 'sec-dict',
    secTitle: '五、名詞白話字典（不用術語嚇人）',
    items: [
      {
        title: '20 個最常看到的台股與 ETF 名詞一句話白話翻譯',
        keywords: '字典 名詞 淨值 折溢價 填息 殖利率 本益比 股價淨值比 最大回撤 XIRR 自由現金流 負債比 千張大戶 融資 VIX 季線',
        html: `
          <div class="grid-2" style="margin-top:8px;">
            <div><strong>• 淨值 (NAV)：</strong>ETF 籃子裡所有股票債券真正值多少錢；「市價」則是市場大家喊價買賣的成交價。</div>
            <div><strong>• 折溢價：</strong>市價比淨值貴太多叫「溢價（買貴了）」；市價比淨值便宜叫「折價」。一般 ±0.5% 內算合理。</div>
            <div><strong>• 含息報酬：</strong>把領到的現金股利再買回去、加上股價漲跌與分割還原算出的「真實總報酬」。</div>
            <div><strong>• 填息：</strong>除息當天股價會扣掉配息金額，之後股價漲回除息前一天收盤價才叫「填息」，沒填息就只是左手換右手。</div>
            <div><strong>• 整年配息殖利率：</strong>過去 12 個月實際配出的現金總和 ÷ 目前股價。高殖利率不等於高總報酬。</div>
            <div><strong>• 本益比 (PE)：</strong>股價 ÷ 每股每年賺的錢(EPS)。20 倍代表若獲利不變約 20 年回本；ETF 是一籃子資產所以無本益比（標「—」）。</div>
            <div><strong>• 股價淨值比 (PB)：</strong>股價 ÷ 公司帳面每股淨資產，常拿來評估景氣循環股或金融股。</div>
            <div><strong>• 季線 (60MA)：</strong>過去 60 個交易日（約一季三個月）的平均收盤價，常被視為中期多空生命線。</div>
            <div><strong>• 最大回撤 (MDD)：</strong>在一段期間內「從最高點跌到最低點」最慘曾經摔掉幾 %，是衡量痛感最重要的風險指標。</div>
            <div><strong>• XIRR 年化報酬：</strong>定期定額每筆錢進場時間不同，XIRR 把每筆錢實際投入的天數都算進去的真實年化複利報酬率。</div>
            <div><strong>• 自由現金流 (FCF)：</strong>本業賺進來的現金扣掉買廠房設備資本支出後，真正能自由運用的現金。</div>
            <div><strong>• 資產負債比：</strong>公司總欠款 ÷ 總資產。一般製造業低於 50% 較穩健（金融業因吸收存款負債比天生破 85% 屬正常）。</div>
            <div><strong>• 三大法人：</strong>市場上的三大機構巨頭——外資（外國機構）、投信（國內基金/ETF公司）、自營商（券商自己的資金）。</div>
            <div><strong>• 集保千張大戶：</strong>持有某檔股票或 ETF 超過 1,000 張（100 萬股）的大股東，每週由集保結算所公布。</div>
            <div><strong>• 融資餘額：</strong>散戶向券商借錢買股票的總借款金額，暴增代表市場散戶槓桿偏熱。</div>
            <div><strong>• VIX 恐慌指數：</strong>衡量美股選擇權避險成本的指標，平時約 12~18，衝破 30 代表全球股市正處於恐慌震盪。</div>
          </div>
        `
      }
    ]
  },
  {
    secId: 'sec-faq',
    secTitle: '六、常見問題（FAQ）',
    items: [
      {
        title: 'Q1：為什麼有些 ETF 的「投信投顧公會年度總費用率」顯示「無資料」？',
        keywords: 'FAQ 常見問題 總費用率 無資料 管理費 經理費',
        html: `<p>因為投信投顧公會的年度總費用率需待完整會計年度結束後統計公布，且免授權公開 API 未直接提供逐檔即時抓取。依據本系統誠實規則，拿不到官方年度總費用率時一律標示「無資料」，並將公開說明書的「經理費（管理費）」與「保管費」分開列出，絕不把管理費冒充為總費用率。</p>`
      },
      {
        title: 'Q2：為什麼 0050 的 5 年含息報酬是正的一百多 %，但現在股價看起來比兩年前低？',
        keywords: 'FAQ 0050 分割 1拆4 含息報酬',
        html: `<p>因為 0050 在 2025 年進行了「1 拆 4」分割（1 張拆成 4 張，每張單價變為四分之一，總價值不變），加上歷年配發了多次現金股利！如果沒做分割與配息還原就會看錯。本系統已自動處理所有分割事件與配息再投入還原，呈現真實正報酬。</p>`
      },
      {
        title: 'Q3：我的「自選股」跟「投資組合」資料存在哪裡？別人看得到嗎？',
        keywords: 'FAQ 隱私 儲存 localStorage 自選股 投資組合',
        html: `<p>完全只儲存在您自己這台電腦或手機瀏覽器的本機儲存空間（localStorage）中，不會傳送到任何外部伺服器，別人看不到，重新打開瀏覽器依然在，您也可以在投資組合頁隨時按「清除全部」一鍵刪除。</p>`
      },
      {
        title: 'Q4：如果遇到冷門個股的基本面財報顯示「無資料」怎麼辦？',
        keywords: 'FAQ FinMind Token 額度 300次 600次 冷門股',
        html: `<p>全市場上市櫃公司的最新月營收、本益比、殖利率與資產負債比已由證交所與櫃買中心開放資料內建；而近 5 年營收成長（CAGR）與現金流量表（自由現金流）在查詢冷門個股時會向 FinMind 查詢（免費未帶 Token 每小時 300 次上限）。您可以在「個股分析 → 12 基本面」底部填入自己免費註冊的 FinMind Token（提升至每小時 600 次）。若該公司掛牌未滿 5 年或財報格式特殊（如金控業無一般自由現金流科目），系統也會誠實標示「無資料」。</p>`
      }
    ]
  }
];

let manualQuery = '';

export function renderManualView(container, navigateFn) {
  const topbar = document.getElementById('global-topbar');
  if (topbar) topbar.classList.remove('hidden');

  const qRaw = manualQuery.trim();
  const qNorm = qRaw.toLowerCase().replace(/\s+/g, '');

  const matchItem = (it) => {
    if (!qNorm) return true;
    const hay = `${it.title} ${it.keywords || ''} ${it.html.replace(/<[^>]+>/g, '')}`.toLowerCase().replace(/\s+/g, '');
    return hay.includes(qNorm);
  };

  let totalMatchedItems = 0;
  const filteredSections = MANUAL_SECTIONS.map(sec => {
    const items = sec.items.filter(matchItem);
    totalMatchedItems += items.length;
    return { ...sec, items };
  }).filter(sec => sec.items.length > 0);

  container.innerHTML = `
    <div class="card" style="background:linear-gradient(135deg,#121a2f,#172544);">
      <div class="card-header">
        <div>
          <h2 class="card-title" style="font-size:20px;">📖 股海萬事通 v1.5.2 白話使用說明書</h2>
          <div class="card-sub">全部用白話講清楚、不講艱深行話嚇人；支援關鍵字即時篩選展開、章節跳轉與圖解教學</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" id="manual-expand-all" class="ghost-btn sm">全部展開</button>
          <button type="button" id="manual-collapse-all" class="ghost-btn sm">全部收合</button>
        </div>
      </div>

      <!-- Search Box -->
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <input type="text" id="manual-search-inp" class="input-ctrl" style="flex:1;min-width:220px;padding:8px 12px;" placeholder="搜尋說明書關鍵字（例如：K 線圖、含息、跌破季線、三大法人、0050、壓力測試）…" value="${esc(manualQuery)}" />
        ${manualQuery ? `<button type="button" id="manual-clear-btn" class="ghost-btn">清除搜尋</button>` : ''}
      </div>

      <!-- Chapter Jump Pills -->
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">
        ${MANUAL_SECTIONS.map(sec => `
          <button type="button" class="ghost-btn sm manual-sec-jump" data-sec="${sec.secId}">${esc(sec.secTitle.split('（')[0])}</button>
        `).join('')}
      </div>

      ${qRaw ? `<div style="margin-top:10px;font-size:12.5px;color:#7dd3fc;">🔍 搜尋「<strong>${esc(qRaw)}</strong>」共找到 <strong>${totalMatchedItems}</strong> 條相關說明（已自動為您展開）：</div>` : ''}
    </div>

    ${filteredSections.length > 0 ? filteredSections.map((sec, sIdx) => `
      <div class="card" id="${sec.secId}">
        <h3 class="card-title" style="margin-bottom:12px;color:#7dd3fc;">${esc(sec.secTitle)}</h3>
        ${sec.items.map((it, iIdx) => {
          const shouldOpen = Boolean(qNorm) || (sIdx === 0 && iIdx === 0) || (sec.secId === 'sec-charts' && iIdx === 0);
          return `
            <details class="manual-item" ${shouldOpen ? 'open' : ''}>
              <summary>
                <span>${esc(it.title)}</span>
                <span style="color:#7dd3fc;font-size:12px;">▼ 展開／收合</span>
              </summary>
              <div class="manual-body">
                ${it.html}
                ${it.jump ? `<div style="margin-top:10px;"><button type="button" class="btn sm manual-jump" data-nav="${esc(it.jump.nav)}" ${it.jump.tab ? `data-tab="${esc(it.jump.tab)}"` : ''}>${esc(it.jump.label)} →</button></div>` : ''}
              </div>
            </details>
          `;
        }).join('')}
      </div>
    `).join('') : `<div class="card" style="text-align:center;color:#94a3b8;padding:28px;">找不到包含「${esc(qRaw)}」的說明段落，請換個關鍵字試試（如：K 線圖、殖利率、季線）。</div>`}
  `;

  const inp = document.getElementById('manual-search-inp');
  inp?.addEventListener('input', () => {
    const pos = inp.selectionStart;
    manualQuery = inp.value;
    renderManualView(container, navigateFn);
    const newInp = document.getElementById('manual-search-inp');
    if (newInp) {
      newInp.focus();
      try { newInp.setSelectionRange(pos, pos); } catch {}
    }
  });

  document.getElementById('manual-clear-btn')?.addEventListener('click', () => {
    manualQuery = '';
    renderManualView(container, navigateFn);
  });

  document.getElementById('manual-expand-all')?.addEventListener('click', () => {
    container.querySelectorAll('details.manual-item').forEach(d => { d.open = true; });
  });

  document.getElementById('manual-collapse-all')?.addEventListener('click', () => {
    container.querySelectorAll('details.manual-item').forEach(d => { d.open = false; });
  });

  container.querySelectorAll('.manual-sec-jump').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.getAttribute('data-sec'));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  container.querySelectorAll('.manual-jump').forEach(btn => {
    btn.addEventListener('click', () => {
      const nav = btn.getAttribute('data-nav');
      const tab = btn.getAttribute('data-tab');
      navigateFn(nav, tab ? { tab } : {});
    });
  });
}
