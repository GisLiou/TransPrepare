/* IELTS Climb：雅思學習 PWA（不用框架的 SPA，包在一個區塊裡）
   畫面：Today／Path／Review／Me 四個分頁；關卡以全螢幕覆蓋，一題一畫面。
   課程：units/index.json 列出每天的單元，日期到了才顯示；單元內容在 units/unit-XXXX.json。
   資料：localStorage 'ielts-climb-v2'（進度、間隔複習、XP、作文草稿、設定、Gemini 金鑰）。
   語音：播放用裝置內建語音；回答錄音時，有 Gemini 金鑰就錄音送 Gemini 評分，沒有金鑰就用 Web Speech API 轉文字。 */
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app'), scr = $('#scr');
const KEY = 'ielts-climb-v2';
const DEFAULTS = { done: {}, srs: {}, xpDay: {}, xp: 0, streak: 0, last: '', shift: 0, target: '6.5', theme: 'auto', sound: true, vib: true, essays: {}, key: '', model: 'gemini-3.5-flash' };
let S = {};
try { S = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { }
S = Object.assign({}, DEFAULTS, S);
if (S.essay) { S.essays[1] = S.essays[1] || S.essay; delete S.essay; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } };
const DAY = 864e5, now = () => Date.now() + S.shift * DAY;
const dkey = t => { const d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
const fmt = s => Math.floor(s / 60) + ':' + String(Math.max(s, 0) % 60).padStart(2, '0');
const applyTheme = () => { if (S.theme === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = S.theme; };
applyTheme();
const mascot = () => $('#mascotT').innerHTML;
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2400); };
const shuffle = a => a.map(x => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map(x => x[1]);
const pick = a => a[Math.floor(Math.random() * a.length)];

const VERSION = 'v5';   // 和 sw.js 的 CACHE 版本號一起提高，顯示在 Me 頁
// 自動更新：每次回到 App 都檢查 sw.js 有沒有新版；新版接手後重新載入一次（關卡進行中先不重載，避免中斷）
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  let reloadPending = false;
  navigator.serviceWorker.register('sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => { }); });
  }).catch(() => { });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;   // 第一次安裝不用重載
    if (L) { reloadPending = true; return; }
    location.reload();
  });
  window.addEventListener('lesson-closed', () => { if (reloadPending) location.reload(); });
}

// ---------- 音效與震動 ----------
let ac = null;
function tone(fs, dur = .1, type = 'sine') {
  if (!S.sound) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    let t = ac.currentTime;
    fs.forEach(f => { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur); t += dur * .8; });
  } catch (e) { }
}
const buzz = p => { if (S.vib && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { } };
const sfx = { ok: () => { tone([660, 880]); buzz(20); }, bad: () => { tone([220, 180], .15, 'triangle'); buzz([40, 40, 40]); }, win: () => { tone([523, 659, 784, 1046], .12); buzz([20, 30, 20]); }, tap: () => tone([440], .04) };

// ---------- 播放：裝置內建語音 ----------
const tts = 'speechSynthesis' in window;
let voices = [];
const loadVoices = () => { if (tts) voices = speechSynthesis.getVoices(); };
loadVoices(); if (tts) speechSynthesis.onvoiceschanged = loadVoices;
// 優先用英式語音；有兩個以上時，對話的兩個角色用不同聲音
const pickVoice = i => { const gb = voices.filter(v => /en-GB/i.test(v.lang)), en = voices.filter(v => /^en/i.test(v.lang)); const list = gb.length > 1 ? gb : (en.length ? en : gb); return list.length ? list[i % list.length] : null; };
const stopTTS = () => { if (tts) speechSynthesis.cancel(); };
function say(text, { v = 0, rate = 1, onend } = {}) {
  if (!tts) { toast('No speech voice on this device · 裝置沒有英文語音'); return false; }
  const u = new SpeechSynthesisUtterance(text), vo = pickVoice(v);
  if (vo) u.voice = vo;
  u.lang = vo ? vo.lang : 'en-GB'; u.rate = rate; u.pitch = v ? 1.15 : .95;
  if (onend) u.onend = onend;
  speechSynthesis.speak(u);
  return true;
}

// ---------- 回答：語音辨識、錄音、Gemini ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const voiceMode = () => S.key ? 'ai' : SR ? 'sr' : 'none';
const micSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

// Web Speech API：continuous 時，Android 在停頓後會自己結束，所以結束後自動重開，直到呼叫 stop()
function listen({ continuous = false, onText, onEnd } = {}) {
  const r = new SR();
  r.lang = 'en-GB'; r.interimResults = true; r.continuous = continuous; r.maxAlternatives = 1;
  let final = '', interim = '', stopped = false, ended = false, resolver = null, failed = '';
  r.onresult = e => {
    interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) final += t + ' '; else interim += t; }
    onText && onText((final + interim).trim());
  };
  r.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') { failed = e.error; stopped = true; } };
  r.onend = () => {
    if (continuous && !stopped) { try { r.start(); return; } catch (e) { } }
    ended = true;
    const text = (final + interim).trim();
    if (resolver) resolver(text);
    onEnd && onEnd(text, failed);
  };
  r.start();
  return { stop: () => new Promise(res => { stopped = true; if (ended) { res((final + interim).trim()); return; } resolver = res; try { r.stop(); } catch (e) { res((final + interim).trim()); } }) };
}

async function recorder() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
  const chunks = [];
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  mr.start();
  const release = () => stream.getTracks().forEach(t => t.stop());
  return {
    stop: () => new Promise(res => { mr.onstop = () => { release(); res(new Blob(chunks, { type: (mr.mimeType || 'audio/webm').split(';')[0] })); }; mr.stop(); }),
    cancel: () => { try { mr.stop(); } catch (e) { } release(); }
  };
}

const b64 = blob => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });

async function gemini(parts, json = true) {
  if (!S.key) throw new Error('請先在 Me 頁設定 Gemini API 金鑰');
  const model = S.model.replace(/^models\//, '');
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.key },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: json ? { responseMimeType: 'application/json', temperature: .3 } : { temperature: .3 } })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
  const text = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  if (!json) return text;
  try { return JSON.parse(text.replace(/^\s*```(json)?/, '').replace(/```\s*$/, '')); }
  catch (e) { throw new Error('Gemini 回傳的格式無法解析'); }
}

const LEARNER = () => `The learner is a Taiwanese adult (TOEIC about 655) aiming for IELTS band ${S.target}.`;
const speakPrompt = (task, secs, transcript) => `You are a strict, experienced IELTS Speaking examiner. ${LEARNER()}
Task: ${task}
${transcript == null ? `The candidate's spoken answer (${Math.round(secs)} seconds) is in the attached audio. Transcribe it faithfully, including hesitations.` : `Only a speech-recognition transcript is available (pronunciation cannot be judged, set it to null): """${transcript}"""`}
Return JSON only:
{"transcript": string,
 "bands": {"fluency": number, "lexical": number, "grammar": number, "pronunciation": number|null, "overall": number},
 "summary_zh": "2 sentences in Traditional Chinese (Taiwan)",
 "strengths": [up to 2 short English points],
 "fixes": [up to 4 {"said": exact phrase from the answer, "better": improved version, "why_zh": short reason in Traditional Chinese}],
 "pronunciation_zh": [up to 3 short notes in Traditional Chinese about specific words or sounds],
 "upgrade": [up to 3 natural higher-band phrases the candidate could have used]}
Bands use 0.5 steps and must be realistic estimates, not encouragement.`;
const writePrompt = (task, text) => `You are a strict, experienced IELTS Writing examiner. ${LEARNER()}
Task: ${task}
Candidate's text: """${text}"""
Return JSON only:
{"bands": {"task_response": number, "coherence": number, "lexical": number, "grammar": number, "overall": number},
 "summary_zh": "2 sentences in Traditional Chinese (Taiwan)",
 "strengths": [up to 2 short English points],
 "fixes": [up to 5 {"said": exact phrase from the text, "better": improved version, "why_zh": short reason in Traditional Chinese}],
 "upgrade": [up to 3 higher-band phrases relevant to this task]}
Bands use 0.5 steps and must be realistic estimates. If the text is only an introduction, judge it as an introduction and say so in summary_zh.`;

const BAND_LABEL = { fluency: 'Fluency & Coherence', lexical: 'Lexical Resource', grammar: 'Grammar', pronunciation: 'Pronunciation', task_response: 'Task Response', coherence: 'Coherence & Cohesion', overall: 'Overall (estimate)' };
function renderAI(j) {
  const bands = Object.entries(j.bands || {}).filter(([, v]) => typeof v === 'number');
  const list = (title, arr, f) => Array.isArray(arr) && arr.length ? `<h4>${title}</h4>${arr.map(f).join('')}` : '';
  return `<div class="ai">
   ${bands.length ? `<h4>Band estimate · 預估分數</h4>${bands.map(([k, v]) => `<div class="bandrow"><span>${esc(BAND_LABEL[k] || k)}</span><i><b style="width:${Math.min(100, v / 9 * 100)}%"></b></i><span>${esc(v)}</span></div>`).join('')}` : ''}
   ${j.summary_zh ? `<p style="margin:10px 0 0">${esc(j.summary_zh)}</p>` : ''}
   ${j.transcript ? `<details><summary class="hint">Transcript · 逐字稿</summary><p class="hint">${esc(j.transcript)}</p></details>` : ''}
   ${list('Strengths · 做得好', j.strengths, s => `<div class="hint">✓ ${esc(s)}</div>`)}
   ${list('Fixes · 這樣改更好', j.fixes, f => `<div class="fix"><del>${esc(f.said || f.original)}</del><br><ins>${esc(f.better)}</ins><div class="hint">${esc(f.why_zh)}</div></div>`)}
   ${list('Pronunciation · 發音', j.pronunciation_zh, s => `<div class="hint">• ${esc(s)}</div>`)}
   ${list('Upgrade · 進階說法', j.upgrade, s => `<span class="pill">${esc(s)}</span>`)}
   <p class="zh" style="margin-top:10px">AI 預估分數僅供參考，不等於正式考試分數。</p></div>`;
}
function localStats(text, secs) {
  const words = text.toLowerCase().match(/[a-z']+/g) || [];
  const fillers = (text.toLowerCase().match(/\b(um+|uh+|er+|erm|you know|i mean)\b/g) || []).length;
  const wpm = secs > 3 ? Math.round(words.length / secs * 60) : 0;
  return `<div class="ai"><h4>Transcript · 語音辨識結果</h4><p style="margin:0;font-family:Literata,Georgia,serif">${esc(text) || '<span class="err">沒有聽到內容，請靠近一點再試一次。</span>'}</p>
   <div class="stats"><div><b>${words.length}</b>words<span class="zh">字數</span></div><div><b>${wpm}</b>words/min<span class="zh">語速（自然約 120–160）</span></div><div><b>${words.length ? Math.round(new Set(words).size / words.length * 100) : 0}%</b>variety<span class="zh">用字多樣度</span></div></div>
   ${fillers ? `<p class="hint">Fillers · 贅詞 ${fillers} 次</p>` : ''}
   <p class="zh" style="margin-top:8px">在 Me 頁設定 Gemini 金鑰，就能得到發音、文法、用字的評分與修改建議。</p></div>`;
}

// 錄音元件：口說各題共用。mode 'ai'＝錄音送 Gemini；'sr'＝語音辨識轉文字
// sink（Map）：考試模式用，回饋不當場顯示，存進 sink，全部說完再一起看；同一題重錄會覆蓋
function micWidget(host, { task, maxSec = 60, onDone, sink }) {
  const mode = voiceMode();
  host.insertAdjacentHTML('beforeend', `<div class="micw"><button class="mic" aria-label="Record">${micSvg}</button><div class="mstat"></div><div class="live"></div><div class="fbk"></div></div>`);
  const w = host.lastElementChild, btn = $('.mic', w), st = $('.mstat', w), live = $('.live', w), fb = $('.fbk', w);
  const idle = again => { st.innerHTML = `${again ? 'Tap to try again' : 'Tap to answer'}<span class="zh">${again ? '再錄一次' : '點麥克風開始回答'}${mode === 'ai' ? '（Gemini 評分）' : '（語音辨識，未設定 Gemini 金鑰）'}</span>`; };
  if (mode === 'none') { btn.disabled = true; st.innerHTML = 'Voice answers unavailable<span class="zh">這個瀏覽器不支援語音辨識。請在 Me 頁設定 Gemini 金鑰，或改用 Android Chrome。</span>'; return; }
  idle(false);
  let state = 'idle', rec = null, sr = null, t0 = 0, iv = null;
  const cleanup = () => { clearInterval(iv); if (rec) rec.cancel(); if (sr) sr.stop(); rec = sr = null; };
  L.cleanups.push(cleanup);
  async function begin() {
    stopTTS(); fb.innerHTML = ''; live.textContent = '';
    if (mode === 'ai') {
      try { rec = await recorder(); }
      catch (e) { st.innerHTML = '<span class="err">Microphone blocked · 麥克風權限被拒，請到瀏覽器網站設定開啟</span>'; return; }
    } else {
      try { sr = listen({ continuous: true, onText: t => { live.textContent = t; } }); }
      catch (e) { st.innerHTML = '<span class="err">語音辨識無法啟動</span>'; return; }
    }
    state = 'rec'; btn.classList.add('on'); t0 = Date.now(); buzz(15);
    iv = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); st.innerHTML = `Recording ${fmt(s)} / ${fmt(maxSec)}<span class="zh">再點一次結束</span>`; if (s >= maxSec) end(); }, 250);
  }
  async function end() {
    if (state !== 'rec') return;
    state = 'busy'; clearInterval(iv); btn.classList.remove('on'); btn.disabled = true; buzz(15);
    const secs = (Date.now() - t0) / 1000;
    if (mode === 'ai') {
      const blob = await rec.stop(); rec = null;
      const audio = `<audio controls src="${URL.createObjectURL(blob)}"></audio>`;
      const p = b64(blob).then(data => gemini([{ text: speakPrompt(task, secs) }, { inline_data: { mime_type: blob.type || 'audio/webm', data } }]))
        .then(j => ({ j, html: renderAI(j) }), e => ({ html: `<p class="err">AI feedback failed · ${esc(e.message)}</p>` }));
      if (sink) { sink.set(task, { audio, p }); fb.innerHTML = audio + '<p class="hint">Recorded ✓<span class="zh">錄好了，全部說完後一起看回饋</span></p>'; }
      else { st.innerHTML = 'Analysing…<span class="zh">Gemini 分析中，約 5–20 秒</span>'; fb.innerHTML = audio; fb.innerHTML = audio + (await p).html; }
    } else {
      const text = await sr.stop(); sr = null;
      live.textContent = '';
      if (sink) { sink.set(task, { p: Promise.resolve({ html: localStats(text, secs) }) }); fb.innerHTML = `<p class="hint">Recorded ✓ “${esc(text.slice(0, 80))}${text.length > 80 ? '…' : ''}”</p>`; }
      else fb.innerHTML = localStats(text, secs);
    }
    state = 'done'; btn.disabled = false; idle(true); onDone && onDone();
  }
  btn.onclick = () => { if (state === 'rec') end(); else if (state !== 'busy') begin(); };
}

// ---------- 課程資料：units/index.json 列出所有單元，單元內容在 units/unit-XXXX.json（格式見 tools/DAILY.md） ----------
let INDEX = [];
const UNITS = {};
const todayIso = () => { const d = new Date(now()); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
// 已上架＝日期不晚於今天，新的在前
const available = () => INDEX.filter(u => u.date <= todayIso()).sort((a, b) => b.n - a.n);
async function loadIndex() { const r = await fetch('units/index.json', { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); INDEX = await r.json(); }
async function loadUnit(n) {
  if (UNITS[n]) return UNITS[n];
  const meta = INDEX.find(u => u.n === n);
  const r = await fetch('units/' + meta.file); if (!r.ok) throw new Error('HTTP ' + r.status);
  return (UNITS[n] = await r.json());
}
const others = (W, i, k) => shuffle(W.filter((_, j) => j !== i)).slice(0, 3).map(x => x[k]);
const spellQ = (x, kind) => ({ t: 'spell', kind, prompt: esc(x[2]), zh: esc(x[1]), a: x[0], hint: x[0][0] + ' _'.repeat(x[0].length - 1), why: esc(x[4]), word: x[0], info: x });
function vocabQs(U) {
  const W = U.words, q = [{ t: 'cards' }, ...U.pron.map(w => ({ t: 'pron', word: w, info: W.find(x => x[0] === w) }))];
  W.forEach((w, i) => {
    if (i % 3 === 0) q.push({ t: 'mcq', kind: 'Paraphrase · 同義替換', prompt: 'Which phrase could replace the word in bold?', quote: esc(w[4]).replace(new RegExp(w[0].slice(0, -1) + '\\w*', 'i'), m => '<b>' + m + '</b>'), opts: shuffle([w[5], ...others(W, i, 5)]), a: w[5], why: `<b>${esc(w[0])}</b> ≈ ${esc(w[5])}。雅思閱讀和聽力常把原文換成同義說法。`, word: w[0], info: w });
    else if (i % 3 === 1) q.push({ t: 'mcq', kind: 'Collocation · 搭配詞', prompt: 'Which word completes the sentence?<span class="zh">選出最自然的搭配</span>', quote: esc(w[4]).replace(new RegExp(w[0].slice(0, -1) + '\\w*', 'i'), '_____'), hint: `${esc(w[1])} · ${esc(w[2])}`, opts: shuffle([w[0], ...others(W, i, 0)]), a: w[0], why: `常見搭配：<b>${esc(w[3])}</b>`, word: w[0], info: w });
    else q.push(spellQ(w, 'Spelling · 拼字'));
  });
  return q;
}
// 每個單元的關卡由 index.json 的 plan 決定：v＝字彙（每題立刻看答案）；r／l／w／s＝真題型考試模式
const SK = {
  v: { name: 'Vocabulary', zh: '學術字彙＋發音', ic: 'Aa', short: 'Vocab', min: 8 },
  r: { name: 'Reading', zh: '閱讀 1 篇 · 13 題 · 20 分鐘', ic: 'R', short: 'Read', min: 20 },
  l: { name: 'Listening', zh: '聽力', ic: 'L', short: 'Listen', min: 10 },
  w: { name: 'Writing', zh: '寫作', ic: 'W', short: 'Write', min: 20 },
  s: { name: 'Speaking', zh: '口說 Part 1–3 · 約 13 分鐘', ic: 'S', short: 'Speak', min: 13 }};
const L_PART = ['', '表格填空', '含地圖題', '學術討論', '講座'];
const lessonsOf = u => (u.plan || []).map(p => {
  const b = SK[p.id];
  if (p.id === 'l') return { ...b, id: 'l', part: p.part, name: `Listening · Part ${p.part}`, short: 'P' + p.part, zh: `聽力 ${L_PART[p.part]} · 10 題` };
  if (p.id === 'w') return { ...b, id: 'w', part: p.part, name: `Writing · Task ${p.part}`, short: 'Task ' + p.part, zh: p.part === 1 ? '圖表描述 · 150 字 · 20 分鐘' : '議論文 · 250 字 · 40 分鐘', min: p.part === 1 ? 20 : 40 };
  return { ...b, id: p.id };
});
// 進度鍵：單元編號＋關卡代號，例如 '12r'。舊版只有單元 1 時存成 'v'、'r'…，載入時轉成 '1v'…
['v', 'r', 'l', 'w', 's'].forEach(id => { if (S.done[id]) { S.done['1' + id] = true; delete S.done[id]; } });
const isDone = (u, i) => !!S.done[u.n + lessonsOf(u)[i].id];
const unlocked = (u, i) => i === 0 || isDone(u, i - 1);
const unitDone = u => lessonsOf(u).every((_, i) => isDone(u, i));
// 今日課：今天（最新）單元的下一關；今天的做完了，就從最舊的未完成單元補做
function nextLesson() {
  const av = available();
  const pickIn = u => { const i = lessonsOf(u).findIndex((_, k) => !isDone(u, k)); return i < 0 ? null : { u, i }; };
  if (!av.length) return null;
  return pickIn(av[0]) || [...av].reverse().map(pickIn).find(Boolean) || null;
}

// ---------- 間隔複習：答對升一級（1→3→7→14→30 天），答錯回到第一級 ----------
// 每個字存一份 info（[單字, 中文, 解釋, 搭配, 例句, 同義]），複習時不用載入原本的單元
const BOX = [1, 3, 7, 14, 30];
function srsMark(w, ok, info) { const c = S.srs[w] || { box: -1, due: 0 }; c.box = ok ? Math.min(c.box + 1, BOX.length - 1) : 0; c.due = now() + BOX[c.box] * DAY; if (info) c.info = info; S.srs[w] = c; }
const dueWords = () => Object.keys(S.srs).filter(w => S.srs[w].due <= now() && S.srs[w].info);
function reviewQs(list) {
  const pool = Object.values(S.srs).map(c => c.info).filter(Boolean);
  return list.map((w, n) => {
    const x = S.srs[w].info, wrong = shuffle(pool.filter(y => y[0] !== w)).slice(0, 3).map(y => y[0]);
    return n % 2 || wrong.length < 3 ? spellQ(x, 'Review · 複習拼字') : { t: 'mcq', kind: 'Review · 複習', prompt: `Which word means “${esc(x[2])}”?`, opts: shuffle([x[0], ...wrong]), a: x[0], why: esc(x[4]), word: x[0], info: x };
  });
}

// ---------- XP 與連續天數 ----------
const GOAL = 50;
function addXp(n) {
  const k = dkey(now());
  S.xpDay[k] = (S.xpDay[k] || 0) + n; S.xp += n;
  if (S.last !== k) { S.streak = S.last === dkey(now() - DAY) ? S.streak + 1 : 1; S.last = k; }
  save();
}
const streakNow = () => S.last === dkey(now()) || S.last === dkey(now() - DAY) ? S.streak : 0;

// ---------- 分頁 ----------
let tab = 'today';
$$('#tabs button').forEach(b => b.onclick = () => { sfx.tap(); go(b.dataset.t); });
function go(t) { tab = t; $$('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t)); ({ today, path, review, me })[t](); scr.scrollTop = 0; updBadge(); }
function updBadge() { const n = dueWords().length; $('#dueB').innerHTML = n ? `<span class="badge">${n}</span>` : ''; }

function ring(v) {
  const r = 26, c = 2 * Math.PI * r, p = Math.min(v / GOAL, 1);
  return `<svg class="ring" width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--soft)" stroke-width="7"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--acc)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-weight="800" font-size="15" fill="currentColor">${Math.round(p * 100)}%</text></svg>`;
}
function today() {
  const xp = S.xpDay[dkey(now())] || 0, nx = nextLesson(), due = dueWords().length, st = streakNow(), h = new Date(now()).getHours();
  const cur = available()[0];
  const msg = !cur ? ['No lesson yet — check back tomorrow.', '還沒有課程，明天再來看看。'] : xp >= GOAL ? ['Goal smashed! Keep the streak going.', '今天目標達成！'] : due ? [`${due} words are waiting for review.`, '有字該複習了，先熱身一下。'] : ['A new unit is waiting for you.', '今天的新單元已經上架了。'];
  const catchUp = nx && cur && nx.u.n !== cur.n, nl = nx && lessonsOf(nx.u)[nx.i], warm = nl && nl.id === 'v' && due;
  scr.innerHTML = `<h1>Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}</h1><span class="zh">目標 Band ${esc(S.target)}${cur ? ` · 今天：Unit ${cur.n} · Band ${cur.band.toFixed(1)} 難度` : ''}</span>
  <div class="hero">${mascot()}<div class="bubble">${msg[0]}<span class="zh">${msg[1]}</span></div></div>
  <div class="chips"><div class="chip"><b>🔥 ${st}</b><small>day streak · 連續天數</small></div><div class="chip"><b>${S.xp}</b><small>total XP · 總經驗</small></div></div>
  <div class="card" style="display:flex;gap:14px;align-items:center">${ring(xp)}<div><h2>Daily goal</h2><span class="zh">今日目標 ${xp} / ${GOAL} XP</span></div></div>
  ${cur ? `<p class="sect">TODAY · UNIT ${cur.n} · ${esc(cur.theme.en.toUpperCase())}</p>
  <button class="big" id="dGo"><span class="ic">▶</span><span><b>${nx ? (catchUp ? `Catch up: Unit ${nx.u.n}` : 'Continue today’s unit') : 'All units complete!'}</b><span class="zh">${nx ? (warm ? `熱身複習 ${Math.min(due, 4)} 題 → ` : '') + `Unit ${nx.u.n} · ${nl.name} · ${nl.zh}${catchUp ? '（今天的單元已完成，補做舊單元）' : ''}` : '目前上架的單元都完成了，可以去複習'}</span></span></button>
  <p class="sect">${esc(cur.title)} · ${esc(cur.zh)}</p>
  ${lessonsOf(cur).map((l, i) => `<button class="big alt" data-l="${i}"><span class="ic">${isDone(cur, i) ? '✓' : unlocked(cur, i) ? l.ic : '🔒'}</span><span><b>${l.name}</b><span class="zh">${l.zh} · 約 ${l.min} 分鐘${isDone(cur, i) ? ' · 完成' : ''}</span></span></button>`).join('')}` : ''}`;
  if (!cur) return;
  $('#dGo').onclick = () => { if (!nx) { go('review'); return; } start(nx.u, nl, warm ? reviewQs(dueWords().slice(0, 4)) : []); };
  $$('[data-l]').forEach(b => b.onclick = () => { const i = +b.dataset.l; if (!unlocked(cur, i)) { toast('Finish the previous lesson first · 先完成上一關'); sfx.bad(); return; } start(cur, lessonsOf(cur)[i]); });
}
// 課程地圖：上方「繼續上課」＋整體進度；搜尋（單元編號、標題、主題、日期）與篩選（全部／未完成／已完成）；
// 依週收合，只展開本週；每個單元一列，點開才顯示 5 個關卡
const PS = { q: '', filter: 'all', open: {} };
function path() {
  const av = available(), nx = nextLesson(), done = av.filter(unitDone).length, behind = av.slice(1).filter(u => !unitDone(u)).length;
  scr.innerHTML = `<h1>Path</h1><span class="zh">每天一個新單元，每週一個主題</span>
  ${nx ? `<button class="big" id="pGo"><span class="ic">▶</span><span><b>Continue · Unit ${nx.u.n}</b><span class="zh">${lessonsOf(nx.u)[nx.i].name} · ${esc(nx.u.title)}</span></span></button>` : ''}
  <div class="chips"><div class="chip"><b>${done}/${av.length}</b><small>units done · 完成單元</small></div><div class="chip"><b>${behind}</b><small>to catch up · 待補做</small></div></div>
  <input class="f search" id="pQ" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search unit, topic, date · 搜尋" value="${esc(PS.q)}">
  <div class="seg" role="tablist">${[['all', 'All 全部'], ['todo', 'To do 未完成'], ['done', 'Done 已完成']].map(([k, t]) => `<button data-f="${k}" aria-selected="${PS.filter === k}">${t}</button>`).join('')}</div>
  <div id="pList"></div>`;
  if (nx) $('#pGo').onclick = () => start(nx.u, lessonsOf(nx.u)[nx.i]);
  $('#pQ').oninput = e => { PS.q = e.target.value; pathList(); };
  $$('.seg button').forEach(b => b.onclick = () => { sfx.tap(); PS.filter = b.dataset.f; $$('.seg button').forEach(x => x.setAttribute('aria-selected', x === b)); pathList(); });
  pathList();
}
function pathList() {
  const av = available(), cur = av[0], q = PS.q.trim().toLowerCase();
  const match = u => (PS.filter === 'all' || (PS.filter === 'done') === unitDone(u)) &&
    (!q || [`unit ${u.n}`, String(u.n), u.title, u.zh, u.theme.en, u.theme.zh, u.date, `week ${u.week}`].some(s => String(s).toLowerCase().includes(q)));
  const weeks = [];
  av.forEach(u => { let w = weeks.find(x => x.week === u.week); if (!w) weeks.push(w = { week: u.week, theme: u.theme, band: u.band, all: [], units: [] }); w.all.push(u); if (match(u)) w.units.push(u); });
  const shown = weeks.filter(w => w.units.length);
  // 搜尋或篩選時全部展開；平常只展開本週（或使用者自己點開的週）
  const isOpen = w => q || PS.filter !== 'all' ? true : PS.open[w.week] ?? (cur && w.week === cur.week);
  $('#pList').innerHTML = shown.length ? shown.map(w => {
    const d = w.all.filter(unitDone).length;
    return `<details class="wk" data-w="${w.week}" ${isOpen(w) ? 'open' : ''}><summary>
      <span class="wkt"><b>${w.week ? 'Week ' + w.week : 'Sample'} · ${esc(w.theme.en)}</b><span class="zh">${esc(w.theme.zh)} · Band ${w.band.toFixed(1)} · ${d}/${w.all.length} 完成</span></span>
      <i class="prog"><b style="width:${w.all.length ? d / w.all.length * 100 : 0}%"></b></i></summary>
      ${w.units.map(u => `<details class="urow" data-u="${u.n}" ${PS.open['u' + u.n] ? 'open' : ''}><summary>
        <span class="un">${u.n}</span><span class="ut"><b>${esc(u.title)}</b><span class="zh">${esc(u.zh)} · ${u.date.slice(5).replace('-', '/')}${u === cur ? ' · 今天' : ''}</span></span>
        <span class="pips">${lessonsOf(u).map((_, i) => `<i class="${isDone(u, i) ? 'on' : ''}"></i>`).join('')}</span></summary>
        <div class="mini">${lessonsOf(u).map((l, i) => `<button class="node ${isDone(u, i) ? 'done' : unlocked(u, i) ? '' : 'lock'}" data-n="${u.n}" data-i="${i}" aria-label="${l.name}"><span class="dot">${isDone(u, i) ? '✓' : unlocked(u, i) ? l.ic : '🔒'}</span>${l.short}</button>`).join('')}</div></details>`).join('')}</details>`;
  }).join('') : `<p class="zh" style="text-align:center;margin-top:24px">${q ? '找不到符合的單元' : PS.filter === 'done' ? '還沒有完成的單元' : '全部完成了！'}</p>`;
  $$('#pList details').forEach(d => d.ontoggle = () => { PS.open[d.dataset.w != null ? d.dataset.w : 'u' + d.dataset.u] = d.open; });
  $$('#pList [data-n]').forEach(b => b.onclick = () => { const u = INDEX.find(x => x.n === +b.dataset.n), i = +b.dataset.i; if (!unlocked(u, i)) { toast('Locked · 先完成上一關'); sfx.bad(); return; } start(u, lessonsOf(u)[i]); });
}
function review() {
  const d = dueWords(), all = Object.keys(S.srs).filter(w => S.srs[w].info).sort((a, b) => S.srs[a].due - S.srs[b].due);
  scr.innerHTML = `<h1>Review</h1><span class="zh">間隔複習：答對隔 1→3→7→14→30 天再出現，答錯隔天就回來</span>
  <button class="big" id="rv" ${d.length ? '' : 'disabled'}><span class="ic">↻</span><span><b>${d.length ? `Review ${Math.min(d.length, 20)} word${d.length > 1 ? 's' : ''}` : 'Nothing due today'}</b><span class="zh">${d.length ? `今天到期 ${d.length} 個字${d.length > 20 ? '，一次複習 20 個' : ''}` : '今天沒有到期的單字'}</span></span></button>
  <p class="sect">MY WORDS · 我的單字 (${all.length})</p>
  <div class="card">${all.length ? all.map(w => { const c = S.srs[w], days = Math.max(0, Math.ceil((c.due - now()) / DAY)); return `<div class="set"><span><b>${esc(w)}</b><span class="zh">${esc(c.info[1])}</span></span><span class="zh" style="text-align:right">Level ${c.box + 1}<br>${days ? days + ' 天後' : '今天'}</span></div>`; }).join('') : '<span class="zh">完成 Vocabulary 關卡後，單字會加進來。</span>'}</div>`;
  if (d.length) $('#rv').onclick = () => start(null, { id: 'rev', name: 'Review', zh: '複習', review: true }, reviewQs(shuffle(d).slice(0, 20)));
}
function me() {
  const mode = voiceMode();
  scr.innerHTML = `<h1>Me</h1><span class="zh">設定與進度</span>
  <div class="card">
   <div class="set"><span>Target band<span class="zh">目標分數</span></span><select class="f" id="mT">${['6.0', '6.5', '7.0', '7.5'].map(b => `<option ${b === S.target ? 'selected' : ''}>${b}</option>`).join('')}</select></div>
   <div class="set"><span>Theme<span class="zh">外觀</span></span><select class="f" id="mTh"><option value="auto">Auto · 跟隨系統</option><option value="dark">Dark · 深色</option><option value="light">Light · 淺色</option></select></div>
   <div class="set"><span>Sound effects<span class="zh">音效</span></span><input type="checkbox" class="sw" id="mS" ${S.sound ? 'checked' : ''}></div>
   <div class="set"><span>Vibration<span class="zh">震動</span></span><input type="checkbox" class="sw" id="mV" ${S.vib ? 'checked' : ''}></div>
  </div>
  <p class="sect">VOICE &amp; AI · 語音與 AI 評分</p>
  <div class="card">
   <p style="margin:0 0 6px;font-weight:700">Now using: ${mode === 'ai' ? 'Gemini feedback' : mode === 'sr' ? 'Speech recognition only' : 'Not available'}</p>
   <span class="zh">${mode === 'ai' ? '口說錄音與寫作會送 Gemini 評分。' : mode === 'sr' ? '目前只有語音轉文字與語速統計。設定 Gemini 金鑰可得到分數與修改建議。' : '這個瀏覽器不支援語音辨識，請設定 Gemini 金鑰。'}</span>
   <label class="zh" for="mK" style="margin-top:12px">Gemini API key（只存在這支手機的瀏覽器裡）</label>
   <div style="display:flex;gap:8px;margin-top:4px"><input class="f" id="mK" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="AIza…" value="${esc(S.key)}"><button class="btn2" id="mKs" aria-label="Show key">👁</button></div>
   <label class="zh" for="mM" style="margin-top:12px">Model</label>
   <div style="display:flex;gap:8px;margin-top:4px"><select class="f" id="mM" style="flex:1"><option>${esc(S.model)}</option></select><button class="btn2" id="mL">Load</button></div>
   <div class="row" style="display:flex;gap:8px;margin-top:12px"><button class="btn2" id="mSave">Save</button><button class="btn2" id="mTest">Test</button><button class="btn2" id="mDel" style="color:var(--bad)">Remove</button></div>
   <p class="hint" id="mMsg"></p>
  </div>
  <p class="sect">TEST TOOLS · 測試用</p>
  <div class="card"><div class="set"><span>Skip ahead 1 day<span class="zh">時間快轉一天，測試連續天數與複習（目前 +${S.shift} 天）</span></span><button class="btn2" id="mF">+1 day</button></div>
   <div class="set"><span>Reset progress<span class="zh">清除所有進度（保留金鑰）</span></span><button class="btn2" id="mR" style="color:var(--bad)">Reset</button></div></div>
  <p class="zh" style="text-align:center;margin-top:16px">App version ${VERSION}</p>`;
  $('#mTh').value = S.theme;
  $('#mT').onchange = e => { S.target = e.target.value; save(); };
  $('#mTh').onchange = e => { S.theme = e.target.value; save(); applyTheme(); };
  $('#mS').onchange = e => { S.sound = e.target.checked; save(); };
  $('#mV').onchange = e => { S.vib = e.target.checked; save(); buzz(30); };
  const msg = t => { $('#mMsg').textContent = t; };
  $('#mKs').onclick = () => { const k = $('#mK'); k.type = k.type === 'password' ? 'text' : 'password'; };
  $('#mSave').onclick = () => { S.key = $('#mK').value.trim(); S.model = $('#mM').value; save(); toast('Saved · 已儲存'); me(); };
  $('#mDel').onclick = () => { S.key = ''; save(); toast('Key removed · 已移除金鑰'); me(); };
  $('#mL').onclick = async () => {
    const key = $('#mK').value.trim(); if (!key) { msg('請先輸入金鑰。'); return; }
    msg('Loading…');
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || 'HTTP ' + r.status);
      const names = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/.test(m.name) && !/tts|image|live|audio|embed/.test(m.name)).map(m => m.name.replace(/^models\//, ''));
      if (!names.length) throw new Error('沒有找到可用的模型');
      $('#mM').innerHTML = names.map(n => `<option ${n === S.model ? 'selected' : ''}>${esc(n)}</option>`).join('');
      msg(`找到 ${names.length} 個模型，選好後按 Save。`);
    } catch (e) { msg('讀取失敗：' + e.message); }
  };
  $('#mTest').onclick = async () => {
    const keep = [S.key, S.model]; S.key = $('#mK').value.trim(); S.model = $('#mM').value;
    msg('Testing…');
    try { const j = await gemini([{ text: 'Return exactly this JSON: {"ok": true}' }]); msg(j.ok ? '連線成功，記得按 Save。' : '有回應，但格式不如預期。'); }
    catch (e) { msg('連線失敗：' + e.message); }
    [S.key, S.model] = keep;
  };
  $('#mF').onclick = () => { S.shift++; save(); toast('Now +' + S.shift + ' day(s) · 已快轉'); me(); updBadge(); };
  $('#mR').onclick = () => sheet({ cls: 'neu', title: 'Reset all progress?', msg: '清除所有進度、單字與連續天數，無法復原。Gemini 金鑰會保留。', btn: 'Reset', alt: 'Cancel', onBtn: () => { S = Object.assign({}, DEFAULTS, { key: S.key, model: S.model }); save(); applyTheme(); go('today'); } });
}

// ---------- 底部面板 ----------
function sheet({ cls, title, msg, btn, alt, onBtn, onAlt, host = app }) {
  const old = $('.sheet', host); if (old) { old.remove(); $('.scrim', host)?.remove(); }
  const sc = document.createElement('div'); sc.className = 'scrim';
  const sh = document.createElement('div'); sh.className = 'sheet ' + cls; sh.setAttribute('role', 'dialog');
  sh.innerHTML = `<h3>${title}</h3><div class="msg">${msg || ''}</div><button class="main">${btn}</button>${alt ? `<button class="ghost">${alt}</button>` : ''}`;
  host.append(sc, sh);
  requestAnimationFrame(() => { sc.classList.add('on'); sh.classList.add('on'); });
  $('.main', sh).focus({ preventScroll: true });
  const close = () => { sh.classList.remove('on'); sc.classList.remove('on'); setTimeout(() => { sh.remove(); sc.remove(); }, 250); };
  $('.main', sh).onclick = () => { close(); onBtn && onBtn(); };
  if (alt) { $('.ghost', sh).onclick = () => { close(); onAlt && onAlt(); }; sc.onclick = () => { close(); onAlt && onAlt(); }; }
}

// ---------- 關卡播放器 ----------
let L = null;
const runCleanups = () => { if (L) { L.cleanups.forEach(f => { try { f(); } catch (e) { } }); L.cleanups = []; } };
// 手機返回鍵：關卡中按返回 → 詢問是否離開，而不是直接關掉 App
window.addEventListener('popstate', () => { if (L) { history.pushState({ lesson: 1 }, ''); quit(); } });
// meta＝index.json 的單元資料（複習時為 null）；單元內容第一次用到時才下載
async function start(meta, lesson, pre = []) {
  stopTTS();
  let U = null;
  if (meta) { try { U = await loadUnit(meta.n); } catch (e) { toast('Could not load the unit · 單元下載失敗，請檢查網路'); return; } }
  if (U && lesson.id !== 'v') { examStart(U, lesson); return; }
  const qs = [...pre, ...(U ? vocabQs(U) : [])];
  if (!qs.length) return;
  L = { U, lesson, qs, i: 0, ok: 0, graded: 0, miss: [], t0: Date.now(), played: false, cleanups: [] };
  const el = document.createElement('div'); el.className = 'lesson';
  el.innerHTML = `<div class="lt"><button class="x" aria-label="Quit">✕</button><div class="bar"><i></i></div></div><div class="stage"></div><div class="foot"><button class="main" disabled>Check</button></div>`;
  app.append(el); L.el = el;
  $('.x', el).onclick = quit;
  history.pushState({ lesson: 1 }, '');
  render();
}
function closeLesson() { runCleanups(); stopTTS(); L.el.remove(); L = null; history.back(); go(tab); window.dispatchEvent(new Event('lesson-closed')); }
function quit() { sheet({ cls: 'neu', title: 'Quit this lesson?', msg: 'Your progress in this lesson will be lost.<span class="zh">現在離開，這一關的進度不會保存。</span>', btn: 'Keep learning · 繼續', alt: 'Quit · 離開', onAlt: closeLesson, host: L.el }); }
const stage = () => $('.stage', L.el), mainBtn = () => $('.foot .main', L.el);
function ready(on, label) { const b = mainBtn(); b.disabled = !on; if (label) b.textContent = label; }
function render() {
  runCleanups(); stopTTS();
  const q = L.qs[L.i];
  $('.bar i', L.el).style.width = (L.i / L.qs.length * 100) + '%';
  const st = stage(); st.scrollTop = 0; st.innerHTML = ''; ready(false, 'Check'); L.ans = null;
  T[q.t].render(q, st);
  mainBtn().onclick = () => submit(q);
}
async function submit(q) {
  const b = mainBtn(); b.disabled = true;
  let r = T[q.t].grade ? T[q.t].grade(q) : { neutral: true };
  if (r && r.then) { b.textContent = 'Analysing… 分析中'; r = await r.catch(e => ({ neutral: true, title: 'AI feedback failed', msg: `<p class="err">${esc(e.message)}</p>` })); }
  if (r.skipSheet) { next(); return; }
  if (!r.neutral) { L.graded++; if (r.ok) { L.ok++; sfx.ok(); } else { sfx.bad(); L.miss.push(q); } if (q.word) srsMark(q.word, r.ok, q.info); }
  sheet({ cls: r.neutral ? 'neu' : r.ok ? 'ok' : 'bad', title: r.neutral ? (r.title || 'Compare with a model') : r.ok ? pick(['Nice!', 'Spot on!', 'Exactly!', 'Great!']) : 'Not quite', msg: r.msg || '', btn: 'Continue · 繼續', onBtn: next, host: L.el });
}
function next() { L.i++; if (L.i >= L.qs.length) finish(); else render(); }
function finish() {
  runCleanups(); stopTTS();
  const l = L.lesson, acc = L.graded ? Math.round(L.ok / L.graded * 100) : 100, sec = Math.round((Date.now() - L.t0) / 1000), xp = 10 + L.ok * 5;
  if (l.id === 'v') L.U.words.forEach(w => { if (!S.srs[w[0]]) srsMark(w[0], true, w); });
  if (!l.review) S.done[L.U.n + l.id] = true;
  addXp(xp); sfx.win();
  $('.bar i', L.el).style.width = '100%';
  stage().innerHTML = `<div style="margin:auto 0;text-align:center"><div style="display:grid;place-items:center">${mascot()}</div><h1>${acc >= 80 ? 'Lesson complete!' : 'Done — keep at it!'}</h1><span class="zh">${L.U ? 'Unit ' + L.U.n + ' · ' : ''}${l.name} · ${l.zh} 完成</span>
  <div class="stats"><div><b>${acc}%</b>accuracy<span class="zh">正確率</span></div><div><b>${fmt(sec)}</b>time<span class="zh">用時</span></div><div><b style="color:var(--acc)">+${xp}</b>XP</div></div>
  ${L.miss.length ? `<div class="card" style="text-align:left"><b>Review these</b><span class="zh">答錯的題目${L.miss.some(q => q.word) ? '（單字已排進明天的複習）' : ''}</span>${L.miss.map(q => `<div class="hint">• ${esc(q.word || q.stmt || q.label || q.a || q.model)}</div>`).join('')}</div>` : ''}</div>`;
  ready(true, 'Continue · 繼續');
  mainBtn().onclick = closeLesson;
}

// ---------- 題型 ----------
const head = q => `${q.kind ? `<div class="kind">${q.kind}</div>` : ''}<p class="prompt">${q.prompt}${q.zh ? `<span class="zh">${q.zh}</span>` : ''}</p>${q.quote ? `<div class="quote">${q.quote}</div>` : ''}`;
function optsUI(host, opts, cls = '') {
  host.insertAdjacentHTML('beforeend', `<div class="opts ${cls}">${opts.map(o => `<button class="opt">${esc(o)}</button>`).join('')}</div>`);
  $$('.opt', host).forEach(b => b.onclick = () => { sfx.tap(); $$('.opt', host).forEach(x => x.classList.toggle('sel', x === b)); L.ans = b.textContent; ready(true); });
}
function markOpts(host, a) { $$('.opt', host).forEach(b => { b.disabled = true; b.classList.remove('sel'); if (b.textContent === a) b.classList.add('ok'); else if (b.textContent === L.ans) b.classList.add('bad'); }); }
const T = {
  cards: {
    render(q, st) {
      const W = L.U.words;
      st.innerHTML = `<div class="kind">New words · 新單字</div><p class="prompt">Swipe through ${W.length} academic words<span class="zh">左右滑動看單字卡，點 ▶ 聽英式發音</span></p>
      <div class="deck">${W.map((w, i) => `<div class="wc"><div class="w">${esc(w[0])}<button class="play" data-p="${i}" aria-label="Play">▶</button></div><div class="zh" style="font-size:15px">${esc(w[1])}</div><div class="hint">${esc(w[2])}</div><div style="margin-top:10px"><span class="pill">${esc(w[3])}</span><span class="pill">≈ ${esc(w[5])}</span></div><div class="ex">${esc(w[4])}</div></div>`).join('')}</div><div class="dots">${W.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>`;
      const d = $('.deck', st);
      d.onscroll = () => { const i = Math.round(d.scrollLeft / (d.firstElementChild.offsetWidth + 12)); $$('.dots i', st).forEach((x, j) => x.classList.toggle('on', j === i)); };
      $$('[data-p]', st).forEach(b => b.onclick = () => { stopTTS(); const w = W[b.dataset.p]; say(w[0] + '. ' + w[4]); });
      ready(true, 'Start practice · 開始練習');
    },
    grade: () => ({ skipSheet: true })
  },
  // 發音：用語音辨識判斷有沒有說出這個字；不支援語音辨識時直接跳過
  pron: {
    render(q, st) {
      const x = L.U.words.find(w => w[0] === q.word) || [q.word, ''];
      st.innerHTML = `<div class="kind">Pronunciation · 發音</div><p class="prompt">Say this word out loud<span class="zh">先聽示範，再點麥克風唸出來</span></p><div class="pron">${esc(q.word)}</div><div class="zh" style="text-align:center">${esc(x[1])}</div><div style="display:grid;place-items:center;margin-top:12px"><button class="play" id="pp" aria-label="Play">▶</button></div><div class="micw"><button class="mic" id="pm" aria-label="Speak">${micSvg}</button><div class="mstat" id="ps"></div></div><button class="ghost" id="pk">Can’t speak now · 現在不方便說</button>`;
      $('#pp', st).onclick = () => { stopTTS(); say(q.word, { rate: .85 }); };
      $('#pk', st).onclick = () => next();
      L.tries = 0;
      if (!SR) { $('#pm', st).disabled = true; $('#ps', st).innerHTML = '<span class="zh">這個瀏覽器不支援語音辨識，這題會跳過。</span>'; ready(true, 'Continue · 繼續'); L.ans = 'skip'; return; }
      $('#ps', st).innerHTML = 'Tap and say the word<span class="zh">點一下說出單字</span>';
      $('#pm', st).onclick = () => {
        const m = $('#pm'), s = $('#ps'); if (m.classList.contains('on')) return;
        stopTTS(); m.classList.add('on'); s.textContent = 'Listening…';
        let handle;
        try {
          handle = listen({ onEnd: (heard, failed) => {
            m.classList.remove('on'); if (!$('#ps')) return;
            if (failed) { s.innerHTML = '<span class="err">Microphone blocked · 麥克風權限被拒</span>'; return; }
            L.tries++;
            const ok = heard.toLowerCase().includes(q.word.toLowerCase().slice(0, -1));
            if (ok) { L.ans = 'ok'; s.innerHTML = `Heard: “${esc(heard)}” ✓`; ready(true, 'Check'); mainBtn().click(); }
            else { s.innerHTML = `Heard: “${esc(heard) || '…'}”<span class="zh">${L.tries >= 2 ? '還是不太對，可以按 Check 看提示' : '再試一次，放慢一點、重音放對'}</span>`; if (L.tries >= 2) { L.ans = 'bad'; ready(true, 'Check'); } }
          } });
        } catch (e) { m.classList.remove('on'); s.textContent = '語音辨識無法啟動'; return; }
        L.cleanups.push(() => handle && handle.stop());
      };
    },
    grade(q) {
      if (L.ans === 'skip') return { skipSheet: true };
      const ok = L.ans === 'ok', tip = (L.U.pronTips || {})[q.word] || '';
      return { ok, msg: (ok ? 'Clear pronunciation. ' : '') + `<span class="zh">${esc(tip)}</span>` };
    }
  },
  mcq: {
    render(q, st) {
      st.innerHTML = head(q) + (q.hint ? `<button class="btn2" id="hb" style="margin-bottom:12px">💡 Hint · 看提示</button>` : '');
      if (q.hint) $('#hb', st).onclick = e => { e.currentTarget.outerHTML = `<p class="hint" style="margin:0 0 12px">💡 ${q.hint}</p>`; };
      optsUI(st, q.opts);
    },
    grade(q) { const ok = L.ans === q.a; markOpts(stage(), q.a); return { ok, msg: (ok ? '' : `Answer: <b>${esc(q.a)}</b><br>`) + (q.why || '') }; }
  },
  spell: {
    render(q, st) {
      st.innerHTML = head(q) + `<input class="f" id="sp" type="text" inputmode="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="Type the word"><div class="hint">Hint: ${q.hint}</div>`;
      const i = $('#sp', st);
      i.oninput = () => ready(i.value.trim().length > 0);
      i.onkeydown = e => { if (e.key === 'Enter' && !mainBtn().disabled) mainBtn().click(); };
    },
    grade(q) { const i = $('#sp', stage()), ok = i.value.trim().toLowerCase() === q.a; i.classList.add(ok ? 'ok' : 'bad'); i.disabled = true; return { ok, msg: (ok ? '' : `Correct spelling: <b>${q.a}</b><br>`) + q.why }; }
  }
};

// ---------- 考試模式：閱讀、聽力、寫作、口說（限時、沒有提示，整份交卷後才看答案） ----------
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
// 40 題制原始分數 → Band（官方公布的參考換算，實際每次考試會略有不同）
const BAND_L = [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5], [16, 5], [13, 4.5], [10, 4]];
const BAND_R = [[39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [27, 6.5], [23, 6], [19, 5.5], [15, 5], [13, 4.5], [10, 4]];
const bandOf = (raw, total, table) => { const r40 = Math.round(raw / total * 40), row = table.find(r => r40 >= r[0]); return { r40, band: row ? row[1].toFixed(1) : '< 4' }; };
const norm = v => String(v).trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').replace(/[.,;]$/, '');
const COLORS = ['#0f6e66', '#ff6a1f', '#5b7be0', '#c79a12'];
const qNo = (g, k) => g.start + k;

// 每組題目的選項；null＝填空題或每題自帶選項的選擇題
function choicesOf(g, letters) {
  if (g.type === 'tfng') return ['TRUE', 'FALSE', 'NOT GIVEN'];
  if (g.type === 'ynng') return ['YES', 'NO', 'NOT GIVEN'];
  if (g.type === 'headings') return g.headings.map((_, i) => ROMAN[i]);
  if (g.type === 'matchinfo') return letters;
  if (g.type === 'matchfeat' || g.type === 'matching') return g.options.map(o => o[0]);
  if (g.type === 'map') return g.map.letters.map(x => x.l);
  return null;
}
function mapSVG(m) {
  return `<svg class="mapsvg" viewBox="0 0 100 70" role="img" aria-label="Map"><rect x="0.5" y="0.5" width="99" height="69" rx="2" fill="var(--card)" stroke="var(--line)"/>
   ${(m.roads || []).map(r => `<line x1="${r[0]}" y1="${r[1]}" x2="${r[2]}" y2="${r[3]}" stroke="var(--soft)" stroke-width="5" stroke-linecap="round"/>`).join('')}
   ${(m.places || []).map(p => `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="1.5" fill="var(--soft)" stroke="var(--muted)" stroke-width=".3"/><text x="${p.x + p.w / 2}" y="${p.y + p.h / 2 + 1.2}" text-anchor="middle" font-size="3.2" fill="var(--ink)">${esc(p.name)}</text>`).join('')}
   ${m.entrance ? `<path d="M${m.entrance.x - 2.5} ${m.entrance.y + 3}L${m.entrance.x} ${m.entrance.y - 1}L${m.entrance.x + 2.5} ${m.entrance.y + 3}Z" fill="var(--acc)"/><text x="${m.entrance.x}" y="${m.entrance.y + 6.5}" text-anchor="middle" font-size="3" fill="var(--ink)" font-weight="700">${esc(m.entrance.label || 'Entrance')}</text>` : ''}
   ${m.letters.map(x => `<circle cx="${x.x}" cy="${x.y}" r="3.4" fill="var(--deep)"/><text x="${x.x}" y="${x.y + 1.2}" text-anchor="middle" font-size="3.4" font-weight="800" fill="#fff">${esc(x.l)}</text>`).join('')}
   <text x="95" y="8" text-anchor="middle" font-size="4" font-weight="800" fill="var(--muted)">N</text><path d="M95 9.5l-1.6 4h3.2z" fill="var(--muted)"/></svg>`;
}
// 寫作 Task 1 圖表：bar（分組長條）、line（折線）、pie（每個 series 一個圓餅）、table
function chartHTML(c) {
  const legend = c.series.length > 1 || c.kind === 'pie' ? `<div class="legend">${(c.kind === 'pie' ? c.labels : c.series.map(s => s.name)).map((n, i) => `<span><i style="background:${COLORS[i % COLORS.length]}"></i>${esc(n)}</span>`).join('')}</div>` : '';
  const title = `<p class="ctitle">${esc(c.title)}</p>`;
  if (c.kind === 'table') return title + `<div class="scroll"><table class="tb"><thead><tr><th></th>${c.series.map(s => `<th>${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${c.labels.map((l, i) => `<tr><th>${esc(l)}</th>${c.series.map(s => `<td>${esc(s.values[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${c.unit ? `<p class="zh">Unit: ${esc(c.unit)}</p>` : ''}`;
  if (c.kind === 'pie') {
    const pies = c.series.map(s => {
      const tot = s.values.reduce((a, b) => a + b, 0); let a0 = -Math.PI / 2;
      const segs = s.values.map((v, i) => { const a1 = a0 + v / tot * 2 * Math.PI, la = a1 - a0 > Math.PI ? 1 : 0, mid = (a0 + a1) / 2; const d = `M50 50L${50 + 40 * Math.cos(a0)} ${50 + 40 * Math.sin(a0)}A40 40 0 ${la} 1 ${50 + 40 * Math.cos(a1)} ${50 + 40 * Math.sin(a1)}Z`; const t = `<text x="${50 + 27 * Math.cos(mid)}" y="${51.5 + 27 * Math.sin(mid)}" text-anchor="middle" font-size="6" font-weight="700" fill="#fff">${v}${esc(c.unit === '%' ? '%' : '')}</text>`; a0 = a1; return `<path d="${d}" fill="${COLORS[i % COLORS.length]}" stroke="var(--card)" stroke-width=".8"/>${v / tot > .06 ? t : ''}`; }).join('');
      return `<figure class="pie"><svg viewBox="0 0 100 100">${segs}</svg><figcaption>${esc(s.name)}</figcaption></figure>`;
    }).join('');
    return title + `<div class="pies">${pies}</div>` + legend;
  }
  const W = 340, H = 210, x0 = 34, x1 = 334, y0 = 12, y1 = 176;
  const max = Math.max(...c.series.flatMap(s => s.values)), step = Math.pow(10, Math.floor(Math.log10(max || 1))), top = Math.ceil(max / step) * step || 1;
  const Y = v => y1 - v / top * (y1 - y0), n = c.labels.length, bw = (x1 - x0) / n;
  const grid = [0, .25, .5, .75, 1].map(f => `<line x1="${x0}" x2="${x1}" y1="${Y(top * f)}" y2="${Y(top * f)}" stroke="var(--line)" stroke-width=".6"/><text x="${x0 - 4}" y="${Y(top * f) + 3}" text-anchor="end" font-size="8" fill="var(--muted)">${+(top * f).toFixed(2)}</text>`).join('');
  const xl = c.labels.map((l, i) => `<text x="${x0 + bw * (i + .5)}" y="${y1 + 12}" text-anchor="middle" font-size="${n > 6 ? 7 : 8}" fill="var(--muted)">${esc(l)}</text>`).join('');
  let marks = '';
  if (c.kind === 'bar') { const gw = bw * .78, sw = gw / c.series.length; marks = c.series.map((s, k) => s.values.map((v, i) => `<rect x="${x0 + bw * i + (bw - gw) / 2 + sw * k}" y="${Y(v)}" width="${sw - 1}" height="${y1 - Y(v)}" fill="${COLORS[k % COLORS.length]}" rx="1"/>`).join('')).join(''); }
  else marks = c.series.map((s, k) => `<polyline fill="none" stroke="${COLORS[k % COLORS.length]}" stroke-width="2" points="${s.values.map((v, i) => `${x0 + bw * (i + .5)},${Y(v)}`).join(' ')}"/>${s.values.map((v, i) => `<circle cx="${x0 + bw * (i + .5)}" cy="${Y(v)}" r="2.4" fill="${COLORS[k % COLORS.length]}"/>`).join('')}`).join('');
  return title + `<svg class="chart" viewBox="0 0 ${W} ${H}">${grid}${marks}${xl}${c.unit ? `<text x="4" y="8" font-size="8" fill="var(--muted)">${esc(c.unit)}</text>` : ''}</svg>` + legend;
}

// 閱讀、聽力共用：把各組題目畫成一份答案卷
function groupsHTML(groups, letters) {
  return groups.map(g => {
    const a = g.start, b = g.start + g.items.length - 1, ch = choicesOf(g, letters);
    let extra = '';
    if (g.type === 'headings') extra = `<div class="box"><b>List of Headings</b>${g.headings.map((h, i) => `<div><b>${ROMAN[i]}</b>　${esc(h)}</div>`).join('')}</div>`;
    if (g.type === 'matchfeat' || g.type === 'matching') extra = `<div class="box">${g.options.map(o => `<div><b>${esc(o[0])}</b>　${esc(o[1])}</div>`).join('')}</div>`;
    if (g.type === 'map') extra = mapSVG(g.map);
    if (g.title) extra = `<p class="gt">${esc(g.title)}</p>` + extra;
    const items = g.items.map((it, k) => {
      const num = qNo(g, k);
      const text = g.type === 'headings' ? `Paragraph ${esc(it.para)}` : esc(it.q).replace(/_{3,}/g, '<span class="blank">______</span>');
      let input;
      if (g.type === 'complete') input = `<input class="f gap" data-q="${num}" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next">`;
      else if (g.type === 'mcq') input = `<div class="mc">${it.opts.map((o, i) => `<button class="co wide" data-q="${num}" data-v="${esc(o)}"><b>${'ABCDE'[i]}</b> ${esc(o)}</button>`).join('')}</div>`;
      else input = `<div class="ch">${ch.map(o => `<button class="co" data-q="${num}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
      return `<div class="qi" id="q${num}"><span class="qn">${num}</span><div><div class="qt">${text}</div>${input}<div class="rv"></div></div></div>`;
    }).join('');
    return `<section class="grp"><p class="gi"><b>Questions ${a}${b > a ? '–' + b : ''}</b><br>${esc(g.instructions)}${g.limit ? `<br><b>Write ${esc(g.limit)} for each answer.</b>` : ''}</p>${extra}${items}</section>`;
  }).join('');
}
function bindAnswers(host) {
  $$('.co', host).forEach(b => b.onclick = () => { if (L.submitted) return; sfx.tap(); $$(`.co[data-q="${b.dataset.q}"]`, host).forEach(x => x.classList.toggle('sel', x === b)); L.ans[b.dataset.q] = b.dataset.v; });
  const gaps = $$('.gap', host);
  gaps.forEach((g, i) => {
    g.oninput = () => { L.ans[g.dataset.q] = g.value; };
    g.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); (gaps[i + 1] || g).focus(); } };
    g.onfocus = () => setTimeout(() => g.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
  });
}
// 交卷：逐題對答案，在題目下方顯示正解與解析，回傳答對題數
function markAnswers(host, groups) {
  let raw = 0, total = 0;
  groups.forEach(g => g.items.forEach((it, k) => {
    const num = qNo(g, k), v = L.ans[num] || '', acc = Array.isArray(it.a) ? it.a : [it.a];
    const ok = g.type === 'complete' ? acc.some(a => norm(a) === norm(v) || norm(a).replace(/\s/g, '') === norm(v).replace(/\s/g, '')) : v === it.a;
    total++; if (ok) raw++;
    const row = $('#q' + num, host); row.classList.add(ok ? 'ok' : 'bad');
    $$(`.co[data-q="${num}"]`, host).forEach(b => { b.disabled = true; b.classList.remove('sel'); if (b.dataset.v === it.a) b.classList.add('right'); else if (b.dataset.v === v) b.classList.add('wrong'); });
    $$(`.gap[data-q="${num}"]`, host).forEach(i => { i.disabled = true; i.classList.add(ok ? 'ok' : 'bad'); });
    $('.rv', row).innerHTML = `${ok ? '✓' : `✗ Answer: <b>${esc(acc[0])}</b>`}${it.why ? `<span class="zh">${esc(it.why)}</span>` : ''}`;
  }));
  return { raw, total };
}

function examShell(lesson, titleHTML) {
  L = { U: L && L.U, lesson, ans: {}, cleanups: [], t0: Date.now(), submitted: false, played: false, exam: true };
  const el = document.createElement('div'); el.className = 'lesson';
  el.innerHTML = `<div class="lt"><button class="x" aria-label="Quit">✕</button><div class="et">${titleHTML}</div><span class="etimer" id="eT"></span></div><div class="stage"></div><div class="foot"><button class="main">Submit · 交卷</button></div>`;
  app.append(el); L.el = el;
  $('.x', el).onclick = quit;
  history.pushState({ lesson: 1 }, '');
  return el;
}
// 倒數計時；時間到自動交卷
function examTimer(sec, onEnd) {
  let left = sec;
  const tick = () => { const e = $('#eT'); if (!e) return; e.textContent = fmt(left); e.classList.toggle('warn', left <= 120); if (left-- <= 0) { clearInterval(iv); toast('Time’s up · 時間到，自動交卷'); onEnd(); } };
  const iv = setInterval(tick, 1000); tick();
  L.cleanups.push(() => clearInterval(iv));
  return () => clearInterval(iv);
}
function confirmSubmit(unanswered, go) {
  if (!unanswered) { go(); return; }
  sheet({ cls: 'neu', title: `${unanswered} question${unanswered > 1 ? 's' : ''} unanswered`, msg: `還有 ${unanswered} 題沒作答，確定交卷？<span class="zh">真實考試答錯不扣分，建議每題都填。</span>`, btn: 'Keep working · 繼續作答', alt: 'Submit anyway · 交卷', onAlt: go, host: L.el });
}
function examDone(xp, extra = {}) {
  const l = L.lesson, U = L.U;
  S.done[U.n + l.id] = true;
  S.scores = S.scores || {}; S.scores[U.n + l.id] = { ...extra, date: todayIso() };
  addXp(xp); sfx.win();
}
function examStart(U, lesson) {
  L = { U };
  if (lesson.id === 'r') readingExam(U, lesson);
  else if (lesson.id === 'l') listeningExam(U, lesson);
  else if (lesson.id === 'w') writingExam(U, lesson);
  else speakingExam(U, lesson);
}
function scoreCard(raw, total, table, sec) {
  const b = bandOf(raw, total, table);
  return `<div class="card score"><div class="stats"><div><b>${raw}/${total}</b>correct<span class="zh">答對</span></div><div><b>${b.band}</b>band<span class="zh">預估 Band（換算 ${b.r40}/40）</span></div><div><b>${fmt(sec)}</b>time<span class="zh">用時</span></div></div><p class="zh" style="margin-top:8px">換算依官方公布的 40 題對照表，單篇／單一 Part 題數少，僅供參考。往下看每題解析。</p></div>`;
}

function readingExam(U, lesson) {
  const R = U.reading, letters = R.paras.map(p => p[0]);
  examShell(lesson, `<b>Reading</b><span class="zh">${R.groups.reduce((a, g) => a + g.items.length, 0)} 題 · 20 分鐘</span>`);
  const st = stage();
  st.innerHTML = `<div class="split"><div class="pane" style="height:${S.paneH || 42}dvh"><h2 style="font-family:Manrope;margin-top:4px">${esc(R.title)}</h2>${R.paras.map(p => `<p><span class="pl">${esc(p[0])}</span>${p[1].split(/(?<=[.;?!])\s+/).map(s => `<s>${esc(s)}</s>`).join(' ')}</p>`).join('')}${R.glossary ? `<p class="zh">${R.glossary.map(g => `<b>${esc(g[0])}</b>: ${esc(g[1])}`).join('<br>')}</p>` : ''}</div><div class="handle" aria-label="Drag to resize"><i></i></div><div class="qa">${groupsHTML(R.groups, letters)}</div></div>`;
  const pane = $('.pane', st), h = $('.handle', st);
  $$('s', pane).forEach(s => s.onclick = () => s.classList.toggle('hl'));
  h.onpointerdown = e => {
    h.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = pane.getBoundingClientRect().height, vh = innerHeight / 100;
    h.onpointermove = ev => { const v = Math.min(70, Math.max(14, (h0 + ev.clientY - y0) / vh)); pane.style.height = v + 'dvh'; S.paneH = Math.round(v); };
    h.onpointerup = () => { h.onpointermove = null; save(); };
  };
  bindAnswers(st);
  const total = R.groups.reduce((a, g) => a + g.items.length, 0);
  const submit = () => {
    if (L.submitted) return; L.submitted = true; stopT();
    const { raw } = markAnswers(st, R.groups), sec = Math.round((Date.now() - L.t0) / 1000);
    $('.qa', st).insertAdjacentHTML('afterbegin', scoreCard(raw, total, BAND_R, sec)); $('.qa', st).scrollTop = 0;
    examDone(20 + raw * 2, { raw, total });
    mainBtn().textContent = 'Finish · 完成'; mainBtn().onclick = closeLesson;
  };
  const stopT = examTimer(20 * 60, submit);
  mainBtn().onclick = () => confirmSubmit(total - Object.values(L.ans).filter(v => String(v).trim()).length, submit);
}

function listeningExam(U, lesson) {
  const Lz = U.listening, total = Lz.groups.reduce((a, g) => a + g.items.length, 0);
  examShell(lesson, `<b>Listening · Part ${Lz.part}</b><span class="zh">${total} 題 · 錄音只播一次</span>`);
  const st = stage();
  st.innerHTML = `<div class="player"><button class="play" id="lp" aria-label="Play">▶</button><div><b>${esc(Lz.title)}</b><span class="zh" id="ls">先看題目，準備好再按播放。錄音只播一次，邊聽邊作答。</span></div></div>
  <p class="hint">${esc(Lz.intro || '')}</p>${groupsHTML(Lz.groups, [])}<details id="lt" class="hide"><summary class="hint">Transcript · 逐字稿</summary>${Lz.script.map(l => `<p class="hint" style="margin:4px 0"><b>${esc(Lz.roles[l[0]])}:</b> ${esc(l[1])}</p>`).join('')}</details>`;
  $('#lp', st).onclick = () => {
    if (L.played) { toast('The recording plays once · 錄音只播一次'); return; }
    L.played = true; $('#lp').textContent = '♪'; $('#ls').textContent = 'Playing… 播放中';
    Lz.script.forEach((l, i) => say(l[1], { v: l[0], onend: i === Lz.script.length - 1 ? () => { const s = $('#ls'); if (s) s.textContent = 'Finished · 播放結束，檢查拼字後交卷'; } : null }));
  };
  bindAnswers(st);
  mainBtn().onclick = () => confirmSubmit(total - Object.values(L.ans).filter(v => String(v).trim()).length, () => {
    if (L.submitted) return; L.submitted = true; stopTTS();
    const { raw } = markAnswers(st, Lz.groups), sec = Math.round((Date.now() - L.t0) / 1000);
    $('#lt').classList.remove('hide');
    st.insertAdjacentHTML('afterbegin', scoreCard(raw, total, BAND_L, sec)); st.scrollTop = 0;
    examDone(20 + raw * 2, { raw, total });
    mainBtn().textContent = 'Finish · 完成'; mainBtn().onclick = closeLesson;
  });
}

function writingExam(U, lesson) {
  const Wr = U.writing, key = U.n + 'w', min = Wr.task === 1 ? 150 : 250, minutes = Wr.task === 1 ? 20 : 40;
  examShell(lesson, `<b>Writing · Task ${Wr.task}</b><span class="zh">至少 ${min} 字 · ${minutes} 分鐘</span>`);
  const st = stage(), draft = () => S.essays[key] || '';
  st.innerHTML = `<details class="card warm"><summary><b>Warm-up · 暖身</b><span class="zh">兩題句子改寫，不計時、不計分（可跳過）</span></summary>${Wr.warmup.map((q, i) => `<div class="wu"><p class="hint" style="margin:10px 0 4px">${q.prompt}</p><div class="quote" style="font-size:16px;margin-bottom:8px">${esc(q.quote)}</div><textarea class="f" id="wu${i}" style="min-height:70px" autocapitalize="sentences"></textarea><button class="btn2" data-wu="${i}" style="margin-top:8px">Check · 對答案</button><div class="rv" id="wr${i}"></div></div>`).join('')}</details>
  <div class="card"><div class="kind">Task ${Wr.task} · You should spend about ${minutes} minutes on this task.</div><p style="margin:6px 0 10px;font-weight:600">${esc(Wr.prompt)}</p>${Wr.chart ? chartHTML(Wr.chart) : ''}<p class="hint">Write at least ${min} words.</p></div>
  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px"><span class="timer" id="wt" style="font-size:30px">${minutes}:00</span><button class="btn2" id="ws">Start timer · 開始計時</button></div>
  <textarea class="f" id="ess" style="min-height:260px;margin-top:10px" autocapitalize="sentences" placeholder="Write your answer here">${esc(draft())}</textarea><div class="hint" id="ec"></div><div id="wres"></div>`;
  $$('[data-wu]', st).forEach(b => b.onclick = () => {
    const i = +b.dataset.wu, q = Wr.warmup[i], v = $('#wu' + i).value, ok = q.must.every(m => new RegExp(m, 'i').test(v));
    $('#wr' + i).innerHTML = `${ok ? '✓' : '✗'} Model: <i>${esc(q.model)}</i><span class="zh">${esc(q.tip)}</span>`; $('#wr' + i).className = 'rv ' + (ok ? 'okc' : 'badc');
  });
  const t = $('#ess', st), words = () => (t.value.match(/[A-Za-z0-9'’-]+/g) || []).length;
  const count = () => { const n = words(); $('#ec').textContent = `${n} / ${min} words`; $('#ec').style.color = n >= min ? 'var(--ok)' : ''; S.essays[key] = t.value; save(); };
  t.oninput = count; count();
  let iv = null, left = minutes * 60;
  L.cleanups.push(() => clearInterval(iv));
  $('#ws', st).onclick = () => {
    if (iv) return; $('#ws').disabled = true; $('#ws').textContent = 'Timing…';
    iv = setInterval(() => { left--; const e = $('#wt'); if (!e) return; e.textContent = fmt(left); e.classList.toggle('warn', left < 300); if (left <= 0) { clearInterval(iv); toast('Time’s up · 時間到'); } }, 1000);
  };
  const submit = async () => {
    if (L.submitted) return; L.submitted = true; clearInterval(iv); t.disabled = true;
    const n = words(), res = $('#wres');
    const model = `<details class="card" open><summary><b>Model answer · 範文</b><span class="zh">Band 7+ 參考寫法</span></summary><div class="passage-s">${Wr.model.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('')}</div></details>`;
    const check = Wr.task === 1 ? '自我檢查：有沒有寫 overview（總覽主要趨勢）？有沒有比較數據、引用具體數字？有沒有避免寫個人意見？' : '自我檢查：有沒有完整回答題目的每個部分？立場是否前後一致？每段是否有一個中心句與例子？';
    res.innerHTML = `<div class="card"><b>${n} words</b>${n < min ? `<span class="zh" style="color:var(--bad)">少於 ${min} 字，真實考試會在 Task Response／Achievement 扣分。</span>` : ''}<p class="zh">${check}</p></div>${S.key && n >= 30 ? '<div class="card" id="aiw"><p class="hint">Analysing… Gemini 批改中，約 10–30 秒</p></div>' : ''}${model}`;
    examDone(30, { words: n });
    mainBtn().textContent = 'Finish · 完成'; mainBtn().onclick = closeLesson;
    res.scrollIntoView({ behavior: 'smooth' });
    if (S.key && n >= 30) {
      const task = `IELTS Academic Writing Task ${Wr.task}. ${Wr.chart ? 'The chart data (JSON): ' + JSON.stringify(Wr.chart) + '. ' : ''}Question: ${Wr.prompt}`;
      try { const j = await gemini([{ text: writePrompt(task, t.value) }]); const box = $('#aiw'); if (box) box.outerHTML = renderAI(j); }
      catch (e) { const box = $('#aiw'); if (box) box.innerHTML = `<p class="err">AI feedback failed · ${esc(e.message)}</p>`; }
    }
  };
  mainBtn().onclick = () => { const n = words(); if (n < min) sheet({ cls: 'neu', title: `Only ${n} words`, msg: `還不到 ${min} 字，確定交卷？`, btn: 'Keep writing · 繼續寫', alt: 'Submit anyway · 交卷', onAlt: submit, host: L.el }); else submit(); };
}

// 口說：照真實流程一題一畫面，考官唸題、錄音回答；全部說完才顯示回饋
function speakingExam(U, lesson) {
  const Sp = U.speaking, sink = new Map();
  const steps = [{ k: 'intro' },
    ...Sp.p1.flatMap(t => t.qs.map((q, i) => ({ k: 'q', part: 1, topic: t.topic, q, first: i === 0 }))),
    { k: 'cue' }, { k: 'q', part: 2, q: Sp.cue.followup },
    ...Sp.p3.map((q, i) => ({ k: 'q', part: 3, q: q[0], first: i === 0 })),
    { k: 'end' }];
  examShell(lesson, `<b>Speaking</b><span class="zh" id="sp">Part 1–3</span>`);
  $('.foot .main', L.el).textContent = 'Start · 開始';
  let i = 0;
  const maxSec = { 1: 40, 2: 30, 3: 75 };
  const show = () => {
    runCleanups(); stopTTS();
    const s = steps[i], st = stage(); st.scrollTop = 0;
    $('#eT').textContent = `${i}/${steps.length - 2}`;
    if (s.k === 'intro') {
      st.innerHTML = `<div class="card"><h2>Speaking test</h2><p class="hint">約 11–14 分鐘，共三個部分：</p><p>Part 1 · 日常問題（2 個主題）<br>Part 2 · 題卡：準備 1 分鐘、說最多 2 分鐘，再回答 1 題追問<br>Part 3 · 延伸討論（4 題）</p><p class="zh">考官會唸出題目，點麥克風回答，再點一次結束；按「Next」到下一題。全部說完後一起看回饋${voiceMode() === 'ai' ? '（Gemini 評分）' : voiceMode() === 'sr' ? '（目前只有語音轉文字；在 Me 頁設定 Gemini 金鑰可得到評分）' : ''}。</p></div>`;
      mainBtn().textContent = 'Start · 開始'; mainBtn().onclick = () => { i++; show(); };
      return;
    }
    if (s.k === 'end') { speakingResults(st, sink); return; }
    mainBtn().textContent = 'Next · 下一題'; mainBtn().onclick = () => { i++; show(); };
    if (s.k === 'cue') {
      const c = Sp.cue, cueText = `${c.title} You should say: ${c.points.join(', ')}, ${c.end}`;
      $('#sp').textContent = 'Part 2 · Long turn';
      st.innerHTML = `<div class="cue"><b>${esc(c.title)}</b><br>You should say:<ul>${c.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>${esc(c.end)}</div>
      <div id="prep"><div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px"><span><span class="zh" id="cp">Prepare · 準備 1 分鐘，可以寫筆記</span><span class="timer" id="ct">1:00</span></span><button class="btn2" id="cs">Ready · 準備好了</button></div>
      <textarea class="f" style="min-height:90px;margin-top:10px" placeholder="Notes · 筆記（只寫關鍵字）"></textarea></div><div id="talk"></div>`;
      say('Now, I’m going to give you a topic, and I’d like you to talk about it for one to two minutes. You have one minute to think about what you are going to say.');
      let t = 60;
      const iv = setInterval(() => { t--; const e = $('#ct'); if (!e) return; e.textContent = fmt(t); e.classList.toggle('warn', t <= 10); if (t <= 0) toTalk(); }, 1000);
      L.cleanups.push(() => clearInterval(iv));
      const toTalk = () => {
        clearInterval(iv); if (!$('#cs')) return;
        $('#cs').remove(); $('#cp').textContent = 'Speak now · 開始說，最多 2 分鐘'; $('#ct').textContent = '';
        say('All right? Remember, you have one to two minutes for this. Please start speaking now.');
        micWidget($('#talk'), { task: 'IELTS Speaking Part 2 long turn (1–2 minutes). Cue card: ' + cueText, maxSec: 120, sink });
      };
      $('#cs', st).onclick = toTalk;
      return;
    }
    $('#sp').textContent = s.part === 1 ? `Part 1 · ${s.topic}` : s.part === 2 ? 'Part 2 · Follow-up' : 'Part 3 · Discussion';
    st.innerHTML = `${s.first && s.part === 1 ? `<p class="hint">Let’s talk about <b>${esc(s.topic)}</b>.</p>` : ''}${s.first && s.part === 3 ? '<p class="hint">We’ve been talking about the topic on the card. Now I’d like to discuss some more general questions related to this.</p>' : ''}
    <div class="player"><button class="play" id="sq" aria-label="Play question">▶</button><div><b>${esc(s.q)}</b><span class="zh">${s.part === 1 ? '回答 2–4 句，約 20–30 秒' : s.part === 2 ? '簡短回答 1–2 句' : '回答 4–6 句：觀點＋理由＋例子'}</span></div></div>`;
    $('#sq', st).onclick = () => { stopTTS(); say(s.q); };
    say((s.first && s.part === 1 ? `Let's talk about ${s.topic}. ` : '') + s.q);
    micWidget(st, { task: `IELTS Speaking Part ${s.part}${s.topic ? ' (topic: ' + s.topic + ')' : ''} question: ${s.q}`, maxSec: maxSec[s.part], sink });
  };
  $('.foot .main', L.el).onclick = () => { i++; show(); };
  show();
}
async function speakingResults(st, sink) {
  $('#sp').textContent = 'Results'; $('#eT').textContent = '';
  mainBtn().disabled = true; mainBtn().textContent = 'Analysing… 分析中';
  st.innerHTML = '<p class="hint" style="margin-top:30px;text-align:center">Collecting feedback… 整理回饋中</p>';
  const list = [...sink.entries()], res = await Promise.all(list.map(([, v]) => v.p));
  const overall = res.map(r => r.j?.bands?.overall).filter(v => typeof v === 'number');
  const avg = overall.length ? (Math.round(overall.reduce((a, b) => a + b, 0) / overall.length * 2) / 2).toFixed(1) : null;
  st.innerHTML = `<div class="card score"><div class="stats"><div><b>${list.length}</b>answers<span class="zh">回答題數</span></div><div><b>${avg || '—'}</b>band<span class="zh">${avg ? '預估 Band（各題平均）' : '設定 Gemini 金鑰才有評分'}</span></div><div><b>${fmt(Math.round((Date.now() - L.t0) / 1000))}</b>time<span class="zh">用時</span></div></div></div>
  ${list.length ? list.map(([task, v], k) => `<details class="card" ${k ? '' : 'open'}><summary><b>${esc(task.replace(/^IELTS Speaking /, '').replace(/ question:/, ':').slice(0, 120))}</b></summary>${v.audio || ''}${res[k].html}</details>`).join('') : '<p class="zh" style="text-align:center">這次沒有錄到任何回答。</p>'}`;
  examDone(30, { answers: list.length, band: avg });
  mainBtn().disabled = false; mainBtn().textContent = 'Finish · 完成'; mainBtn().onclick = closeLesson;
}

// 啟動：先讀單元清單；讀不到時顯示錯誤，可重試
function boot() {
  scr.innerHTML = '<p class="zh" style="margin-top:40px;text-align:center">Loading…</p>';
  loadIndex().then(() => go(location.hash === '#path' ? 'path' : 'today')).catch(() => {
    scr.innerHTML = `<h1>Offline</h1><p class="zh">課程清單讀不到，請確認網路後重試。</p><button class="big" id="retry"><span class="ic">↻</span><span><b>Try again</b><span class="zh">重新讀取</span></span></button>`;
    $('#retry').onclick = boot;
  });
}
boot();
}
