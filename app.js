/* IELTS Climb：雅思學習 PWA（不用框架的 SPA，包在一個區塊裡）
   畫面：Today／Path／Review／Me 四個分頁；關卡以全螢幕覆蓋，一題一畫面。
   資料：localStorage 'ielts-climb-v2'（進度、間隔複習、XP、設定、Gemini 金鑰）。
   語音：播放用裝置內建語音；回答錄音時，有 Gemini 金鑰就錄音送 Gemini 評分，沒有金鑰就用 Web Speech API 轉文字。 */
{
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app'), scr = $('#scr');
const KEY = 'ielts-climb-v2';
const DEFAULTS = { done: {}, srs: {}, xpDay: {}, xp: 0, streak: 0, last: '', shift: 0, target: '6.5', theme: 'auto', sound: true, vib: true, essay: '', key: '', model: 'gemini-3.5-flash' };
let S = {};
try { S = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { }
S = Object.assign({}, DEFAULTS, S);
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

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });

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

// 錄音元件：Part 1、Part 2、Part 3 共用。mode 'ai'＝錄音送 Gemini；'sr'＝語音辨識轉文字
function micWidget(host, { task, maxSec = 60, onDone }) {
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
      st.innerHTML = 'Analysing…<span class="zh">Gemini 分析中，約 5–20 秒</span>';
      fb.innerHTML = audio;
      try { const j = await gemini([{ text: speakPrompt(task, secs) }, { inline_data: { mime_type: blob.type || 'audio/webm', data: await b64(blob) } }]); fb.innerHTML = audio + renderAI(j); }
      catch (e) { fb.innerHTML = audio + `<p class="err">AI feedback failed · ${esc(e.message)}</p>`; }
    } else {
      const text = await sr.stop(); sr = null;
      live.textContent = '';
      fb.innerHTML = localStats(text, secs);
    }
    state = 'done'; btn.disabled = false; idle(true); onDone && onDone();
  }
  btn.onclick = () => { if (state === 'rec') end(); else if (state !== 'busy') begin(); };
}

// ---------- 課程內容：單元 1 ----------
// [單字, 中文, 英文解釋, 搭配詞, 例句, 同義替換]
const W = [
  ['mitigate', '減輕（負面影響）', 'to make something bad less severe', 'mitigate the effects of', 'Planting trees can help mitigate the effects of rising temperatures.', 'reduce'],
  ['density', '密度', 'the number of people or things in an area', 'population density', 'High population density puts pressure on public services.', 'concentration'],
  ['infrastructure', '基礎建設', 'the basic systems a city needs, such as roads and water', 'invest in infrastructure', 'The government plans to invest heavily in infrastructure.', 'public facilities'],
  ['sustainable', '永續的', 'able to continue without damaging the environment', 'sustainable development', 'Cycling is a more sustainable way to commute.', 'environmentally friendly'],
  ['exacerbate', '使惡化', 'to make a problem worse', 'exacerbate the problem', 'Dark roofs exacerbate the problem by absorbing heat.', 'aggravate'],
  ['implement', '實施', 'to put a plan or decision into action', 'implement a policy', 'Several cities have implemented congestion charges.', 'carry out'],
  ['substantial', '大量的；可觀的', 'large in amount or importance', 'a substantial increase', 'There has been a substantial increase in car ownership.', 'considerable'],
  ['vulnerable', '易受傷害的', 'easily harmed or affected', 'vulnerable groups', 'Elderly residents are particularly vulnerable to heatwaves.', 'at risk']];
const others = (i, k) => shuffle(W.filter((_, j) => j !== i)).slice(0, 3).map(x => x[k]);
const spellQ = (x, kind) => ({ t: 'spell', kind, prompt: x[2], zh: x[1], a: x[0], hint: x[0][0] + ' _'.repeat(x[0].length - 1), why: esc(x[4]), word: x[0] });
function vocabQs() {
  const q = [{ t: 'cards' }, { t: 'pron', word: 'infrastructure' }, { t: 'pron', word: 'vulnerable' }];
  W.forEach((w, i) => {
    if (i % 3 === 0) q.push({ t: 'mcq', kind: 'Paraphrase · 同義替換', prompt: 'Which phrase could replace the word in bold?', quote: esc(w[4]).replace(new RegExp(w[0] + '\\w*', 'i'), m => '<b>' + m + '</b>'), opts: shuffle([w[5], ...others(i, 5)]), a: w[5], why: `<b>${w[0]}</b> ≈ ${w[5]}。雅思閱讀和聽力常把原文換成同義說法。`, word: w[0] });
    else if (i % 3 === 1) q.push({ t: 'mcq', kind: 'Collocation · 搭配詞', prompt: 'Complete the natural collocation.', quote: w[3].replace(w[0], '_____'), opts: shuffle([w[0], ...others(i, 0)]), a: w[0], why: `常見搭配：<b>${w[3]}</b>`, word: w[0] });
    else q.push(spellQ(w, 'Spelling · 拼字'));
  });
  return q;
}
const PASS = [
  ['A', 'On a summer afternoon, the centre of a large city can be several degrees warmer than the surrounding countryside. This phenomenon, known as the urban heat island effect, was first documented in London in the early nineteenth century by the amateur scientist Luke Howard, who compared temperature records taken inside and outside the capital.'],
  ['B', 'The causes are well understood. Asphalt, concrete and dark roofing materials absorb solar radiation during the day and release it slowly at night, which is why the difference between urban and rural temperatures is often greatest after sunset. Tall buildings also trap heat and reduce wind speed, while air conditioners, vehicles and factories add waste heat of their own.'],
  ['C', 'The consequences extend far beyond discomfort. Higher temperatures increase demand for electricity, which in turn raises emissions if that power comes from fossil fuels. More seriously, extreme heat is linked to rising hospital admissions, with older people and those living alone facing the greatest risk.'],
  ['D', 'Cities have responded in a variety of ways. Some have introduced “cool roof” programmes, coating rooftops in reflective paint; others have expanded parks and planted street trees, which provide shade and cool the air through evaporation. Critics point out, however, that green spaces require long-term maintenance budgets, and that new parks can push up nearby property prices, displacing the low-income residents who most need relief from the heat.']];
const TF = ['TRUE', 'FALSE', 'NOT GIVEN'];
const readingQs = () => [
  { t: 'tfng', stmt: 'The urban heat island effect was first recorded in London.', a: 'TRUE', why: 'A 段：first documented in London。' },
  { t: 'tfng', stmt: 'Luke Howard was employed as a professional meteorologist.', a: 'FALSE', why: 'A 段說他是 amateur（業餘）scientist，和 professional 矛盾。' },
  { t: 'tfng', stmt: 'The temperature gap between city and countryside is usually largest at midday.', a: 'FALSE', why: 'B 段：often greatest after sunset。' },
  { t: 'tfng', stmt: 'Air pollution makes the heat island effect stronger.', a: 'NOT GIVEN', why: '文中只提到 waste heat（廢熱），沒有提到空氣污染的影響。' },
  { t: 'tfng', stmt: 'Cool roof programmes have been more effective than tree planting.', a: 'NOT GIVEN', why: 'D 段只列出兩種做法，沒有比較成效。' },
  { t: 'tfng', stmt: 'New parks may cause some poorer residents to move away.', a: 'TRUE', why: 'D 段：displacing the low-income residents。' },
  { t: 'para', stmt: 'Which paragraph describes the effects on health and energy use?', a: 'C', why: 'C 段：electricity demand 與 hospital admissions。' },
  { t: 'para', stmt: 'Which paragraph explains why cities heat up?', a: 'B', why: 'B 段開頭：The causes are well understood。' }];
// [說話者 0＝館員 1＝學生, 台詞]
const SCRIPT = [[0, 'Good morning, Central Library, how can I help?'], [1, 'Hi, I would like to book a group study room for next week, please.'], [0, 'Certainly. Can I take your name?'], [1, 'Yes, it is Harriet Coleman. That is C, O, L, E, M, A, N.'], [0, 'Thank you. And your student number?'], [1, 'It is 4 7 2 9 1 6.'], [0, 'Lovely. Which day were you thinking of?'], [1, 'Is Thursday possible? The fourteenth of March.'], [0, 'Let me check. Thursday is fully booked in the morning, but I can offer you the afternoon, from two o\'clock.'], [1, 'That is fine. There will be six of us.'], [0, 'Then I will put you in Room B12, on the second floor. It has a large screen you can connect a laptop to.'], [1, 'Perfect. Do we need to bring anything?'], [0, 'Just your student card. And please note the room must be cancelled at least twenty-four hours in advance, otherwise you will be charged a fee of five pounds.'], [1, 'Got it. Thanks very much.']];
// [欄位, 標準答案, 可接受的寫法（小寫）]
const FORM = [['Surname', 'Coleman', ['coleman']], ['Student no.', '472916', ['472916']], ['Date', '14 March', ['14 march', '14th march', 'march 14', 'march 14th', '14th of march', 'fourteenth of march', 'the fourteenth of march']], ['Start time', '2 pm', ['2', '2pm', '2 pm', '2:00', '2.00', 'two', 'two o\'clock', '2 o\'clock', '14:00', '2:00 pm', '2:00pm']], ['Group size', '6', ['6', 'six']], ['Room', 'B12', ['b12']], ['Late fee', '£5', ['£5', '5', 'five pounds', '5 pounds', '£5.00', '5.00', '5 pound']]];
const listeningQs = () => [{ t: 'form', label: 'Library booking form' },
  { t: 'mcq', kind: 'Detail · 細節', prompt: 'Why can’t the student have the room on Thursday morning?', opts: ['It is fully booked', 'The library is closed', 'The screen is broken', 'It is too small for six people'], a: 'It is fully booked', why: 'Librarian：Thursday is fully booked in the morning。' }];
const PROMPT = 'Some people believe that the best way to reduce traffic congestion in cities is to make public transport free. Others think this would not solve the problem. Discuss both views and give your own opinion.';
const writingQs = () => [
  { t: 'rewrite', kind: 'Rewrite · 句子改寫', prompt: 'Rewrite the sentence using <b>exacerbate</b>.', quote: 'Cars make air pollution in cities worse.', must: [/exacerbat/], model: 'Cars exacerbate air pollution in cities.', tip: '用學術動詞取代 make … worse，是拉高 Lexical Resource 最快的方法。' },
  { t: 'rewrite', kind: 'Combine · 句子合併', prompt: 'Join the two sentences with <b>whereas</b>.', quote: 'Some people drive to work. Others prefer public transport.', must: [/whereas/], model: 'Some people drive to work, whereas others prefer public transport.', tip: 'whereas 表對比，前面通常加逗號。' },
  { t: 'mcq', kind: 'Thesis · 主題句', prompt: 'Which is the strongest thesis statement for this Task 2 question?', quote: PROMPT, opts: ['Public transport is very good and many people like it.', 'While free public transport could ease congestion, I believe it must be combined with road pricing to have a lasting effect.', 'In this essay I will talk about public transport.', 'Traffic is a big problem in the world today.'], a: 'While free public transport could ease congestion, I believe it must be combined with road pricing to have a lasting effect.', why: '好的主題句同時回應兩方觀點，並清楚表達自己的立場（Task Response）。' },
  { t: 'thesis', kind: 'Your turn · 換你寫', prompt: 'Write your own introduction (2 sentences): paraphrase the question, then give your position.', quote: PROMPT, min: 25, model: 'It is often argued that abolishing public transport fares would be the most effective way to relieve urban gridlock. Although this policy could attract some drivers, I would contend that it is unlikely to succeed unless it is accompanied by measures that discourage car use.' },
  { t: 'essay' }];
const CUE = 'Describe a place in your city that you think should be improved. You should say: where it is, what it is like now, what changes you would make, and explain why these changes would be beneficial.';
const P3 = [['Who should be responsible for improving public spaces — the government or local residents?', 'Both: government funds & plans; residents give feedback and maintain community spaces.'], ['Do you think cities in the future will have more green space or less?', 'More, because of heatwaves — but land prices make it hard in dense areas.'], ['Why do some urban development projects fail to benefit ordinary people?', 'Rising property prices can push out low-income residents (gentrification).']];
const speakingQs = () => [
  { t: 'mcq', kind: 'Part 1 · 自然回答', prompt: 'Examiner: “Do you like the city you live in?” Which answer would score higher?', opts: ['Yes.', 'Yes, I like it. It is good.', 'Mostly, yes. It’s incredibly convenient, although it can get unbearably humid in summer.', 'I like my city because my city is a city that I like.'], a: 'Mostly, yes. It’s incredibly convenient, although it can get unbearably humid in summer.', why: '直接回答＋理由＋一點轉折（although），自然又不冗長。' },
  { t: 'say', kind: 'Part 1 · Your answer', q: 'Do you like the city you live in? Why or why not?' },
  { t: 'mcq', kind: 'Useful language · 實用句型', prompt: 'Complete: “If it were up to me, I___ add far more trees.”', opts: ['’d', '’ll', 'am', 'was'], a: '’d', why: 'If it were … , I would（I’d）…：假設語氣，Part 2 說「我會怎麼改」很好用。' },
  { t: 'say', kind: 'Part 1 · Your answer', q: 'How do you usually get around your city?' },
  { t: 'cue' }, { t: 'self' }, { t: 'p3' }];
const LESSONS = [
  { id: 'v', name: 'Vocabulary', zh: '學術字彙＋發音', ic: 'Aa', min: 6, qs: vocabQs },
  { id: 'r', name: 'Reading', zh: '閱讀 T/F/NG', ic: 'R', min: 8, qs: readingQs },
  { id: 'l', name: 'Listening', zh: '聽力 Section 1', ic: 'L', min: 6, qs: listeningQs },
  { id: 'w', name: 'Writing', zh: '微寫作＋Task 2', ic: 'W', min: 10, qs: writingQs },
  { id: 's', name: 'Speaking', zh: '口說 Part 1–3', ic: 'S', min: 10, qs: speakingQs }];
const unlocked = i => i === 0 || !!S.done[LESSONS[i - 1].id];
const nextLesson = () => LESSONS.find((l, i) => unlocked(i) && !S.done[l.id]) || null;

// ---------- 間隔複習：答對升一級（1→3→7→14→30 天），答錯回到第一級 ----------
const BOX = [1, 3, 7, 14, 30];
function srsMark(w, ok) { const c = S.srs[w] || { box: -1, due: 0 }; c.box = ok ? Math.min(c.box + 1, BOX.length - 1) : 0; c.due = now() + BOX[c.box] * DAY; S.srs[w] = c; }
const dueWords = () => Object.keys(S.srs).filter(w => S.srs[w].due <= now());
const reviewQs = list => list.map((w, n) => { const i = W.findIndex(x => x[0] === w), x = W[i]; return n % 2 ? spellQ(x, 'Review · 複習拼字') : { t: 'mcq', kind: 'Review · 複習', prompt: `Which word means “${x[2]}”?`, opts: shuffle([x[0], ...others(i, 0)]), a: x[0], why: esc(x[4]), word: x[0] }; });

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
  const msg = xp >= GOAL ? ['Goal smashed! Keep the streak going.', '今天目標達成！'] : due ? [`${due} words are waiting for review.`, '有字該複習了，先熱身一下。'] : ['Ready for today’s climb?', '準備好今天的進度了嗎？'];
  scr.innerHTML = `<h1>Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}</h1><span class="zh">目標 Band ${esc(S.target)} · 每天約 15 分鐘</span>
  <div class="hero">${mascot()}<div class="bubble">${msg[0]}<span class="zh">${msg[1]}</span></div></div>
  <div class="chips"><div class="chip"><b>🔥 ${st}</b><small>day streak · 連續天數</small></div><div class="chip"><b>${S.xp}</b><small>total XP · 總經驗</small></div></div>
  <div class="card" style="display:flex;gap:14px;align-items:center">${ring(xp)}<div><h2>Daily goal</h2><span class="zh">今日目標 ${xp} / ${GOAL} XP</span></div></div>
  <p class="sect">TODAY’S LESSON · 今日混合課</p>
  <button class="big" id="dGo"><span class="ic">▶</span><span><b>${nx ? 'Start today’s lesson' : 'Unit 1 complete!'}</b><span class="zh">${nx ? (due ? `熱身複習 ${Math.min(due, 4)} 題 → ` : '') + nx.name + ' · ' + nx.zh + ' · 約 ' + (nx.min + (due ? 2 : 0)) + ' 分鐘' : '單元 1 全部完成，可以去複習或重練任一關'}</span></span></button>
  <p class="sect">PRACTISE BY SKILL · 自選練習</p>
  ${LESSONS.map((l, i) => `<button class="big alt" data-l="${i}" ${unlocked(i) ? '' : 'aria-disabled="true"'}><span class="ic">${unlocked(i) ? l.ic : '🔒'}</span><span><b>${l.name}</b><span class="zh">${l.zh}${S.done[l.id] ? ' · ✓ 完成' : ''}</span></span></button>`).join('')}`;
  $('#dGo').onclick = () => { if (!nx) { go('review'); return; } start(nx, reviewQs(dueWords().slice(0, 4))); };
  $$('[data-l]').forEach(b => b.onclick = () => { const i = +b.dataset.l; if (!unlocked(i)) { toast('Finish the previous lesson first · 先完成上一關'); sfx.bad(); return; } start(LESSONS[i]); });
}
function path() {
  scr.innerHTML = `<div class="unit"><span class="zh">UNIT 1 · 單元 1</span><h2>Cities &amp; Climate</h2><span class="zh">都市與氣候 · ${LESSONS.filter(l => S.done[l.id]).length}/5 完成</span></div>
  <div class="path">${LESSONS.map((l, i) => `<button class="node ${S.done[l.id] ? 'done' : unlocked(i) ? '' : 'lock'}" data-n="${i}"><span class="dot">${S.done[l.id] ? '✓' : unlocked(i) ? l.ic : '🔒'}</span>${l.name}<span class="zh">${l.zh}</span></button>`).join('')}</div>
  <div class="unit" style="background:var(--soft);color:var(--muted)"><span class="zh">UNIT 2 · 單元 2</span><h2>Education &amp; Work</h2><span class="zh">教育與工作 · 製作中</span></div>`;
  $$('[data-n]').forEach(b => b.onclick = () => { const i = +b.dataset.n; if (!unlocked(i)) { toast('Locked · 先完成上一關'); sfx.bad(); return; } start(LESSONS[i]); });
}
function review() {
  const d = dueWords(), all = Object.keys(S.srs);
  scr.innerHTML = `<h1>Review</h1><span class="zh">間隔複習：答對隔 1→3→7→14→30 天再出現，答錯隔天就回來</span>
  <button class="big" id="rv" ${d.length ? '' : 'disabled'}><span class="ic">↻</span><span><b>${d.length ? `Review ${d.length} word${d.length > 1 ? 's' : ''}` : 'Nothing due today'}</b><span class="zh">${d.length ? '今天到期的單字' : '今天沒有到期的單字'}</span></span></button>
  <p class="sect">MY WORDS · 我的單字 (${all.length})</p>
  <div class="card">${all.length ? all.map(w => { const c = S.srs[w], days = Math.max(0, Math.ceil((c.due - now()) / DAY)), x = W.find(y => y[0] === w); return `<div class="set"><span><b>${esc(w)}</b><span class="zh">${x ? x[1] : ''}</span></span><span class="zh" style="text-align:right">Level ${c.box + 1}<br>${days ? days + ' 天後' : '今天'}</span></div>`; }).join('') : '<span class="zh">完成 Vocabulary 關卡後，單字會加進來。</span>'}</div>`;
  if (d.length) $('#rv').onclick = () => start({ id: 'rev', name: 'Review', zh: '複習', review: true }, reviewQs(d));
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
   <div class="set"><span>Reset progress<span class="zh">清除所有進度（保留金鑰）</span></span><button class="btn2" id="mR" style="color:var(--bad)">Reset</button></div></div>`;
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
function start(lesson, pre = []) {
  stopTTS();
  const qs = [...pre, ...(lesson.qs ? lesson.qs() : [])];
  L = { lesson, qs, i: 0, ok: 0, graded: 0, miss: [], t0: Date.now(), played: false, cleanups: [] };
  const el = document.createElement('div'); el.className = 'lesson';
  el.innerHTML = `<div class="lt"><button class="x" aria-label="Quit">✕</button><div class="bar"><i></i></div></div><div class="stage"></div><div class="foot"><button class="main" disabled>Check</button></div>`;
  app.append(el); L.el = el;
  $('.x', el).onclick = quit;
  history.pushState({ lesson: 1 }, '');
  render();
}
function closeLesson() { runCleanups(); stopTTS(); L.el.remove(); L = null; history.back(); go(tab); }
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
  if (!r.neutral) { L.graded++; if (r.ok) { L.ok++; sfx.ok(); } else { sfx.bad(); L.miss.push(q); } if (q.word) srsMark(q.word, r.ok); }
  sheet({ cls: r.neutral ? 'neu' : r.ok ? 'ok' : 'bad', title: r.neutral ? (r.title || 'Compare with a model') : r.ok ? pick(['Nice!', 'Spot on!', 'Exactly!', 'Great!']) : 'Not quite', msg: r.msg || '', btn: 'Continue · 繼續', onBtn: next, host: L.el });
}
function next() { L.i++; if (L.i >= L.qs.length) finish(); else render(); }
function finish() {
  runCleanups(); stopTTS();
  const l = L.lesson, acc = L.graded ? Math.round(L.ok / L.graded * 100) : 100, sec = Math.round((Date.now() - L.t0) / 1000), xp = 10 + L.ok * 5;
  if (l.id === 'v') W.forEach(w => { if (!S.srs[w[0]]) srsMark(w[0], true); });
  if (!l.review) S.done[l.id] = true;
  addXp(xp); sfx.win();
  $('.bar i', L.el).style.width = '100%';
  stage().innerHTML = `<div style="margin:auto 0;text-align:center"><div style="display:grid;place-items:center">${mascot()}</div><h1>${acc >= 80 ? 'Lesson complete!' : 'Done — keep at it!'}</h1><span class="zh">${l.name} · ${l.zh} 完成</span>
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
// 閱讀：上方文章、下方題目，中間的拖把可調整高度（記住高度與捲動位置）；點句子可反白
function passageUI(st) {
  const sp = document.createElement('div'); sp.className = 'split';
  sp.innerHTML = `<div class="pane" style="height:${S.paneH || 42}dvh"><h2 style="font-family:Manrope;margin-top:4px">The Heat in Our Cities</h2>${PASS.map(p => `<p><span class="pl">${p[0]}</span>${p[1].split(/(?<=[.;])\s+/).map(s => `<s>${esc(s)}</s>`).join(' ')}</p>`).join('')}</div><div class="handle" aria-label="Drag to resize"><i></i></div><div class="qa"></div>`;
  st.append(sp);
  const pane = $('.pane', sp), h = $('.handle', sp);
  $$('s', pane).forEach((s, i) => { if (L.hl && L.hl.has(i)) s.classList.add('hl'); s.onclick = () => { L.hl = L.hl || new Set(); s.classList.toggle('hl') ? L.hl.add(i) : L.hl.delete(i); }; });
  h.onpointerdown = e => {
    h.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = pane.getBoundingClientRect().height, vh = innerHeight / 100;
    h.onpointermove = ev => { const v = Math.min(70, Math.max(14, (h0 + ev.clientY - y0) / vh)); pane.style.height = v + 'dvh'; S.paneH = Math.round(v); };
    h.onpointerup = () => { h.onpointermove = null; save(); };
  };
  if (L.paneTop != null) pane.scrollTop = L.paneTop;
  pane.onscroll = () => { L.paneTop = pane.scrollTop; };
  return $('.qa', sp);
}
const T = {
  cards: {
    render(q, st) {
      st.innerHTML = `<div class="kind">New words · 新單字</div><p class="prompt">Swipe through 8 academic words<span class="zh">左右滑動看單字卡，點 ▶ 聽英式發音</span></p>
      <div class="deck">${W.map((w, i) => `<div class="wc"><div class="w">${w[0]}<button class="play" data-p="${i}" aria-label="Play">▶</button></div><div class="zh" style="font-size:15px">${w[1]}</div><div class="hint">${w[2]}</div><div style="margin-top:10px"><span class="pill">${w[3]}</span><span class="pill">≈ ${w[5]}</span></div><div class="ex">${w[4]}</div></div>`).join('')}</div><div class="dots">${W.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>`;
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
      const x = W.find(w => w[0] === q.word);
      st.innerHTML = `<div class="kind">Pronunciation · 發音</div><p class="prompt">Say this word out loud<span class="zh">先聽示範，再點麥克風唸出來</span></p><div class="pron">${q.word}</div><div class="zh" style="text-align:center">${x[1]}</div><div style="display:grid;place-items:center;margin-top:12px"><button class="play" id="pp" aria-label="Play">▶</button></div><div class="micw"><button class="mic" id="pm" aria-label="Speak">${micSvg}</button><div class="mstat" id="ps"></div></div><button class="ghost" id="pk">Can’t speak now · 現在不方便說</button>`;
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
            const ok = new RegExp('\\b' + q.word.slice(0, -1)).test(heard.toLowerCase());
            if (ok) { L.ans = 'ok'; s.innerHTML = `Heard: “${esc(heard)}” ✓`; ready(true, 'Check'); mainBtn().click(); }
            else { s.innerHTML = `Heard: “${esc(heard) || '…'}”<span class="zh">${L.tries >= 2 ? '還是不太對，可以按 Check 看提示' : '再試一次，放慢一點、重音放對'}</span>`; if (L.tries >= 2) { L.ans = 'bad'; ready(true, 'Check'); } }
          } });
        } catch (e) { m.classList.remove('on'); s.textContent = '語音辨識無法啟動'; return; }
        L.cleanups.push(() => handle && handle.stop());
      };
    },
    grade(q) {
      if (L.ans === 'skip') return { skipSheet: true };
      const ok = L.ans === 'ok', tip = { infrastructure: '重音在第一音節：IN-fra-struc-ture', vulnerable: '重音在第一音節：VUL-ner-a-ble，中間的 ner 輕輕帶過' }[q.word] || '';
      return { ok, msg: (ok ? 'Clear pronunciation. ' : '') + `<span class="zh">${tip}</span>` };
    }
  },
  mcq: {
    render(q, st) { st.innerHTML = head(q); optsUI(st, q.opts); },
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
  },
  tfng: {
    render(q, st) { const qa = passageUI(st), n = L.qs.filter(x => x.t === 'tfng' || x.t === 'para').indexOf(q) + 1; qa.innerHTML = `<div class="kind">True / False / Not Given · ${n}/8</div><p class="prompt" style="font-size:17px">${esc(q.stmt)}</p>`; optsUI(qa, TF, 'row3'); },
    grade(q) { const ok = L.ans === q.a; markOpts($('.qa', stage()), q.a); return { ok, msg: (ok ? '' : `Answer: <b>${q.a}</b><br>`) + q.why }; }
  },
  para: {
    render(q, st) { const qa = passageUI(st); qa.innerHTML = `<div class="kind">Matching · 段落配對</div><p class="prompt" style="font-size:17px">${esc(q.stmt)}</p>`; optsUI(qa, ['A', 'B', 'C', 'D'], 'row4'); },
    grade(q) { const ok = L.ans === q.a; markOpts($('.qa', stage()), q.a); return { ok, msg: (ok ? '' : `Answer: <b>${q.a}</b><br>`) + q.why }; }
  },
  form: {
    render(q, st) {
      st.innerHTML = `<div class="kind">Listening · Section 1</div><div class="player"><button class="play" id="lp" aria-label="Play">▶</button><div><b>Booking a study room</b><span class="zh" id="ls">考試模式：只能播一次，邊聽邊填</span></div></div>
      <p class="hint">Write <b>NO MORE THAN TWO WORDS AND/OR A NUMBER</b>.<span class="zh">人名、數字、日期要拼對</span></p>
      <div class="card" style="margin-top:8px"><b>Library room booking form</b><div class="formq">${FORM.map((f, i) => `<label for="g${i}">${i + 1}. ${f[0]}</label><input class="f" id="g${i}" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" style="padding:10px"><div class="ans hide"></div>`).join('')}</div></div>`;
      $('#lp', st).onclick = () => {
        if (L.played) { toast('Exam mode: one play only · 只能播一次'); return; }
        L.played = true; $('#lp', st).textContent = '♪'; $('#ls', st).textContent = 'Playing… 播放中';
        SCRIPT.forEach((l, i) => say(l[1], { v: l[0], onend: i === SCRIPT.length - 1 ? () => { const s = $('#ls'); if (s) s.textContent = 'Finished · 播放結束，檢查拼字後送出'; } : null }));
      };
      $$('input', st).forEach((inp, i, all) => {
        inp.oninput = () => ready(all.some(x => x.value.trim()));
        inp.onfocus = () => setTimeout(() => inp.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
        inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); (all[i + 1] || inp).focus(); } };
      });
      ready(false, 'Submit answers · 送出');
    },
    grade() {
      stopTTS(); let n = 0;
      $$('.formq input', stage()).forEach((inp, i) => {
        const f = FORM[i], v = inp.value.trim().toLowerCase().replace(/\s+/g, ' ').replace(/\.$/, ''), ok = f[2].includes(v) || f[2].includes(v.replace(/\s/g, ''));
        if (ok) n++; else { const a = inp.nextElementSibling; a.textContent = '→ ' + f[1]; a.classList.remove('hide'); }
        inp.classList.add(ok ? 'ok' : 'bad'); inp.disabled = true;
      });
      // 表格的 7 格各算一題：submit 會再加 1 題，所以這裡先加 6
      L.graded += FORM.length - 1; L.ok += n - (n === FORM.length ? 1 : 0);
      return { ok: n === FORM.length, msg: `<b>${n} / ${FORM.length}</b> correct<details style="margin-top:8px"><summary>Transcript · 逐字稿</summary>${SCRIPT.map(l => `<p class="hint" style="margin:4px 0"><b>${l[0] ? 'Student' : 'Librarian'}:</b> ${esc(l[1])}</p>`).join('')}</details>` };
    }
  },
  rewrite: {
    render(q, st) { st.innerHTML = head(q) + `<textarea class="f" id="rw" style="min-height:110px" autocapitalize="sentences" placeholder="Type your sentence"></textarea>`; const t = $('#rw', st); t.oninput = () => ready(t.value.trim().split(/\s+/).length >= 3); },
    grade(q) { const v = $('#rw', stage()).value.toLowerCase(), ok = q.must.every(r => r.test(v)); $('#rw', stage()).disabled = true; return { ok, msg: `Model: <i>${esc(q.model)}</i><br><span class="zh">${q.tip}</span>` }; }
  },
  thesis: {
    render(q, st) {
      st.innerHTML = head(q) + `<textarea class="f" id="th" autocapitalize="sentences" placeholder="It is often argued that…"></textarea><div class="hint" id="thc">0 / ${q.min} words</div>`;
      const t = $('#th', st);
      t.oninput = () => { const n = (t.value.match(/[A-Za-z']+/g) || []).length; $('#thc').textContent = `${n} / ${q.min} words`; ready(n >= q.min, S.key ? 'Get AI feedback · AI 批改' : 'Check'); };
    },
    grade(q) {
      const t = $('#th', stage()); t.disabled = true;
      const model = `<h4 style="margin:0 0 4px">Model · 參考範例</h4><i>${esc(q.model)}</i>`;
      if (!S.key) return { neutral: true, msg: model + '<div class="hint">自我檢查：有沒有改寫題目？立場是否清楚？有沒有用到 although / while 這類讓步句？</div>' };
      return gemini([{ text: writePrompt('IELTS Writing Task 2 introduction only. Question: ' + PROMPT, t.value) }]).then(j => ({ neutral: true, title: 'AI feedback', msg: renderAI(j) + `<div class="ai">${model}</div>` }));
    }
  },
  essay: {
    render(q, st) {
      st.innerHTML = `<div class="kind">Task 2 · Full essay (optional)</div><p class="prompt" style="font-size:17px">Write at least 250 words in 40 minutes.<span class="zh">完整作文可以先跳過，草稿會自動保存，之後回來接著寫</span></p><div class="quote" style="font-size:15px">${PROMPT}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span class="timer" id="et" style="font-size:32px">40:00</span><button class="btn2" id="es">Start timer</button></div>
      <textarea class="f" id="ess" style="min-height:240px;margin-top:10px" autocapitalize="sentences">${esc(S.essay)}</textarea><div class="hint" id="ec"></div>`;
      const t = $('#ess', st);
      const count = () => {
        const w = t.value.match(/[A-Za-z']+/g) || [], s = t.value.split(/[.!?]+/).filter(x => x.trim().split(/\s+/).length > 2).length;
        $('#ec').textContent = `${w.length} / 250 words · ${s} sentences · avg ${s ? Math.round(w.length / s) : 0} words/sentence`;
        ready(true, w.length >= 250 ? (S.key ? 'Submit for AI marking · 送 AI 批改' : 'Submit essay · 送出') : 'Skip for now · 先跳過');
        S.essay = t.value; save();
      };
      t.oninput = count; count();
      let left = 2400, iv = null;
      L.cleanups.push(() => clearInterval(iv));
      $('#es', st).onclick = () => {
        if (iv) { clearInterval(iv); iv = null; $('#es').textContent = 'Resume'; return; }
        $('#es').textContent = 'Pause';
        iv = setInterval(() => { left--; const e = $('#et'); if (!e) return; e.textContent = fmt(left); e.classList.toggle('warn', left < 300); if (left <= 0) { clearInterval(iv); iv = null; toast('Time’s up · 時間到'); } }, 1000);
      };
    },
    grade() {
      const n = (S.essay.match(/[A-Za-z']+/g) || []).length;
      if (n < 250) return { skipSheet: true };
      if (!S.key) return { neutral: true, title: 'Essay saved', msg: '在 Me 頁設定 Gemini 金鑰，就能依四項評分標準批改。' };
      return gemini([{ text: writePrompt('IELTS Writing Task 2 full essay. Question: ' + PROMPT, S.essay) }]).then(j => ({ neutral: true, title: 'AI marking', msg: renderAI(j) }));
    }
  },
  say: {
    render(q, st) {
      st.innerHTML = `<div class="kind">${q.kind}</div><div class="player"><button class="play" id="sq" aria-label="Play question">▶</button><div><b>${esc(q.q)}</b><span class="zh">考官提問，回答 2–4 句（約 20–30 秒）</span></div></div>`;
      $('#sq', st).onclick = () => { stopTTS(); say(q.q); };
      say(q.q);
      micWidget(st, { task: 'IELTS Speaking Part 1 question: ' + q.q, maxSec: 45 });
      ready(true, 'Continue · 繼續');
    },
    grade: () => ({ skipSheet: true })
  },
  cue: {
    render(q, st) {
      st.innerHTML = `<div class="kind">Speaking · Part 2</div><div class="cue"><b>Describe a place in your city that you think should be improved.</b><br>You should say:<ul><li>where it is</li><li>what it is like now</li><li>what changes you would make</li></ul>and explain why these changes would be beneficial.</div>
      <div id="cuePrep"><div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px"><span><span class="zh" id="cp">Prepare · 準備 1 分鐘</span><span class="timer" id="ct">1:00</span></span><button class="btn2" id="cs">Start</button></div>
      <textarea class="f" style="min-height:100px;margin-top:12px" placeholder="Notes: keywords only · 只寫關鍵字"></textarea></div><div id="cueSpeak"></div>`;
      let t = 60, iv = null;
      L.cleanups.push(() => clearInterval(iv));
      const toSpeak = () => {
        clearInterval(iv); iv = null;
        $('#cp').textContent = 'Your turn · 換你說，最多 2 分鐘'; $('#ct').textContent = ''; $('#cs').remove();
        sfx.ok(); say('Please start speaking now.');
        micWidget($('#cueSpeak'), { task: 'IELTS Speaking Part 2 long turn (1–2 minutes). Cue card: ' + CUE, maxSec: 120, onDone: () => ready(true, 'Continue · 繼續') });
      };
      $('#cs', st).onclick = () => {
        if (iv) { toSpeak(); return; }
        $('#cs').textContent = 'Ready · 準備好了';
        iv = setInterval(() => { t--; const e = $('#ct'); if (!e) return; e.textContent = fmt(t); e.classList.toggle('warn', t <= 10); if (t <= 0) toSpeak(); }, 1000);
      };
      ready(true, 'Skip · 跳過');
    },
    grade: () => ({ skipSheet: true })
  },
  self: {
    render(q, st) {
      const C = ['I kept talking for the full 2 minutes', 'I covered all four points on the card', 'Fewer than 3 long pauses or “um”s', 'I used at least 2 advanced phrases'], Z = ['說滿 2 分鐘沒有停', '四個提示點都有講到', '長停頓或 um 少於 3 次', '用了至少 2 個進階說法'];
      st.innerHTML = `<div class="kind">Self-check · 自評</div><p class="prompt">How did it go?</p>${C.map((c, i) => `<label class="check"><input type="checkbox">${c}<span class="zh">${Z[i]}</span></label>`).join('')}`;
      ready(true, 'Continue · 繼續');
    },
    grade() {
      const n = $$('.check input:checked', stage()).length;
      return { neutral: true, title: ['Start with fluency', 'Fluency first', 'Getting there', 'Around Band 6 fluency', 'Band 7 territory'][n], msg: ['先求說滿時間，再求內容。', '流暢度是第一關，明天再挑戰一次。', '繼續練，下一步減少停頓。', '流暢度接近 Band 6，開始注重用字精準。', '流暢和內容都有到位，下一步挑戰更精準的用字。'][n] };
    }
  },
  p3: {
    render(q, st) {
      st.innerHTML = `<div class="kind">Speaking · Part 3</div><p class="prompt">Listen and answer out loud<span class="zh">聽考官追問，用 3–5 句回答，再看參考觀點</span></p>${P3.map((p, i) => `<div class="card" id="p3c${i}"><div style="display:flex;gap:12px;align-items:center"><button class="play" data-q="${i}" aria-label="Play">▶</button><b style="font-size:15px">${esc(p[0])}</b></div><details><summary class="hint">Ideas · 參考觀點</summary><p class="hint">${esc(p[1])}</p></details></div>`).join('')}`;
      $$('[data-q]', st).forEach(b => b.onclick = () => { stopTTS(); say(P3[b.dataset.q][0]); });
      P3.forEach((p, i) => micWidget($('#p3c' + i, st), { task: 'IELTS Speaking Part 3 discussion question: ' + p[0], maxSec: 90 }));
      ready(true, 'Finish · 完成');
    },
    grade: () => ({ skipSheet: true })
  }
};

go(location.hash === '#path' ? 'path' : 'today');
}
