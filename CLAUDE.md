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
- git 由使用者自己操作，Agent 只寫好檔案，再把 git 指令交給使用者。
- 不要在對話裡要求或貼出 API 金鑰。Gemini 金鑰由使用者在 App 的 Me 頁輸入，只存在手機瀏覽器的 localStorage。
- 發佈前：任何會改變行為的修改都要提高 `sw.js` 的 `CACHE` 版本號（目前 `ielts-climb-v1`）。

## 3. 檔案結構

| 檔案 | 用途 |
|---|---|
| `index.html` | 外框：底部分頁列、吉祥物範本，載入 `style.css`、`app.js` |
| `app.js` | 整個 App（不用框架的 SPA）：課程內容、畫面、題型、語音、Gemini |
| `style.css` | 樣式；深色／淺色用 `light-dark()`，`data-theme` 強制指定 |
| `sw.js` | 離線快取，只處理同網域 GET，外部請求（Gemini）直接走網路 |
| `manifest.webmanifest`、`icon-*.png`、`apple-touch-icon.png` | PWA 安裝資訊與圖示 |

## 4. app.js 重點

- **資料**：localStorage `ielts-climb-v2`：done（已過關卡）、srs（間隔複習）、xpDay、xp、streak、last、shift（測試用時間快轉天數）、target、theme、sound、vib、essay（作文草稿）、key、model。
- **流程**：Today（今日混合課＝到期複習最多 4 題＋下一個未過關卡，另可自選科目）、Path（單元地圖，關卡依序解鎖）、Review（間隔複習 1→3→7→14→30 天，答錯回第一級）、Me（設定、Gemini、測試工具）。
- **關卡播放器**：`start()` → `render()` → `submit()` → 底部結果面板 → `next()` → `finish()` 總結頁。題型的 `grade()` 可以回傳 Promise（AI 批改時）。`L.cleanups` 存放離開題目時要停止的計時器、錄音。手機返回鍵在關卡中會跳出「是否離開」。
- **題型 `T`**：cards（單字卡）、pron（發音，語音辨識比對）、mcq、spell、tfng、para（閱讀，上下分割可拖曳）、form（聽力表格填空，只能播一次）、rewrite、thesis、essay、say（Part 1 錄音）、cue（Part 2 準備→錄音）、self、p3。
- **語音**：
  - 播放：`speechSynthesis`，優先英式語音，對話兩個角色用不同聲音。
  - 回答：`voiceMode()`：有金鑰＝`ai`（MediaRecorder 錄音 → Gemini `generateContent` 附音訊，回傳 JSON 評分）；沒金鑰＝`sr`（Web Speech API 轉文字＋字數、語速、贅詞統計）。兩者不同時開，避免 Android 上麥克風互搶。
  - 發音題固定用 Web Speech API。
- **Gemini**：REST `v1beta/models/{model}:generateContent`，header `x-goog-api-key`，`responseMimeType: application/json`。預設模型 `gemini-3.5-flash`；Me 頁的 Load 會呼叫 models.list 讓使用者挑。提示詞在 `speakPrompt`、`writePrompt`，畫面在 `renderAI`。

## 5. 目前狀態與待辦

- 單元 1「Cities & Climate」五關完成；單元 2 只有占位。
- 待決定：正式吉祥物、更多單元、聽力是否改用 Gemini 預錄音檔（音質較好）。
