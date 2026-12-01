/* 單元資料檢查（每天新增單元後、推送前必跑）
   node tools/validate.js         檢查 units/index.json 與所有單元檔，有錯誤時以代碼 1 結束
   node tools/validate.js --next  印出下一個單元該用的編號、日期、週次、主題、難度、關卡安排，以及已用過的單字 */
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
// 每週 7 天的關卡輪替：每天字彙＋兩科真題型
const PLAN = [
  [{ id: 'v' }, { id: 'l', part: 1 }, { id: 'r' }],
  [{ id: 'v' }, { id: 'w', part: 1 }, { id: 's' }],
  [{ id: 'v' }, { id: 'l', part: 2 }, { id: 'r' }],
  [{ id: 'v' }, { id: 'w', part: 2 }, { id: 's' }],
  [{ id: 'v' }, { id: 'l', part: 3 }, { id: 'r' }],
  [{ id: 'v' }, { id: 'l', part: 4 }, { id: 'w', part: 1 }],
  [{ id: 'v' }, { id: 'w', part: 2 }, { id: 's' }]];
const planOf = n => PLAN[(n - 2) % 7];
// 閱讀文章字數下限依難度提高（上限 1000）
const minReading = band => band < 6 ? 550 : band < 7 ? 650 : band < 8 ? 750 : 800;
const taipeiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
const addDay = iso => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const flat = s => String(s).toLowerCase().replace(/[^a-z0-9£$€%]/g, '');
const isStr = v => typeof v === 'string' && v.trim().length > 0;
const words = s => (String(s).match(/[A-Za-z0-9'’-]+/g) || []).length;
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
const LETTERS = 'ABCDEFGHIJ'.split('');

function mcqItem(P, q) {
  if (!isStr(q.q)) err(P, 'q 缺少');
  if (!Array.isArray(q.opts) || q.opts.length < 3 || q.opts.length > 5 || !q.opts.every(isStr)) return err(P, 'opts 需要 3–5 個字串');
  if (new Set(q.opts).size !== q.opts.length) err(P, 'opts 有重複');
  if (!q.opts.includes(q.a)) err(P, '答案 a 不在 opts 裡');
}
// 字數限制：ONE WORD＝1、TWO WORDS＝2、THREE WORDS＝3；AND/OR A NUMBER 時數字不算字
function limitOk(limit, ans) {
  const max = /ONE WORD/.test(limit) ? 1 : /TWO WORDS/.test(limit) ? 2 : /THREE WORDS/.test(limit) ? 3 : 0;
  if (!max) return false;
  const toks = ans.trim().split(/\s+/), num = /NUMBER/.test(limit);
  const w = toks.filter(t => !(num && /^[£$€]?\d[\d.,:]*(st|nd|rd|th|%)?$/i.test(t))).length;
  const n = toks.length - w;
  return w <= max && (num ? n <= 1 : n === 0);
}
// 題組檢查（閱讀、聽力共用）。source＝文章或逐字稿全文，用來確認填空答案真的出現過
function checkGroups(W, groups, { letters, source, total, sample, skill }) {
  if (!Array.isArray(groups) || !groups.length) return err(W, 'groups 缺少');
  let next = 1;
  const types = new Set();
  groups.forEach((g, gi) => {
    const P = `${W} groups[${gi}]`;
    types.add(g.type);
    if (g.start !== next) err(P, `start 應為 ${next}（題號要連續）`);
    if (!isStr(g.instructions)) err(P, 'instructions 缺少');
    if (!Array.isArray(g.items) || !g.items.length) return err(P, 'items 缺少');
    next += g.items.length;
    const allowed = skill === 'r' ? ['tfng', 'ynng', 'headings', 'matchinfo', 'matchfeat', 'mcq', 'complete'] : ['complete', 'mcq', 'matching', 'map'];
    if (!allowed.includes(g.type)) return err(P, `type 必須是 ${allowed.join('/')}`);
    g.items.forEach((it, k) => {
      const Q = `${P} item ${k + 1}`;
      if (g.type !== 'headings' && !isStr(it.q)) err(Q, 'q 缺少');
      if (skill === 'r' && !isStr(it.why)) err(Q, 'why（中文解析）缺少');
      if (g.type === 'tfng' && !['TRUE', 'FALSE', 'NOT GIVEN'].includes(it.a)) err(Q, 'a 必須是 TRUE/FALSE/NOT GIVEN');
      if (g.type === 'ynng' && !['YES', 'NO', 'NOT GIVEN'].includes(it.a)) err(Q, 'a 必須是 YES/NO/NOT GIVEN');
      if (g.type === 'matchinfo' && !letters.includes(it.a)) err(Q, `a 必須是段落代號 ${letters.join('')}`);
      if (g.type === 'mcq') mcqItem(Q, it);
      if (g.type === 'complete') {
        if (!/_{3,}/.test(it.q)) err(Q, 'q 要用 ______ 標出空格');
        if (!Array.isArray(it.a) || !it.a.length || !it.a.every(isStr)) return err(Q, 'a 必須是可接受答案的陣列');
        if (!limitOk(g.limit || '', it.a[0])) err(Q, `第一個答案「${it.a[0]}」超過字數限制「${g.limit}」`);
        if (!it.a.some(x => flat(source).includes(flat(x)))) err(Q, `${skill === 'r' ? '文章' : '逐字稿'}裡找不到答案「${it.a[0]}」的任何寫法`);
      }
      if ((g.type === 'matchfeat' || g.type === 'matching') && !(g.options || []).some(o => o[0] === it.a)) err(Q, 'a 必須是 options 的代號');
      if (g.type === 'map' && !(g.map?.letters || []).some(x => x.l === it.a)) err(Q, 'a 必須是地圖上的代號');
      if (g.type === 'headings') {
        if (!letters.includes(it.para)) err(Q, 'para 必須是段落代號');
        if (!ROMAN.slice(0, (g.headings || []).length).includes(it.a)) err(Q, 'a 必須是標題的羅馬數字');
      }
    });
    if (g.type === 'complete' && !isStr(g.limit)) err(P, 'complete 題組需要 limit（例如 NO MORE THAN TWO WORDS）');
    if (g.type === 'tfng' || g.type === 'ynng') { const s = new Set(g.items.map(i => i.a)); if (g.items.length >= 4 && s.size < 3) err(P, '4 題以上時三種答案都要出現'); }
    if (g.type === 'headings') {
      if (!Array.isArray(g.headings) || g.headings.length < g.items.length + 2) err(P, '標題數量至少要比題數多 2 個（要有干擾選項）');
      if (new Set(g.items.map(i => i.para)).size !== g.items.length) err(P, '每段只能出一題');
    }
    if (g.type === 'matchfeat' || g.type === 'matching') {
      if (!Array.isArray(g.options) || g.options.length < 3) err(P, 'options 至少 3 個 [代號, 文字]');
      (g.options || []).forEach((o, i) => { if (o[0] !== LETTERS[i] || !isStr(o[1])) err(P, `options[${i}] 應為 ["${LETTERS[i]}", 文字]`); });
    }
    if (g.type === 'map') {
      const m = g.map || {};
      if (!Array.isArray(m.letters) || m.letters.length < g.items.length + 1) err(P, 'map.letters 至少要比題數多 1 個');
      (m.letters || []).forEach((x, i) => { if (x.l !== LETTERS[i] || !(x.x >= 3 && x.x <= 97 && x.y >= 3 && x.y <= 67)) err(P, `map.letters[${i}] 應為 {l:"${LETTERS[i]}", x:3–97, y:3–67}`); });
      (m.places || []).forEach((p, i) => { if (!isStr(p.name) || !(p.x >= 0 && p.y >= 0 && p.x + p.w <= 100 && p.y + p.h <= 70)) err(P, `map.places[${i}] 超出地圖範圍（100×70）或缺名稱`); });
      if (!Array.isArray(m.places) || m.places.length < 2) err(P, 'map.places 至少 2 個已標名稱的地標');
    }
  });
  const n = next - 1;
  if (!sample && n !== total) err(W, `總題數應為 ${total}，目前 ${n}`);
  if (!sample && skill === 'r' && types.size < 2) err(W, '閱讀至少要混合 2 種題型');
}

const used = new Map();   // 單字 → 第幾單元
let prev = null;
index.forEach((m, k) => {
  const W = `unit ${m.n}`, sample = m.n === 1;
  if (m.n !== k + 1) err(W, `編號應為 ${k + 1}`);
  if (m.file !== `unit-${String(m.n).padStart(4, '0')}.json`) err(W, 'file 名稱不符');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date)) err(W, 'date 格式應為 YYYY-MM-DD');
  if (prev && m.date <= prev.date) err(W, '日期必須晚於前一個單元');
  prev = m;
  let u;
  try { u = JSON.parse(fs.readFileSync(path.join(UD, m.file), 'utf8')); } catch (e) { return err(W, '單元檔讀不到或不是合法 JSON：' + e.message); }
  ['n', 'date', 'week', 'band', 'title', 'zh', 'theme', 'plan'].forEach(f => { if (JSON.stringify(u[f]) !== JSON.stringify(m[f])) err(W, `index.json 與單元檔的 ${f} 不一致`); });
  if (!sample) {
    const wk = weekOf(m.n);
    if (m.week !== wk) err(W, `week 應為 ${wk}`);
    if (m.band !== bandOf(wk)) err(W, `band 應為 ${bandOf(wk)}`);
    if (JSON.stringify(m.theme) !== JSON.stringify(themeOf(wk))) err(W, `theme 應為 ${JSON.stringify(themeOf(wk))}`);
    if (JSON.stringify(m.plan) !== JSON.stringify(planOf(m.n))) err(W, `plan 應為 ${JSON.stringify(planOf(m.n))}`);
  }
  ['title', 'zh'].forEach(f => { if (!isStr(u[f])) err(W, f + ' 缺少'); });
  const has = id => (u.plan || []).find(p => p.id === id);
  ['reading', 'listening', 'writing', 'speaking'].forEach(s => { if (!has(s[0]) && u[s]) err(W, `plan 沒有 ${s}，單元檔不應該有 ${s}`); });

  // 字彙：8 個，[單字, 中文, 英文解釋, 搭配詞, 例句, 同義替換]
  if (!Array.isArray(u.words) || u.words.length !== 8) err(W, 'words 需要 8 個');
  (u.words || []).forEach((w, i) => {
    const P = `${W} words[${i}]`;
    if (!Array.isArray(w) || w.length !== 6 || !w.every(isStr)) return err(P, '需要 6 個字串');
    const stem = w[0].toLowerCase().slice(0, -1);
    if (!w[3].toLowerCase().includes(w[0].toLowerCase())) err(P, '搭配詞裡要包含單字原形');
    if (!w[4].toLowerCase().includes(stem)) err(P, '例句裡要出現這個單字');
    if (used.has(w[0].toLowerCase()) && !sample) err(P, `「${w[0]}」已在 unit ${used.get(w[0].toLowerCase())} 用過`);
    used.set(w[0].toLowerCase(), m.n);
  });
  if (new Set((u.words || []).map(w => w[5])).size !== 8) err(W, '同義替換不可重複');
  if (!Array.isArray(u.pron) || u.pron.length !== 2 || !u.pron.every(p => (u.words || []).some(w => w[0] === p))) err(W, 'pron 需要 2 個本單元的單字');
  if (!u.pronTips || !u.pron?.every(p => isStr(u.pronTips[p]))) err(W, 'pronTips 要為 pron 的每個字寫中文發音提示');

  // 閱讀：一篇文章，段落 A 起依序標號
  if (has('r')) {
    const R = u.reading || {}, P = `${W} reading`;
    if (!isStr(R.title)) err(P, 'title 缺少');
    if (!Array.isArray(R.paras) || R.paras.length < 4 || R.paras.length > 8) err(P, 'paras 需要 4–8 段');
    (R.paras || []).forEach((p, i) => { if (p[0] !== LETTERS[i] || !isStr(p[1])) err(P, `paras[${i}] 應為 ["${LETTERS[i]}", 文字]`); });
    const text = (R.paras || []).map(p => p[1]).join(' '), wc = words(text);
    if (!sample && (wc < minReading(m.band) || wc > 1000)) err(P, `文章 ${wc} 字，Band ${m.band} 應為 ${minReading(m.band)}–1000 字`);
    checkGroups(P, R.groups, { letters: (R.paras || []).map(p => p[0]), source: text, total: 13, sample, skill: 'r' });
  }
  // 聽力：一個 Part，10 題；Part 1 對話、Part 2 獨白含地圖題、Part 3 兩到三人討論、Part 4 講座
  if (has('l')) {
    const Lz = u.listening || {}, P = `${W} listening`, part = has('l').part;
    if (Lz.part !== part) err(P, `part 應為 ${part}`);
    ['title', 'zh', 'intro'].forEach(f => { if (!isStr(Lz[f])) err(P, f + ' 缺少'); });
    const roles = Lz.roles || [];
    if (!roles.every(isStr)) err(P, 'roles 需要是字串');
    if ((part === 1 && roles.length !== 2) || (part === 3 && (roles.length < 2 || roles.length > 3)) || ((part === 2 || part === 4) && roles.length !== 1)) err(P, `Part ${part} 的 roles 數量不對（Part 1：2 人；Part 2、4：1 人；Part 3：2–3 人）`);
    if (!Array.isArray(Lz.script) || Lz.script.length < (part === 2 || part === 4 ? 6 : 14)) err(P, 'script 太短');
    (Lz.script || []).forEach((l, i) => { if (!(Number.isInteger(l[0]) && l[0] >= 0 && l[0] < roles.length) || !isStr(l[1])) err(P, `script[${i}] 應為 [角色序號, 文字]`); });
    const text = (Lz.script || []).map(l => l[1]).join(' '), wc = words(text);
    if (!sample && wc < 450) err(P, `逐字稿 ${wc} 字，至少 450 字`);
    checkGroups(P, Lz.groups, { letters: [], source: text, total: 10, sample, skill: 'l' });
    if (!sample && part === 2 && !(Lz.groups || []).some(g => g.type === 'map')) err(P, 'Part 2 要有地圖題（type: map）');
    if (!sample && part === 4 && !(Lz.groups || []).some(g => g.type === 'complete' && g.items.length >= 5)) err(P, 'Part 4 要有 5 題以上的筆記填空');
  }
  // 寫作：Task 1 圖表（至少 150 字範文）、Task 2 議論文（至少 250 字範文）
  if (has('w')) {
    const Wr = u.writing || {}, P = `${W} writing`, task = has('w').part;
    if (Wr.task !== task) err(P, `task 應為 ${task}`);
    if (!isStr(Wr.prompt)) err(P, 'prompt 缺少');
    if (!Array.isArray(Wr.warmup) || Wr.warmup.length !== 2) err(P, 'warmup 需要 2 題');
    (Wr.warmup || []).forEach((q, i) => {
      const Q = `${P} warmup[${i}]`;
      ['kind', 'prompt', 'quote', 'model', 'tip'].forEach(f => { if (!isStr(q[f])) err(Q, f + ' 缺少'); });
      if (!Array.isArray(q.must) || !q.must.length) return err(Q, 'must 需要至少一個規則');
      q.must.forEach(x => { try { if (!new RegExp(x, 'i').test(q.model)) err(Q, `範例答案不符合規則 ${x}`); } catch (e) { err(Q, `must 不是合法的正規表示式：${x}`); } });
    });
    if (task === 1) {
      const c = Wr.chart || {};
      if (!['bar', 'line', 'pie', 'table'].includes(c.kind)) err(P, 'chart.kind 必須是 bar/line/pie/table');
      if (!isStr(c.title) || !Array.isArray(c.labels) || c.labels.length < 2) err(P, 'chart 需要 title 與至少 2 個 labels');
      if (!Array.isArray(c.series) || !c.series.length || c.series.length > 4) err(P, 'chart.series 需要 1–4 組');
      (c.series || []).forEach((s, i) => {
        if (!isStr(s.name) || !Array.isArray(s.values) || s.values.length !== (c.labels || []).length || !s.values.every(v => typeof v === 'number')) err(P, `chart.series[${i}] 需要 name 與和 labels 等長的數字 values`);
        if (c.kind === 'pie' && Math.abs(s.values.reduce((a, b) => a + b, 0) - 100) > 1) err(P, `chart.series[${i}] 圓餅圖總和要是 100`);
      });
      if (words(Wr.model) < 150) err(P, '範文至少 150 字');
    } else {
      if (Wr.chart) err(P, 'Task 2 不應該有 chart');
      if (words(Wr.model) < 250) err(P, '範文至少 250 字');
    }
  }
  // 口說：Part 1 兩個主題各 3 題、Part 2 題卡＋追問、Part 3 四題
  if (has('s')) {
    const Sp = u.speaking || {}, P = `${W} speaking`;
    if (!Array.isArray(Sp.p1) || Sp.p1.length !== 2 || !Sp.p1.every(t => isStr(t.topic) && Array.isArray(t.qs) && t.qs.length === 3 && t.qs.every(isStr))) err(P, 'p1 需要 2 個 {topic, qs:[3 題]}');
    const C = Sp.cue || {};
    if (!isStr(C.title) || !isStr(C.end) || !isStr(C.followup) || !Array.isArray(C.points) || C.points.length !== 3) err(P, 'cue 需要 title、3 個 points、end、followup');
    if (!Array.isArray(Sp.p3) || Sp.p3.length !== 4 || !Sp.p3.every(p => Array.isArray(p) && isStr(p[0]) && isStr(p[1]))) err(P, 'p3 需要 4 組 [問題, 參考觀點]');
  }
});

if (process.argv.includes('--next')) {
  const last = index[index.length - 1], n = last.n + 1, today = taipeiToday();
  const next = addDay(last.date) > today ? addDay(last.date) : today;
  const wk = weekOf(n);
  console.log(JSON.stringify({ n, date: next, week: wk, band: bandOf(wk), theme: themeOf(wk), plan: planOf(n), file: `unit-${String(n).padStart(4, '0')}.json`, minReadingWords: minReading(bandOf(wk)), taipeiToday: today, tomorrow: addDay(today), latestDate: last.date, unitsThisWeek: index.filter(u => u.week === wk).map(u => u.title), usedWords: [...used.keys()] }, null, 1));
}
if (errors.length) { console.error(errors.join('\n')); console.error(`\n${errors.length} 個錯誤`); process.exit(1); }
if (!process.argv.includes('--next')) console.log(`OK：${index.length} 個單元檢查通過`);
