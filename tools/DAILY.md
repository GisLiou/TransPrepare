# 每日新增單元：作業說明（給排程執行的 Agent）

每天新增**一個單元**：字彙暖身＋兩科「真題型」考試模式，約 40–60 分鐘。推送到 `main` 後，使用者隔天打開 App 就看得到。目標是**盡量接近真實的 IELTS Academic 考試**：題型、指示語、字數限制、陷阱設計都照官方格式。

## 1. 步驟

1. `node tools/validate.js --next`：取得下一個單元的 `n`、`date`、`week`、`band`、`theme`、`plan`、`file`、`minReadingWords`，本週已做過的單元標題、所有用過的單字。
2. **判斷要不要做**：
   - 只有在 `latestDate` 早於 `tomorrow` 時才新增，也就是隨時都比今天多準備一天。
   - 已經有明天的單元：什麼都不做，直接結束（不要 commit）。
   - 前幾次排程失敗、落後好幾天：一次最多補 2 個單元，每個單元都要重新跑 `--next` 取得新的編號和日期。
3. 依第 3 節的格式寫 `units/<file>`：**只寫 `plan` 裡有的科目**（例如 plan 是 v＋w＋s，就只有 words、writing、speaking）。
4. 在 `units/index.json` 的陣列最後加一筆：`{ n, date, week, theme, title, zh, band, file, plan }`，值要和單元檔一致。
5. `node tools/validate.js` 必須顯示 OK。有錯就修，修到通過為止。**驗證沒通過不可以推送。**
6. 依第 4 節自己再檢查一次內容正確性。
7. commit 並推送到 `main`：commit 訊息用 `Add unit <n>: <title> (<date>)`。

不要改 `app.js`、`style.css`、`sw.js` 或其他程式檔；每日作業只動 `units/`。

## 2. 主題、難度、關卡輪替（由 validate.js 計算，不要自己改）

- 單元 1 是範例。單元 2 起每 7 個單元是一週，每週一個主題，依 `tools/topics.json` 的順序循環。同一週的單元圍繞同一主題，但情境、文章、子題每天都不同（看 `unitsThisWeek`）。
- 難度從 **Band 5.0** 開始，每 3 週加 0.5，到 9.0 為止。
- 每週 7 天的 `plan`：

| 週內第幾天 | plan |
|---|---|
| 1 | 字彙＋聽力 Part 1＋閱讀 |
| 2 | 字彙＋寫作 Task 1＋口說 |
| 3 | 字彙＋聽力 Part 2（含地圖題）＋閱讀 |
| 4 | 字彙＋寫作 Task 2＋口說 |
| 5 | 字彙＋聽力 Part 3＋閱讀 |
| 6 | 字彙＋聽力 Part 4＋寫作 Task 1 |
| 7 | 字彙＋寫作 Task 2＋口說 |

- **題目格式一律照真實考試**（長度、題數、題型），Band 只影響語言難度：

| Band | 單字 | 文章／錄音的語言 | 題目設計 |
|---|---|---|---|
| 5.0–5.5 | CEFR B1–B2 | 句子較短、結構直接、資訊明說 | 同義替換以常見字為主；干擾不多 |
| 6.0–6.5 | B2 | 有轉折、讓步、名詞化 | 同義替換更多；聽力有改口、更正 |
| 7.0–7.5 | B2–C1 | 抽象論點、引述研究與不同學者觀點 | NOT GIVEN 要像「看似有提到」；選擇題干擾更接近 |
| 8.0–9.0 | C1–C2 | 論證密度高、隱含態度、學術用語 | 需要推論作者態度；干擾資訊多 |

- 單字不可以和 `usedWords` 重複；本單元的 8 個字盡量出現在當天的文章、逐字稿或範文裡。

## 3. 單元檔格式（units/unit-XXXX.json）

參考 `units/unit-0001.json`（範例，含四科）與 `units/unit-0002.json`（聽力 Part 1＋閱讀）。所有文字都是純文字（App 會跳脫 HTML），**只有** `writing.warmup[].prompt` 可以用 `<b>…</b>` 標出指定字。空格一律寫成 `______`。

```jsonc
{
 "n": 3, "date": "2026-12-03", "week": 1, "band": 5,
 "theme": { "en": "Education", "zh": "教育" },
 "plan": [{ "id": "v" }, { "id": "w", "part": 1 }, { "id": "s" }],   // 照 --next 給的
 "title": "英文單元標題", "zh": "中文單元標題",

 // 字彙（每天都有）：8 個 [單字, 中文, 英文解釋, 搭配詞（含原形）, 例句（含此字）, 可替換的同義說法]
 "words": [["…", "…", "…", "…", "…", "…"]],
 "pron": ["從 words 挑 2 個容易唸錯的字"],
 "pronTips": { "那個字": "中文發音提示：重音位置、易錯音" },

 // 閱讀：一篇文章（等於真實考試的一個 Section），13 題，限時 20 分鐘
 "reading": {
  "title": "文章標題",
  "paras": [["A", "…"], ["B", "…"]],          // 4–8 段，字數至少 minReadingWords、最多 1000
  "glossary": [["專有名詞", "簡短英文解釋"]],      // 選填，真實考試遇到專業術語會附
  "groups": [ /* 題組，見下方；至少 2 種題型，題號從 1 連續到 13 */ ]
 },

 // 聽力：一個 Part，10 題，錄音只播一次
 "listening": {
  "part": 1, "title": "英文情境", "zh": "中文情境",
  "intro": "You will hear …（考試開頭的情境說明）",
  "roles": ["Receptionist", "Caller"],            // Part 1：2 人；Part 2、4：1 人（獨白）；Part 3：2–3 人
  "script": [[0, "台詞"], [1, "台詞"]],            // 逐字稿至少 450 字；角色序號對應 roles
  "groups": [ /* 題組，題號從 1 連續到 10 */ ]
 },

 // 寫作：Task 1（圖表，150 字，20 分鐘）或 Task 2（議論文，250 字，40 分鐘）
 "writing": {
  "task": 1,
  "warmup": [ { "kind": "Rewrite · 句子改寫", "prompt": "Rewrite the sentence using <b>…</b>.", "quote": "原句", "must": ["正規表示式"], "model": "範例（要符合 must）", "tip": "中文說明" } ],   // 2 題，和當天題目相關的句型
  "prompt": "The chart below shows … Summarise the information by selecting and reporting the main features, and make comparisons where relevant.",
  "chart": { "kind": "bar|line|pie|table", "title": "圖表標題", "unit": "% 或單位", "labels": ["x 軸／類別"], "series": [{ "name": "…", "values": [數字] }] },   // 只有 Task 1；series 1–4 組；圓餅圖每組總和 100
  "model": "Band 7+ 範文，段落用 \n\n 分隔（Task 1 至少 150 字、Task 2 至少 250 字）"
 },

 // 口說：照真實流程
 "speaking": {
  "p1": [ { "topic": "your hometown", "qs": ["…", "…", "…"] }, { "topic": "…", "qs": ["…", "…", "…"] } ],
  "cue": { "title": "Describe …", "points": ["3 個提示點"], "end": "and explain …", "followup": "考官的收尾追問" },
  "p3": [["和 Part 2 主題相關的抽象討論題", "參考觀點（英文短句）"]]     // 4 組
 }
}
```

### 題組（groups）

每組：`{ "type", "start"（第一題題號）, "instructions"（照官方指示語寫）, "items": [...] }`，閱讀每題都要有 `why`（中文解析，指出段落與關鍵字／同義替換）；聽力的 `why` 選填，但陷阱題（改口、干擾數字）要寫。

| type | 用在 | 額外欄位 | item 格式 |
|---|---|---|---|
| `tfng` | 閱讀 | — | `{ q, a: "TRUE/FALSE/NOT GIVEN", why }`；4 題以上三種答案都要有 |
| `ynng` | 閱讀（作者觀點） | — | `{ q, a: "YES/NO/NOT GIVEN", why }` |
| `headings` | 閱讀 | `headings: [標題…]`，至少比題數多 2 個干擾 | `{ para: "B", a: "iii", why }`；a 是羅馬數字（i＝第一個標題） |
| `matchinfo` | 閱讀 | — | `{ q: "a description of …", a: "C", why }`；a 是段落代號 |
| `matchfeat` | 閱讀 | `options: [["A","人名或分類"], …]` | `{ q, a: "B", why }` |
| `mcq` | 閱讀、聽力 | — | `{ q, opts: [3–5 個], a: "正確選項原文", why }`；聽力用 3 個選項（A–C） |
| `complete` | 閱讀、聽力 | `limit`（例如 `NO MORE THAN TWO WORDS`、`ONE WORD AND/OR A NUMBER`）、選填 `title`（表格標題） | `{ q: "文字 ______ 文字", a: ["顯示的正解", "其他可接受寫法"], why }`；閱讀的答案必須是文章原字，聽力的答案必須在逐字稿出現 |
| `matching` | 聽力 | `options: [["A","…"], …]`（3 個以上） | `{ q, a: "A" }` |
| `map` | 聽力 Part 2 | `map`（見下） | `{ q: "地點名稱", a: "地圖代號" }` |

地圖（100 × 70 的座標，左上角是 0,0，北方朝上）：

```jsonc
"map": {
 "roads": [[0, 35, 100, 35]],                        // 道路：[x1, y1, x2, y2]
 "places": [{ "name": "Reception", "x": 40, "y": 40, "w": 20, "h": 12 }],   // 已標名稱的地標（至少 2 個）
 "entrance": { "x": 50, "y": 66, "label": "Main entrance" },               // 選填
 "letters": [{ "l": "A", "x": 15, "y": 20 }]          // 待標示位置，代號從 A 依序，至少比題數多 1 個
}
```

逐字稿的方位描述（next to、opposite、on the left as you enter、north of…）必須和座標完全一致，要邊寫邊對照座標檢查。

### 各科的真實格式重點

- **閱讀**：題型依真實考試挑 2–3 種組合，題目順序與文章順序一致（TFNG、填空），配對題則不一定。NOT GIVEN 必須是文章確實沒有說明的事。填空答案直接取自文章且符合字數限制。
- **聽力**：
  - Part 1：日常情境的兩人對話，以表格／筆記填空為主，要有改口或干擾數字（例如先說星期二再改成星期三、會員價與全價）。拼字類答案要在逐字稿中逐字母念出（`W, H, I, T, F, O, R, D`），數字寫成 App 念得清楚的形式（學號 `4 7 2 9 1 6`）。
  - Part 2：一人獨白介紹場地或活動，要有 3–5 題地圖題，其餘用選擇題或配對。
  - Part 3：學生之間或學生與老師的學術討論，以選擇題、配對為主，要考觀點與態度。
  - Part 4：一人學術講座，以筆記填空為主（至少 5 題）。
  - 可接受寫法要列出常見變化：數字與英文（`6`、`six`）、時間（`2 pm`、`2pm`、`14:00`）、日期（`14 March`、`March 14`、`14th March`）、金額（`£5`、`5`、`five pounds`）。
- **寫作**：
  - Task 1 提示語用官方句型（The chart below shows … Summarise the information by selecting and reporting the main features, and make comparisons where relevant.），數據要合理、有明顯趨勢與可比較之處；範文要有 overview。
  - Task 2 題型輪流用：Discuss both views and give your own opinion／To what extent do you agree or disagree?／Advantages and disadvantages／Problem and solution／Two-part question，並加上官方結尾句（Give reasons for your answer and include any relevant examples from your own knowledge or experience.）。
- **口說**：Part 1 是日常、個人的問題；Part 2 題卡固定格式（Describe … You should say: 三點 and explain …）；Part 3 和 Part 2 主題相關但更抽象（社會、比較、未來、原因）。

## 4. 推送前的內容檢查

- 每題答案唯一、正確；選擇題的干擾選項看起來合理但確定錯。
- TFNG／YNNG 的依據都能在文章找到（TRUE／FALSE）或確定文章沒提到（NOT GIVEN），解析指出段落。
- 段落標題配對：每個正解只對應一段，干擾標題不能也適用。
- 聽力答案在逐字稿中的出現順序和題號順序一致，第一次聽就能聽到。
- 地圖題：逐字稿的方位和座標一致。
- 圖表數據和範文描述的數字一致。
- 英文用英式拼法（colour、programme、organise），文法正確；中文用台灣繁體中文。
- 內容中立，不碰爭議政治立場，不提真實人名（虛構人名可以）。
