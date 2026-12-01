/* 單元資料檢查（每天新增單元後、推送前必跑）
   node tools/validate.js         檢查 units/index.json 與所有單元檔，有錯誤時以代碼 1 結束
   node tools/validate.js --next  印出下一個單元該用的編號、日期、週次、主題、難度，以及已用過的單字 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), UD = path.join(ROOT, 'units');
const TOPICS = JSON.parse(fs.readFileSync(path.join(__dirname, 'topics.json'), 'utf8'));
const index = JSON.parse(fs.readFileSync(path.join(UD, 'index.json'), 'utf8'));
const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);

// 規則：單元 1 是範例；單元 2 起每 7 個單元一週、一個主題；難度從 Band 5.0 起，每 3 週加 0.5，最高 9.0
const weekOf = n => Math.floor((n - 2) / 7) + 1;
const bandOf = week => Math.min(9, 5 + 0.5 * Math.floor((week - 1) / 3));
const themeOf = week => TOPICS[(week - 1) % TOPICS.length];
const taipeiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const addDay = iso => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const flat = s => String(s).toLowerCase().replace(/[^a-z0-9£]/g, '');

const isStr = v => typeof v === 'string' && v.trim().length > 0;
function mcq(where, q, n = 4) {
  if (!q || !isStr(q.prompt)) err(where, 'prompt 缺少');
  if (!Array.isArray(q?.opts) || q.opts.length !== n || !q.opts.every(isStr)) return err(where, `opts 需要 ${n} 個字串`);
  if (new Set(q.opts).size !== n) err(where, 'opts 有重複');
  if (!q.opts.includes(q.a)) err(where, '答案 a 不在 opts 裡');
  if (!isStr(q.why)) err(where, 'why 缺少');
}

const used = new Map();   // 單字 → 第幾單元
let prev = null;
index.forEach((m, k) => {
  const W = `unit ${m.n}`;
  if (m.n !== k + 1) err(W, `編號應為 ${k + 1}`);
  if (m.file !== `unit-${String(m.n).padStart(4, '0')}.json`) err(W, 'file 名稱不符');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date)) err(W, 'date 格式應為 YYYY-MM-DD');
  if (prev && m.date <= prev.date) err(W, '日期必須晚於前一個單元');
  prev = m;
  let u;
  try { u = JSON.parse(fs.readFileSync(path.join(UD, m.file), 'utf8')); } catch (e) { return err(W, '單元檔讀不到或不是合法 JSON：' + e.message); }
  ['n', 'date', 'week', 'band', 'title', 'zh'].forEach(f => { if (JSON.stringify(u[f]) !== JSON.stringify(m[f])) err(W, `index.json 與單元檔的 ${f} 不一致`); });
  if (JSON.stringify(u.theme) !== JSON.stringify(m.theme)) err(W, 'index.json 與單元檔的 theme 不一致');
  if (m.n >= 2) {
    const wk = weekOf(m.n);
    if (m.week !== wk) err(W, `week 應為 ${wk}`);
    if (m.band !== bandOf(wk)) err(W, `band 應為 ${bandOf(wk)}`);
    if (JSON.stringify(m.theme) !== JSON.stringify(themeOf(wk))) err(W, `theme 應為 ${JSON.stringify(themeOf(wk))}`);
  }
  ['title', 'zh'].forEach(f => { if (!isStr(u[f])) err(W, f + ' 缺少'); });

  // 單字：8 個，[單字, 中文, 英文解釋, 搭配詞, 例句, 同義替換]
  if (!Array.isArray(u.words) || u.words.length !== 8) err(W, 'words 需要 8 個');
  (u.words || []).forEach((w, i) => {
    const P = `${W} words[${i}]`;
    if (!Array.isArray(w) || w.length !== 6 || !w.every(isStr)) return err(P, '需要 6 個字串');
    const stem = w[0].toLowerCase().slice(0, -1);
    if (!w[3].toLowerCase().includes(w[0].toLowerCase())) err(P, '搭配詞裡要包含單字原形');
    if (!w[4].toLowerCase().includes(stem)) err(P, '例句裡要出現這個單字');
    if (used.has(w[0].toLowerCase()) && m.n >= 2) err(P, `「${w[0]}」已在 unit ${used.get(w[0].toLowerCase())} 用過`);
    used.set(w[0].toLowerCase(), m.n);
  });
  if (new Set((u.words || []).map(w => w[5])).size !== 8) err(W, '同義替換不可重複');
  if (!Array.isArray(u.pron) || u.pron.length !== 2 || !u.pron.every(p => (u.words || []).some(w => w[0] === p))) err(W, 'pron 需要 2 個本單元的單字');
  if (u.pronTips && !Object.values(u.pronTips).every(isStr)) err(W, 'pronTips 需要是字串');

  // 閱讀
  const R = u.reading || {};
  if (!isStr(R.title)) err(W, 'reading.title 缺少');
  if (!Array.isArray(R.paras) || R.paras.length < 4) err(W, 'reading.paras 至少 4 段');
  const labels = (R.paras || []).map(p => p[0]);
  (R.paras || []).forEach((p, i) => { if (p[0] !== 'ABCDEFGH'[i] || !isStr(p[1])) err(W, `reading.paras[${i}] 應為 ["${'ABCDEFGH'[i]}", 文字]`); });
  if (!Array.isArray(R.tfng) || R.tfng.length !== 6) err(W, 'reading.tfng 需要 6 題');
  (R.tfng || []).forEach((q, i) => { if (!isStr(q.stmt) || !['TRUE', 'FALSE', 'NOT GIVEN'].includes(q.a) || !isStr(q.why)) err(W, `reading.tfng[${i}] 格式錯誤`); });
  ['TRUE', 'FALSE', 'NOT GIVEN'].forEach(a => { if (!(R.tfng || []).some(q => q.a === a)) err(W, `reading.tfng 至少要有一題 ${a}`); });
  if (!Array.isArray(R.match) || R.match.length !== 2) err(W, 'reading.match 需要 2 題');
  (R.match || []).forEach((q, i) => { if (!isStr(q.stmt) || !labels.includes(q.a) || !isStr(q.why)) err(W, `reading.match[${i}] 答案要是段落代號`); });
  if (labels.length > 4) err(W, '段落配對選項固定為 A–D，reading.paras 請保持 4 段');

  // 聽力
  const Lz = u.listening || {};
  if (!isStr(Lz.title) || !isStr(Lz.zh)) err(W, 'listening.title / zh 缺少');
  if (!Array.isArray(Lz.roles) || Lz.roles.length !== 2) err(W, 'listening.roles 需要 2 個角色');
  if (!Array.isArray(Lz.script) || Lz.script.length < 8) err(W, 'listening.script 至少 8 句');
  (Lz.script || []).forEach((l, i) => { if (![0, 1].includes(l[0]) || !isStr(l[1])) err(W, `listening.script[${i}] 應為 [0 或 1, 文字]`); });
  const scriptFlat = flat((Lz.script || []).map(l => l[1]).join(' '));
  const F = Lz.form || {};
  if (!isStr(F.title)) err(W, 'listening.form.title 缺少');
  if (!Array.isArray(F.fields) || F.fields.length !== 7) err(W, 'listening.form.fields 需要 7 格');
  (F.fields || []).forEach((f, i) => {
    const P = `${W} form[${i}]`;
    if (!isStr(f[0]) || !isStr(f[1]) || !Array.isArray(f[2]) || !f[2].length) return err(P, '應為 [欄位, 答案, [可接受寫法]]');
    if (!f[2].includes(f[1].toLowerCase())) err(P, '可接受寫法要包含答案的小寫');
    if (f[2].some(x => x !== x.toLowerCase())) err(P, '可接受寫法要全小寫');
    if (f[1].trim().split(/\s+/).length > 3) err(P, '答案超過「兩個字和／或一個數字」');
    if (!f[2].some(x => scriptFlat.includes(flat(x)))) err(P, `逐字稿裡找不到答案「${f[1]}」的任何寫法`);
  });
  mcq(`${W} listening.mcq`, Lz.mcq);

  // 寫作
  const Wr = u.writing || {};
  if (!isStr(Wr.task)) err(W, 'writing.task 缺少');
  if (!Array.isArray(Wr.rewrite) || Wr.rewrite.length !== 2) err(W, 'writing.rewrite 需要 2 題');
  (Wr.rewrite || []).forEach((q, i) => {
    const P = `${W} rewrite[${i}]`;
    ['kind', 'prompt', 'quote', 'model', 'tip'].forEach(f => { if (!isStr(q[f])) err(P, f + ' 缺少'); });
    if (!Array.isArray(q.must) || !q.must.length) return err(P, 'must 需要至少一個規則');
    q.must.forEach(m => { try { if (!new RegExp(m, 'i').test(q.model)) err(P, `範例答案不符合規則 ${m}`); } catch (e) { err(P, `must 不是合法的正規表示式：${m}`); } });
  });
  mcq(`${W} writing.thesis`, { prompt: 'x', ...Wr.thesis });
  if (!isStr(Wr.intro) || Wr.intro.split(/\s+/).length < 25) err(W, 'writing.intro 範例至少 25 字');

  // 口說
  const Sp = u.speaking || {};
  mcq(`${W} speaking.p1mcq`, Sp.p1mcq);
  mcq(`${W} speaking.phrase`, Sp.phrase);
  if (!Array.isArray(Sp.p1) || Sp.p1.length !== 2 || !Sp.p1.every(isStr)) err(W, 'speaking.p1 需要 2 題');
  const C = Sp.cue || {};
  if (!isStr(C.title) || !isStr(C.end) || !Array.isArray(C.points) || C.points.length !== 3) err(W, 'speaking.cue 需要 title、3 個 points、end');
  if (!Array.isArray(Sp.p3) || Sp.p3.length !== 3 || !Sp.p3.every(p => Array.isArray(p) && isStr(p[0]) && isStr(p[1]))) err(W, 'speaking.p3 需要 3 組 [問題, 參考觀點]');
});

if (process.argv.includes('--next')) {
  const last = index[index.length - 1], n = last.n + 1, today = taipeiToday();
  const next = addDay(last.date) > today ? addDay(last.date) : today;
  const wk = weekOf(n);
  console.log(JSON.stringify({ n, date: next, week: wk, band: bandOf(wk), theme: themeOf(wk), file: `unit-${String(n).padStart(4, '0')}.json`, taipeiToday: today, tomorrow: addDay(today), latestDate: last.date, unitsThisWeek: index.filter(u => u.week === wk).map(u => u.title), usedWords: [...used.keys()] }, null, 1));
}
if (errors.length) { console.error(errors.join('\n')); console.error(`\n${errors.length} 個錯誤`); process.exit(1); }
if (!process.argv.includes('--next')) console.log(`OK：${index.length} 個單元檢查通過`);
