# IELTS Climb（TransPrepare）：專案交接說明

> 先讀這份文件，再動手。專案擁有者叫 Gis，用繁體中文溝通。
> 回覆格式依使用者偏好：【結論】／【依據】／【不確定之處】，精簡、可驗證，沒把握就說「無法確認」。

## 1. 專案目的

- 雅思（IELTS Academic）學習 PWA，只給 Gis 自己用，主要在 **Android 手機的 Chrome** 上使用。
- 構想來自 Gis 先前的 LearnChinese（GitHub GisLiou/LearnChinese），但程式碼是重新寫的。
- 學習者程度：多益約 655，目標雅思 Band 6.5（可在設定調整）。
- 介面以**英文為主、中文小字輔助**（`.zh`）。
- 吉祥物：**新角色，尚未定案**。目前 `index.html` 的 `#mascotT` 是暫定的貓頭鷹 Pip，定案後替換。

## 2. 部署與工作方式

- GitHub repo：GisLiou/TransPrepare，用 GitHub Pages 發佈（麥克風與 Service Worker 都需要 https）。
- **每日排程**：每天自動新增一個單元並直接推送到 `main`（使用者要求）。作業規則在 `tools/DAILY.md`，只動 `units/`。
- 其他程式修改：Agent 寫好並說明後再推送；使用者也可能自己用 PowerShell 操作 git，推送前先 pull。
- 不要在對話裡要求或貼出 API 金鑰。Gemini 金鑰由使用者在 App 的 Me 頁輸入，只存在手機瀏覽器的 localStorage。
- 發佈前：任何會改變行為的修改都要同時提高 `sw.js` 的 `CACHE` 與 `app.js` 的 `VERSION`（目前 `ielts-climb-v5`／`v5`）。已安裝的 App 回到前景時會檢查 sw.js，新版接手後自動重新載入；Me 頁最下方顯示版本號。

## 3. 檔案結構

| 檔案 | 用途 |
|---|---|
| `index.html` | 外框：底部分頁列、吉祥物範本，載入 `style.css`、`app.js` |
| `app.js` | 整個 App（不用框架的 SPA）：讀單元資料、畫面、題型、語音、Gemini |
| `style.css` | 樣式；深色／淺色用 `light-dark()`，`data-theme` 強制指定 |
| `sw.js` | 離線快取，只處理同網域 GET；所有檔案先走網路、離線才用快取；外部請求（Gemini）直接走網路 |
| `units/index.json` | 所有單元的清單（n、date、week、theme、title、zh、band、file、plan）；日期到了 App 才顯示 |
| `units/unit-XXXX.json` | 單元內容（格式見 `tools/DAILY.md`）；單元 1 是範例 |
| `tools/validate.js` | 單元資料檢查（格式、題數、字數、答案是否出現在原文）；`--next` 算出下一個單元的編號、日期、主題、難度、關卡安排 |
| `tools/DAILY.md`、`tools/topics.json` | 每日新增單元的作業說明、每週主題順序 |
| `manifest.webmanifest`、`icon-*.png`、`apple-touch-icon.png` | PWA 安裝資訊與圖示 |

## 4. app.js 重點

- **資料**：localStorage `ielts-climb-v2`：done（已過關卡，鍵＝單元編號＋關卡代號，例如 `12r`）、scores（考試模式成績，同樣的鍵）、srs（間隔複習，每個字存 info 以便複習時不用載入單元）、xpDay、xp、streak、last、shift（測試用時間快轉天數）、target、theme、sound、vib、essays（作文草稿，鍵＝單元編號＋w）、key、model。
- **單元**：`loadIndex()` 啟動時讀清單，`available()`＝日期不晚於今天的單元；`loadUnit(n)` 第一次開關卡時才下載單元檔。每個單元的關卡由 `plan` 決定，`lessonsOf(u)` 轉成畫面用的關卡清單（v＝字彙；r／l／w／s＝真題型，l、w 帶 part）。每週 7 天的輪替定義在 `tools/validate.js` 的 `PLAN`。
- **流程**：Today（今天的單元＋到期複習最多 4 題；今天的做完了就接著補最舊的未完成單元）、Path（繼續上課、搜尋、全部／未完成／已完成篩選、依週收合、單元列點開才顯示 5 關；單元內關卡依序解鎖，單元之間可自由補做）、Review（間隔複習 1→3→7→14→30 天，答錯回第一級，一次最多 20 字）、Me（設定、Gemini、測試工具）。
- **字彙關（練習模式）**：`start()` → `render()` → `submit()` → 底部結果面板 → `next()` → `finish()` 總結頁，每題立刻看答案。題型 `T`：cards（單字卡）、pron（發音，語音辨識比對）、mcq（同義替換、搭配詞，可看提示）、spell。
- **真題型（考試模式）**：`examStart()` 依科目進 `readingExam`／`listeningExam`／`writingExam`／`speakingExam`。限時、沒有提示，交卷時提醒空白題，交卷後一次顯示分數、40 題制換算的預估 Band（`BAND_R`、`BAND_L`）與每題解析。
  - 閱讀：上方文章（可拖曳調整高度、點句子反白）、下方整份答案卷。聽力：錄音只播一次，交卷後才顯示逐字稿。兩者的題組由 `groupsHTML()` 畫出，支援 tfng、ynng、headings、matchinfo、matchfeat、mcq、complete、matching、map（`mapSVG()`）。
  - 寫作：暖身改寫（不計分）＋正式題目，Task 1 用 `chartHTML()` 畫 bar／line／pie／table；交卷後顯示範文，有金鑰時送 Gemini 批改。
  - 口說：照真實流程一題一畫面（Part 1 兩個主題各 3 題 → Part 2 準備 1 分鐘、說 2 分鐘、追問 → Part 3 四題），考官題目用語音唸出；錄音回饋存在 `sink`，全部說完才在 `speakingResults()` 顯示。
- `L.cleanups` 存放離開題目時要停止的計時器、錄音。手機返回鍵在關卡中會跳出「是否離開」。
- **語音**：
  - 播放：`speechSynthesis`，優先英式語音，對話兩個角色用不同聲音。
  - 回答：`voiceMode()`：有金鑰＝`ai`（MediaRecorder 錄音 → Gemini `generateContent` 附音訊，回傳 JSON 評分）；沒金鑰＝`sr`（Web Speech API 轉文字＋字數、語速、贅詞統計）。兩者不同時開，避免 Android 上麥克風互搶。
  - 發音題固定用 Web Speech API。
- **Gemini**：REST `v1beta/models/{model}:generateContent`，header `x-goog-api-key`，`responseMimeType: application/json`。預設模型 `gemini-3.5-flash`；Me 頁的 Load 會呼叫 models.list 讓使用者挑。提示詞在 `speakPrompt`、`writePrompt`，畫面在 `renderAI`。

## 5. 目前狀態與待辦

- 單元 1「Cities & Climate」是範例（四科都有，題數較少）。單元 2 起每天一個：字彙＋兩科真題型，每週一個主題（`tools/topics.json`），難度從 Band 5.0 起每 3 週加 0.5，最高 9.0。題目長度、題數、題型一律照真實 IELTS Academic。
- 待決定：正式吉祥物、聽力是否改用 Gemini 預錄音檔（音質較好）。
