import '../node_modules/mathlive/mathlive.min.mjs';
import { CHAPTERS, SECTIONS } from './syllabus.js';
import * as srs from './srs.js';
import { checkAnswer, verifyExercise, clean } from './check.js';
import { SYSTEM_PROMPT, buildGeneratePrompt, exerciseSchema, GRADE_SYSTEM, buildGradePrompt, gradeSchema } from './prompts.js';
import { geminiJSON, listModels, pickModel, friendlyError } from './gemini.js';

const $ = (sel, root = document) => root.querySelector(sel);
const main = $('#main');
const bottom = $('#bottombar');
const menu = $('#menu');

let data = null;
let session = null; // active study session
let route = { name: 'decks' };

// MathLive: no sounds, keyboard only when asked for.
const MFE = customElements.get('math-field');
MFE.soundsDirectory = null;

// ---------------------------------------------------------------- data

function blank() {
  return { version: 1, settings: { model: null, perSession: 5 }, sections: {}, collapsed: {}, studied: {}, lastDeck: null };
}

function sec(id) {
  data.sections[id] ??= { status: 'new', card: null, weak: {}, history: [], recent: [] };
  return data.sections[id];
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => window.api.save(data), 150);
}
window.addEventListener('beforeunload', () => window.api.save(data));

function bumpStudied() {
  const t = srs.today();
  data.studied[t] = (data.studied[t] || 0) + 1;
}

// ---------------------------------------------------------------- helpers

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function tex(latex, display = false) {
  try { return katex.renderToString(String(latex), { throwOnError: false, displayMode: display }); }
  catch { return esc(latex); }
}

// Render untrusted model text: escape it, keep line breaks, then let KaTeX typeset $...$.
// Gemini sometimes writes LaTeX outside $...$ ("Enter \\infty or DNE"). Wrap any bare
// command found in plain text so it renders instead of showing a backslash.
function fixStrayLatex(src) {
  const parts = src.split(/(\$\$[\s\S]+?\$\$|\$[^$]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/);
  return parts.map((p, i) => i % 2 ? p
    : p.replace(/[-+]?\\[a-zA-Z]+(?:\s*\{[^{}]*\})*(?:\s*[\^_]\s*(?:\{[^{}]*\}|\w))?/g, (m) => `$${m}$`)
  ).join('');
}

function richText(el, text, { big = false } = {}) {
  el.textContent = '';
  let src = String(text ?? '');
  // Questions read better with full-size fractions and limits, like a textbook.
  src = fixStrayLatex(src);
  if (big) src = src.replace(/(^|[^$\\])\$([^$]+?)\$/g, (m, pre, body) => `${pre}$\\displaystyle ${body}$`);
  const lines = src.split(/\n/);
  lines.forEach((line, i) => {
    if (i) el.appendChild(document.createElement('br'));
    el.appendChild(document.createTextNode(line));
  });
  renderMathInElement(el, {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '\\[', right: '\\]', display: true },
      { left: '$', right: '$', display: false },
      { left: '\\(', right: '\\)', display: false },
    ],
    throwOnError: false,
  });
  return el;
}

function statusBadge(st) {
  const s = srs.STATUS[st] || srs.STATUS.new;
  return `<span class="status ${s.cls}"><span class="dot"></span>${s.label}</span>`;
}

function fmtDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function relDue(ymd) {
  const n = srs.daysUntil(ymd);
  if (n <= 0) return 'today';
  if (n === 1) return 'tomorrow';
  return `in ${n} days (${fmtDate(ymd)})`;
}

function priorSectionsText(id) {
  const ids = Object.keys(SECTIONS);
  const idx = ids.indexOf(id);
  if (idx <= 0) return 'none';
  return `${ids[0]}–${ids[idx - 1]}`;
}

function setBottom(html) {
  bottom.innerHTML = html || '';
  bottom.classList.toggle('show', !!html);
}

function setActiveNav(name) {
  document.querySelectorAll('#toolbar a').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
}

function closeMenu() { menu.hidden = true; menu.innerHTML = ''; }
document.addEventListener('mousedown', (e) => { if (!menu.contains(e.target)) closeMenu(); });

function openMenu(anchor, items) {
  menu.innerHTML = '';
  for (const it of items) {
    if (it === '-') { menu.appendChild(document.createElement('hr')); continue; }
    const a = document.createElement('a');
    a.innerHTML = it.html;
    a.onclick = () => { closeMenu(); it.run(); };
    menu.appendChild(a);
  }
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth; const h = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
  menu.style.top = (r.bottom + h + 8 > window.innerHeight ? r.top - h - 4 : r.bottom + 4) + 'px';
}

function statusMenuItems(id, after) {
  return Object.entries(srs.STATUS).map(([k, v]) => ({
    html: `<span class="status ${v.cls}"><span class="dot"></span></span>${v.label}${sec(id).status === k ? ' &nbsp;✓' : ''}`,
    run: () => { srs.setStatus(sec(id), k); save(); after(); },
  }));
}

// ---------------------------------------------------------------- routing

function go(name, params = {}) {
  if (session && name !== 'study' && name !== 'summary') session = null;
  route = { name, ...params };
  closeMenu();
  // First launch: nothing else works without a key, so don't show dead links.
  $('#toolbar').style.visibility = name === 'key' && params.first ? 'hidden' : '';
  setActiveNav(name === 'overview' || name === 'study' || name === 'summary' ? 'decks' : name);
  ({ decks: renderDecks, overview: renderOverview, study: renderStudy, summary: renderSummary, settings: renderSettings, stats: renderStats, key: renderKeySetup })[name]();
  if (updateReady && name !== 'study' && name !== 'summary') maybeInstallUpdate();
}

document.querySelectorAll('#toolbar a').forEach((a) => {
  a.onclick = () => {
    if (route.name === 'key' && route.first) return;
    if (session && !session.done && !confirm('Leave this session? Answers so far are kept.')) return;
    go(a.dataset.nav);
  };
});

// ---------------------------------------------------------------- key setup (first launch)

function renderKeySetup() {
  setBottom('');
  setActiveNav('');
  main.innerHTML = `
    <div class="panel">
      <h2>Gemini API key</h2>
      <p>Exercises are written by Gemini on the free tier. Paste a key from Google AI Studio — it's stored encrypted in your macOS Keychain and only ever sent to Google.</p>
      <p class="links"><a data-href="https://aistudio.google.com/apikey">Get a free key →</a></p>
      <label for="key">API key</label>
      <input id="key" type="password" placeholder="AIza…" autocomplete="off" spellcheck="false">
      <div class="row"><button class="btn primary" id="save">Save</button>${route.first ? '' : '<button class="btn" id="cancelkey">Cancel</button>'}<span id="msg" class="muted"></span></div>
    </div>`;
  const input = $('#key'); const msg = $('#msg'); const btn = $('#save');
  if ($('#cancelkey')) $('#cancelkey').onclick = () => go('settings');
  main.querySelector('[data-href]').onclick = (e) => window.api.openExternal(e.target.dataset.href);
  input.focus();
  const submit = async () => {
    const key = input.value.trim();
    if (!key) return;
    btn.disabled = true; msg.className = 'muted'; msg.textContent = 'Checking…';
    try {
      const models = await listModels(key);
      await window.api.setKey(key);
      data.settings.model = pickModel(models);
      data.settings.models = models;
      save();
      go('decks');
    } catch (err) {
      msg.className = 'danger'; msg.textContent = friendlyError(err);
      btn.disabled = false;
    }
  };
  btn.onclick = submit;
  input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
}

// ---------------------------------------------------------------- deck browser

function renderDecks() {
  setBottom('');
  window.api.setBadge(Object.keys(SECTIONS).filter((id) => srs.isDue(sec(id))).length);
  let html = `<div class="decks"><table class="decktree">
    <tr><th class="title">Deck</th><th>Due</th><th>Weak</th><th>Status</th><th>Next</th><th></th></tr>`;
  let totalDue = 0;
  for (const ch of CHAPTERS) {
    const ids = ch.sections.map((s) => s.id);
    const due = ids.filter((id) => srs.isDue(sec(id))).length;
    const weak = ids.reduce((n, id) => n + Object.keys(sec(id).weak).length, 0);
    const learned = ids.filter((id) => sec(id).status === 'learned').length;
    totalDue += due;
    const collapsed = !!data.collapsed[ch.id];
    html += `<tr class="row chapter" data-ch="${ch.id}">
      <td class="title"><a class="collapse" data-toggle="${ch.id}">${collapsed ? '+' : '−'}</a><a data-toggle="${ch.id}">Chapter ${ch.id} · ${esc(ch.title)}</a></td>
      <td class="count ${due ? 'c-due' : 'zero'}">${due}</td>
      <td class="count ${weak ? 'c-weak' : 'zero'}">${weak}</td>
      <td class="muted" style="font-size:13px">${learned}/${ids.length} learned</td>
      <td class="next"></td><td class="gear"></td></tr>`;
    if (collapsed) continue;
    for (const s of ch.sections) {
      const st = sec(s.id);
      const isDue = srs.isDue(st);
      const nWeak = Object.keys(st.weak).length;
      html += `<tr class="row section${data.lastDeck === s.id ? ' current' : ''}" data-id="${s.id}">
        <td class="title"><span class="indent"></span><a data-open="${s.id}"><span class="sid">${s.id}</span> ${esc(s.title)}</a></td>
        <td class="count ${isDue ? 'c-due' : 'zero'}">${isDue ? 1 : 0}</td>
        <td class="count ${nWeak ? 'c-weak' : 'zero'}">${nWeak}</td>
        <td>${statusBadge(st.status)}</td>
        <td class="next">${st.card ? srs.describeDue(st) : ''}</td>
        <td class="gear"><span class="gearbtn" data-gear="${s.id}">⚙︎</span></td></tr>`;
    }
  }
  html += `</table>`;
  const studied = data.studied[srs.today()] || 0;
  const counts = { learned: 0, weak: 0, red: 0, new: 0 };
  for (const id of Object.keys(SECTIONS)) counts[sec(id).status]++;
  html += `<div class="studied">
      Studied ${studied} section${studied === 1 ? '' : 's'} today.${totalDue ? ` <span class="c-due">${totalDue} due.</span>` : ''}<br>
      <span class="c-due">${counts.learned}</span> learned · <span class="c-weak">${counts.weak}</span> weak · <span class="c-red">${counts.red}</span> to learn · ${counts.new} not assessed
    </div></div>`;
  main.innerHTML = html;

  main.querySelectorAll('[data-toggle]').forEach((a) => {
    a.onclick = () => { const id = a.dataset.toggle; data.collapsed[id] = !data.collapsed[id]; save(); renderDecks(); };
  });
  main.querySelectorAll('[data-open]').forEach((a) => { a.onclick = () => go('overview', { id: a.dataset.open }); });
  main.querySelectorAll('[data-gear]').forEach((g) => {
    g.onclick = (e) => {
      e.stopPropagation();
      const id = g.dataset.gear;
      openMenu(g, [
        { html: 'Study now', run: () => startSession(id) },
        '-',
        ...statusMenuItems(id, renderDecks),
      ]);
    };
  });
}

// ---------------------------------------------------------------- overview

function renderOverview() {
  const id = route.id;
  const S = SECTIONS[id]; const st = sec(id);
  data.lastDeck = id; save();
  const due = srs.isDue(st);
  const last = st.history[st.history.length - 1];
  const weak = Object.entries(st.weak).sort((a, b) => (b[1].date || '').localeCompare(a[1].date || ''));

  let info = `<tr><td>Status:</td><td>${statusBadge(st.status)}</td></tr>`;
  if (st.card) {
    info += `<tr><td>Next review:</td><td>${due ? '<span class="c-due">due now</span>' : relDue(st.card.due)}</td></tr>`;
    info += `<tr><td>Interval:</td><td>${st.card.interval} day${st.card.interval === 1 ? '' : 's'} · ease ${Math.round(st.card.ease * 100)}%</td></tr>`;
    info += `<tr><td>Reviews:</td><td>${st.card.reps}${st.card.lapses ? ` · <span class="c-red">${st.card.lapses} lapse${st.card.lapses === 1 ? '' : 's'}</span>` : ''}</td></tr>`;
  } else {
    info += `<tr><td>Reviews:</td><td class="muted">${st.status === 'learned' ? '' : 'starts once you mark it learned'}</td></tr>`;
  }
  if (last) info += `<tr><td>Last session:</td><td>${last.correct}/${last.total} on ${fmtDate(last.date)}</td></tr>`;

  let desc = '';
  if (weak.length) {
    desc += `<h4>Weak spots</h4><ul>`;
    for (const [topic, w] of weak) {
      desc += `<li><span class="tname">${esc(topic)}</span>${w.spot ? ` — ${esc(w.spot)}` : ''}<div class="wnote" data-note="${esc(w.note || '')}"></div><span class="when">missed ${w.misses}× · last ${fmtDate(w.date)}</span></li>`;
    }
    desc += `</ul>`;
  }
  desc += `<h4>Covers</h4><div class="muted">${S.topics.map(esc).join(' · ')}</div>`;
  if (st.status === 'weak' || st.status === 'red') {
    desc += `<h4 style="margin-top:16px">Relearn</h4><div class="links">
      <a data-href="https://www.asherroberts.com/videos/calculus.html">Asher Roberts</a>
      <a data-href="https://www.khanacademy.org/math/calculus-1">Khan Academy</a>
      <a data-href="https://tutorial.math.lamar.edu/Classes/CalcI/CalcI.aspx">Paul's Notes</a></div>`;
  }

  main.innerHTML = `<div class="overview">
      <h3>${S.id} ${esc(S.title)}</h3>
      <div class="chap">Chapter ${S.chapter} · ${esc(CHAPTERS.find((c) => c.id === S.chapter).title)}</div>
      <table class="info">${info}</table>
      <button class="btn big primary" id="study">${due ? 'Study Now' : 'Practice'}</button>
      ${due ? '' : `<div class="muted" style="margin-top:10px;font-size:13px">${st.card ? 'Not due — practice won\'t move the schedule, but mistakes still count.' : st.status === 'learned' ? '' : 'Practice to assess it. Mark it learned when it\'s solid.'}</div>`}
      <div class="desc">${desc}</div>
    </div>`;
  main.querySelectorAll('.wnote').forEach((el) => { if (el.dataset.note) richText(el, el.dataset.note); });
  main.querySelectorAll('[data-href]').forEach((a) => { a.onclick = () => window.api.openExternal(a.dataset.href); });
  $('#study').onclick = () => startSession(id);

  setBottom(`<div class="bar">
      <div class="left"><button class="btn" id="back">Decks</button></div>
      <div class="center">
        ${st.status !== 'learned' ? '<button class="btn" id="learned">Mark as Learned</button>' : ''}
        <button class="btn" id="setst">Set Status ▾</button>
      </div>
      <div class="right"></div></div>`);
  $('#back').onclick = () => go('decks');
  const ml = $('#learned');
  if (ml) ml.onclick = () => { srs.markLearned(st); save(); renderOverview(); };
  $('#setst').onclick = (e) => openMenu(e.currentTarget, statusMenuItems(id, renderOverview));
}

// ---------------------------------------------------------------- session: generation

async function startSession(id) {
  const st = sec(id);
  session = {
    id, review: srs.isDue(st), exercises: [], i: 0, results: [], hinted: 0, wrong: 0,
    graded: false, done: false, missedTopics: new Set(), error: null, loading: true, started: Date.now(),
  };
  data.lastDeck = id; save();
  route = { name: 'study', id };
  setActiveNav('decks');
  renderStudy();
  const mine = session;
  try {
    const list = await generateExercises(id);
    if (session !== mine) return;
    mine.exercises = list;
    mine.loading = false;
  } catch (err) {
    if (session !== mine) return;
    mine.loading = false;
    mine.error = friendlyError(err);
  }
  renderStudy();
}

async function generateExercises(id) {
  const S = SECTIONS[id]; const st = sec(id);
  const count = Math.max(3, Math.min(8, data.settings.perSession || 5));
  const ask = async (n) => {
    const prompt = buildGeneratePrompt({
      section: S, priorSections: priorSectionsText(id), count: n,
      weakTopics: Object.fromEntries(Object.entries(st.weak).map(([t, w]) => [t, { note: w.spot || w.note || '' }])),
      recent: st.recent, seed: Math.floor(Math.random() * 1e6),
    });
    const out = await geminiJSON(data.settings.model, { system: SYSTEM_PROMPT, prompt, schema: exerciseSchema(S.topics) });
    return (out.exercises || []).filter(isUsable);
  };

  setLoadingText('Writing exercises…');
  let list = await ask(count);
  setLoadingText('Checking the answer keys…');
  let kept = list.filter((ex) => (ex._verified = verifyExercise(ex)) !== 'fail');
  const dropped = list.length - kept.length;
  if (kept.length < Math.min(3, count)) {
    setLoadingText(`${dropped} answer key${dropped === 1 ? '' : 's'} failed the check — writing replacements…`);
    const more = (await ask(count - kept.length)).filter((ex) => (ex._verified = verifyExercise(ex)) !== 'fail');
    kept = kept.concat(more);
  }
  if (!kept.length) throw new Error('Gemini didn\'t produce any exercises that passed the checks. Try again.');
  kept.sort((a, b) => (a.difficulty || 0) - (b.difficulty || 0));
  return kept;
}

function isUsable(ex) {
  return ex && typeof ex.question === 'string' && ex.question.trim() && typeof ex.answer === 'string' && ex.answer.trim()
    && ['value', 'function', 'antiderivative', 'list'].includes(ex.answerType);
}

function setLoadingText(t) {
  const el = $('#loadtext');
  if (el) el.textContent = t;
}

// ---------------------------------------------------------------- session: reviewer

function renderStudy() {
  const s = session;
  if (!s) return go('decks');
  const S = SECTIONS[s.id];

  if (s.loading) {
    main.innerHTML = `<div class="loading"><div class="spinner"></div><div>${S.id} ${esc(S.title)}</div><div id="loadtext">Writing exercises…</div><div class="muted" style="font-size:12px" id="elapsed"></div></div>`;
    const t0 = s.started;
    const tick = setInterval(() => {
      const el = $('#elapsed');
      if (!el || !session?.loading) return clearInterval(tick);
      el.textContent = `${Math.round((Date.now() - t0) / 1000)}s`;
    }, 1000);
    setBottom(`<div class="bar"><div class="left"><button class="btn" id="cancel">Cancel</button></div><div class="center"></div><div class="right"></div></div>`);
    $('#cancel').onclick = () => { session = null; go('overview', { id: s.id }); };
    return;
  }

  if (s.error) {
    main.innerHTML = `<div class="loading"><div class="error">${esc(s.error)}</div><button class="btn" id="retry">Retry</button></div>`;
    setBottom(`<div class="bar"><div class="left"><button class="btn" id="cancel">Back</button></div><div class="center"></div><div class="right"></div></div>`);
    $('#retry').onclick = () => startSession(s.id);
    $('#cancel').onclick = () => { session = null; go('overview', { id: s.id }); };
    return;
  }

  const ex = s.exercises[s.i];
  const res = s.results[s.i];
  const stars = '★'.repeat(ex.difficulty || 1) + '<span style="color:#555">' + '★'.repeat(5 - (ex.difficulty || 1)) + '</span>';
  main.innerHTML = `<div class="card">
      <div class="meta"><span class="stars">${stars}</span> &nbsp;·&nbsp; ${esc(ex.topic || '')}${s.review ? '' : ' &nbsp;·&nbsp; practice'}</div>
      <div class="question" id="q"></div>
      <div class="hint" id="hint" ${ex._hintShown ? '' : 'hidden'}></div>
      <div id="back"></div>
    </div>`;
  richText($('#q'), ex.question, { big: true });
  if (ex._hintShown) richText($('#hint'), 'Hint: ' + ex.hint);
  if (res) renderBack(ex, res);

  setBottom(`<div class="bar">
      <div class="left">
        <button class="btn" id="end" title="End session">End</button>
        <button class="btn" id="hintbtn" ${ex._hintShown || res || !ex.hint ? 'disabled' : ''} title="Show a hint (counts as Hard)">Hint</button>
      </div>
      <div class="center">
        <math-field id="ans" math-virtual-keyboard-policy="manual" smart-fence="true"></math-field>
        <button class="btn primary" id="go">${res ? 'Next' : 'Check'}</button>
      </div>
      <div class="right">
        ${res && !res.correct ? '<button class="btn ghost small" id="override" title="The checker got it wrong — count this as correct">I was right</button>' : ''}
        <span class="progress">${s.i + 1} / ${s.exercises.length}</span>
      </div>
    </div>
    <div class="typehelp"><kbd>/</kbd> fraction · <kbd>^</kbd> power · <kbd>sqrt</kbd> √ · <kbd>pi</kbd> π · <kbd>oo</kbd> ∞ · <kbd>DNE</kbd> · <kbd>Enter</kbd> ${res ? 'next' : 'check'}</div>`);

  const mf = $('#ans');
  mf.placeholder = typeHint(ex);
  configureMathfield(mf);
  if (res) {
    mf.value = res.user;
    mf.readOnly = true;
    mf.classList.add(res.correct ? 'ok' : 'bad');
  }
  const goBtn = $('#go');
  goBtn.onclick = () => (res ? nextExercise() : submitAnswer());
  $('#end').onclick = endSession;
  $('#hintbtn').onclick = () => {
    if (ex._hintShown) return;
    ex._hintShown = true; s.hinted++;
    const h = $('#hint'); h.hidden = false; richText(h, 'Hint: ' + ex.hint);
    $('#hintbtn').disabled = true;
    mf.focus();
  };
  const ov = $('#override');
  if (ov) ov.onclick = () => overrideCorrect();
  requestAnimationFrame(() => (res ? goBtn.focus() : mf.focus()));
}

function typeHint(ex) {
  // Upright math-mode text: \text{} would get MathLive's text-zone highlight and look selected.
  const words = (str) => '\\mathrm{' + str.replace(/\\/g, '').replace(/\s+/g, '\\ ') + '}';
  const v = (ex.variable || 'x').replace(/\\/g, '').replace(/,\s*/g, ', ');
  if (ex.answerType === 'list') return words('values, comma-separated');
  if (ex.answerType === 'antiderivative') return words(`antiderivative in ${v}, with +C`);
  if (ex.answerType === 'function') return words(`in terms of ${v}`);
  if (ex.check?.kind === 'limit') return `${words('exact value, ')}\\infty${words(', ')}-\\infty${words(' or DNE')}`;
  return words('exact value');
}

function configureMathfield(mf) {
  try {
    mf.inlineShortcuts = { ...mf.inlineShortcuts, DNE: '\\mathrm{DNE}', infinity: '\\infty' };
    mf.menuItems = [];
  } catch {}
  mf.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault(); e.stopPropagation();
      $('#go')?.click();
    }
  }, true);
}

document.addEventListener('keydown', (e) => {
  if (route.name === 'overview' && (e.key === ' ' || e.key === 'Enter') && document.activeElement === document.body) {
    e.preventDefault(); $('#study')?.click();
  }
  if (route.name === 'summary' && e.key === 'Enter' && document.activeElement === document.body) {
    e.preventDefault(); go('decks');
  }
});

async function submitAnswer() {
  const s = session; const ex = s.exercises[s.i];
  const mf = $('#ans');
  const user = mf.value.trim();
  if (!user || s.results[s.i] || s._checking) return;
  s._checking = true;
  $('#go').disabled = true;
  // Remember status/schedule before any mistake so "I was right" can undo a lapse cleanly.
  if (!s.snapshot) { const st = sec(s.id); s.snapshot = JSON.stringify({ status: st.status, card: st.card }); }

  const local = checkAnswer(ex, user);
  let result = { user, correct: local.verdict === 'correct', local: local.verdict, note: local.note || '', diagnosis: null, spot: null, pending: false };

  if (local.verdict !== 'correct') {
    // Ask Gemini what went wrong (and, if the local check couldn't decide, whether it's actually right).
    result.pending = true;
    result.correct = false;
    s.results[s.i] = result;
    s._checking = false;
    if (local.verdict === 'unknown') {
      $('#back').innerHTML = `<hr id="answer"><div class="muted" style="font-size:15px">Checking your answer…</div>`;
    } else {
      onWrong(ex, result);
      renderStudy();
    }
    try {
      const g = await geminiJSON(data.settings.model, { system: GRADE_SYSTEM, prompt: buildGradePrompt(ex, user, local.verdict), schema: gradeSchema });
      if (local.verdict === 'unknown' && g.correct) {
        result.correct = true;
      } else {
        result.diagnosis = g.diagnosis || null;
        result.spot = g.weakSpot || null;
        if (g.keyIsWrong) result.keyWarning = true;
        if (local.verdict === 'unknown') onWrong(ex, result);
        else updateWeakNote(ex, result);
      }
    } catch (err) {
      result.diagnosis = null;
      result.aiError = friendlyError(err);
      if (local.verdict === 'unknown') onWrong(ex, result);
    }
    result.pending = false;
    if (result.correct) onRight(ex);
    if (session === s && s.i === s.exercises.indexOf(ex)) renderStudy();
    save();
    return;
  }

  s.results[s.i] = result;
  s._checking = false;
  onRight(ex);
  save();
  renderStudy();
}

function onRight(ex) {
  const st = sec(session.id);
  // Getting a previously-missed topic right (in a later session) clears it.
  if (st.weak[ex.topic] && !session.missedTopics.has(ex.topic)) delete st.weak[ex.topic];
}

function onWrong(ex, result) {
  const s = session; const st = sec(s.id);
  s.wrong++;
  s.missedTopics.add(ex.topic);
  const w = st.weak[ex.topic] || { misses: 0 };
  w.misses = (w.misses || 0) + 1;
  w.date = srs.today();
  w.note = result.diagnosis || `Missed: ${ex.question.slice(0, 140)}`;
  w.spot = result.spot || w.spot || '';
  st.weak[ex.topic] = w;
  // A wrong answer drops the section to Weak immediately (so quitting mid-session can't dodge it).
  if (s.review && !s.graded) {
    s.grade = srs.applyReview(st, 'again');
    s.graded = true;
  } else if (st.status === 'learned') {
    srs.setStatus(st, 'weak');
  } else if (st.status === 'new') {
    st.status = 'weak';
  }
  save();
}

function updateWeakNote(ex, result) {
  const w = sec(session.id).weak[ex.topic];
  if (!w) return;
  if (result.diagnosis) w.note = result.diagnosis;
  if (result.spot) w.spot = result.spot;
  save();
}

function overrideCorrect() {
  const s = session; const ex = s.exercises[s.i]; const r = s.results[s.i];
  if (!r || r.correct) return;
  r.correct = true; r.overridden = true;
  s.wrong = Math.max(0, s.wrong - 1);
  s.missedTopics.delete(ex.topic);
  const st = sec(s.id);
  const w = st.weak[ex.topic];
  if (w) { w.misses -= 1; if (w.misses <= 0) delete st.weak[ex.topic]; }
  // Undo the lapse if this was the only miss.
  if (s.wrong === 0 && s.snapshot) {
    const snap = JSON.parse(s.snapshot);
    st.status = snap.status; st.card = snap.card;
    s.graded = false; s.grade = null;
  }
  save();
  renderStudy();
}

function renderBack(ex, res) {
  const back = $('#back');
  let html = `<hr id="answer">`;
  if (res.pending && res.local === 'unknown') {
    back.innerHTML = html + `<div class="muted" style="font-size:15px">Checking your answer…</div>`;
    return;
  }
  html += `<div class="verdict ${res.correct ? 'ok' : 'bad'}">${res.correct ? (res.overridden ? 'Counted as correct' : 'Correct') : 'Not quite'}</div>`;
  html += `<div class="compare">
      <span class="lbl">You</span><span class="val">${tex(clean(res.user))}</span>
      ${res.correct && !res.overridden ? '' : `<span class="lbl">Answer</span><span class="val">${tex(clean(ex.answer))}</span>`}
    </div>`;
  if (!res.correct) {
    if (res.pending) html += `<div class="diag muted">Working out what went wrong…</div>`;
    else if (res.diagnosis) html += `<div class="diag"><div id="diagtext"></div>${res.spot ? `<span class="spot">${esc(res.spot)}</span>` : ''}</div>`;
    else if (res.note) html += `<div class="diag muted">${esc(res.note)}</div>`;
    if (res.aiError) html += `<div class="diag muted" style="font-size:13px">(No diagnosis: ${esc(res.aiError)})</div>`;
    if (res.keyWarning) html += `<div class="diag muted" style="font-size:13px">Gemini thinks the answer key itself may be off — if you're sure, press "I was right".</div>`;
  }
  html += `<details class="solution" ${res.correct ? '' : 'open'}><summary>${res.correct ? 'Show solution' : 'Solution'}</summary><div class="body" id="soltext"></div></details>`;
  back.innerHTML = html;
  if (res.diagnosis && $('#diagtext')) richText($('#diagtext'), res.diagnosis);
  richText($('#soltext'), ex.solution);
}

function nextExercise() {
  const s = session;
  const r = s.results[s.i];
  if (r?.pending && r.local === 'unknown') return;
  if (s.i + 1 < s.exercises.length) { s.i++; renderStudy(); return; }
  finishSession();
}

function endSession() {
  const s = session;
  const answered = s?.results.filter(Boolean).length || 0;
  if (s && !s.loading && answered > 0 && answered < s.exercises.length) {
    if (!confirm('End the session early? A due review only counts once every exercise is answered (mistakes already count).')) return;
  }
  if (s && answered === s.exercises.length && answered > 0) return finishSession();
  const id = s?.id;
  session = null;
  go('overview', { id });
}

function finishSession() {
  const s = session; const st = sec(s.id);
  if (s.done) return go('summary');
  s.done = true;
  const correct = s.results.filter((r) => r?.correct).length;
  const total = s.exercises.length;
  if (s.review && !s.graded) {
    s.grade = srs.applyReview(st, srs.gradeSession({ wrong: s.wrong, hinted: s.hinted }));
    s.graded = true;
  }
  st.history.push({ date: srs.today(), correct, total, review: s.review, grade: s.grade?.grade || null, hints: s.hinted });
  st.history = st.history.slice(-40);
  st.recent = [...(st.recent || []), ...s.exercises.map((e) => e.question)].slice(-20);
  bumpStudied();
  save();
  go('summary');
}

// ---------------------------------------------------------------- summary

function renderSummary() {
  const s = session;
  if (!s) return go('decks');
  const S = SECTIONS[s.id]; const st = sec(s.id);
  const correct = s.results.filter((r) => r?.correct).length;
  const total = s.exercises.length;

  let line = '';
  if (s.review && s.grade) {
    const g = s.grade.grade;
    if (g === 'again') line = `Dropped to <b class="c-weak">Weak</b>. Retest ${relDue(st.card.due)}.`;
    else if (g === 'hard') line = `Still learned, but you needed a hint — next review ${relDue(st.card.due)}.`;
    else line = `Solid. Next review ${relDue(st.card.due)}.`;
  } else if (s.wrong) {
    line = st.status === 'weak' ? `Marked <b class="c-weak">Weak</b>.${st.card ? ` Retest ${relDue(st.card.due)}.` : ''}` : 'Mistakes logged below.';
  } else {
    line = st.status === 'learned' ? `Practice only — schedule unchanged${st.card ? `, next review ${relDue(st.card.due)}` : ''}.` : 'Clean run.';
  }

  const missed = s.exercises.map((ex, i) => ({ ex, r: s.results[i] })).filter((x) => x.r && !x.r.correct);
  let list = '';
  if (missed.length) {
    list = `<div class="desc"><h4>What to work on</h4><ul>`;
    for (const { ex, r } of missed) {
      list += `<li><span class="tname">${esc(ex.topic)}</span>${r.spot ? ` — ${esc(r.spot)}` : ''}<div class="wnote" data-note="${esc(r.diagnosis || r.note || 'No diagnosis — see the solution.')}"></div></li>`;
    }
    list += `</ul></div>`;
  }

  main.innerHTML = `<div class="overview">
      <h3>${S.id} ${esc(S.title)}</h3>
      <div class="chap">${s.review ? 'Review' : 'Practice'} finished</div>
      <div style="font-size:34px;font-weight:600;margin:8px 0 6px">${correct} / ${total}</div>
      <div style="margin-bottom:22px">${line}</div>
      <div class="row" style="display:flex;gap:8px;justify-content:center">
        <button class="btn primary" id="decks">Decks</button>
        ${st.status !== 'learned' && !s.wrong ? '<button class="btn" id="learn">Mark as Learned</button>' : ''}
        <button class="btn" id="again">Practice Again</button>
      </div>
      ${list}
    </div>`;
  main.querySelectorAll('.wnote').forEach((el) => richText(el, el.dataset.note));
  setBottom('');
  $('#decks').onclick = () => go('decks');
  $('#again').onclick = () => startSession(s.id);
  const l = $('#learn');
  if (l) l.onclick = () => { srs.markLearned(st); save(); go('overview', { id: s.id }); };
  $('#decks').focus();
}

// ---------------------------------------------------------------- stats

function renderStats() {
  setBottom('');
  const ids = Object.keys(SECTIONS);
  const c = { learned: 0, weak: 0, red: 0, new: 0 };
  ids.forEach((id) => c[sec(id).status]++);
  const pct = (n) => (100 * n) / ids.length;
  const days = 30;
  const fc = Array(days).fill(0);
  ids.forEach((id) => {
    const card = sec(id).card;
    if (!card) return;
    const n = Math.max(0, srs.daysUntil(card.due));
    if (n < days) fc[n]++;
  });
  const max = Math.max(1, ...fc);
  const topics = ids.flatMap((id) => Object.entries(sec(id).weak).map(([t, w]) => ({ id, t, w })))
    .sort((a, b) => b.w.misses - a.w.misses).slice(0, 12);

  main.innerHTML = `<div class="stats">
      <h3>Mastery</h3>
      <div class="bars">
        <span style="width:${pct(c.learned)}%;background:var(--green)"></span>
        <span style="width:${pct(c.weak)}%;background:var(--yellow)"></span>
        <span style="width:${pct(c.red)}%;background:var(--red)"></span>
      </div>
      <div class="legend"><span><span class="c-due">${c.learned}</span> learned</span><span><span class="c-weak">${c.weak}</span> weak</span><span><span class="c-red">${c.red}</span> need to learn</span><span>${c.new} not assessed</span></div>
      <h3>Due over the next 30 days</h3>
      <div class="forecast">${fc.map((n, i) => `<div title="${i === 0 ? 'today' : '+' + i + 'd'}: ${n}" style="height:${(n / max) * 100}%;${n ? '' : 'opacity:0'}"></div>`).join('')}</div>
      <div class="forecast-x"><span>today</span><span>+15d</span><span>+29d</span></div>
      <h3>Most-missed topics</h3>
      ${topics.length ? `<div class="desc" style="border:0;margin:0;padding:0"><ul>${topics.map(({ id, t, w }) => `<li><a data-open="${id}"><span class="sid muted">${id}</span> <span class="tname">${esc(t)}</span></a>${w.spot ? ` — ${esc(w.spot)}` : ''} <span class="when">${w.misses}×</span></li>`).join('')}</ul></div>` : '<div class="muted">Nothing yet.</div>'}
    </div>`;
  main.querySelectorAll('[data-open]').forEach((a) => { a.onclick = () => go('overview', { id: a.dataset.open }); });
}

// ---------------------------------------------------------------- settings

async function renderSettings() {
  setBottom('');
  const models = data.settings.models || [];
  const opts = [...new Set([data.settings.model, ...models].filter(Boolean))];
  main.innerHTML = `<div class="panel" style="margin-top:5vh">
      <h2>Settings</h2>
      <label for="model">Gemini model</label>
      <div style="display:flex;gap:8px"><select id="model">${opts.map((m) => `<option ${m === data.settings.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
      <button class="btn" id="refresh" title="Reload the model list">↻</button></div>
      <div class="note">Flash models are the sweet spot on the free tier. "Lite" models have higher limits but make more mistakes.</div>
      <label for="per">Exercises per session</label>
      <input id="per" type="number" min="3" max="8" value="${data.settings.perSession || 5}">
      <div class="note">One per difficulty level at 5. Fewer = faster and lighter on the free quota.</div>
      <label>API key</label>
      <div class="row" style="margin-top:0"><button class="btn" id="rekey">Replace key</button><span class="muted" id="msg"></span></div>
      <hr>
      <label>Progress</label>
      <div class="row" style="margin-top:0"><button class="btn" id="reset"><span class="danger">Reset all progress…</span></button></div>
    </div>`;
  $('#model').onchange = (e) => { data.settings.model = e.target.value; save(); };
  $('#per').onchange = (e) => { data.settings.perSession = Math.max(3, Math.min(8, parseInt(e.target.value, 10) || 5)); e.target.value = data.settings.perSession; save(); };
  $('#rekey').onclick = () => go('key');
  $('#refresh').onclick = async () => {
    $('#msg').textContent = 'Loading models…';
    try {
      data.settings.models = await listModels();
      if (!data.settings.models.includes(data.settings.model)) data.settings.model = pickModel(data.settings.models);
      save(); renderSettings();
    } catch (err) { $('#msg').textContent = friendlyError(err); }
  };
  $('#reset').onclick = () => {
    if (!confirm('Reset every section to "Not assessed" and delete all history and weak spots? This can\'t be undone.')) return;
    const settings = data.settings;
    data = blank(); data.settings = settings; save(); go('decks');
  };
}

// ---------------------------------------------------------------- due reminders

// Dock badge = number of sections due. If the app is left open past midnight and
// new sections come due, post one notification (like Anki's due counts, but it tells you).
function checkDue() {
  if (!data) return;
  const due = Object.keys(SECTIONS).filter((id) => srs.isDue(sec(id)));
  window.api.setBadge(due.length);
  const fresh = due.filter((id) => !(data.notified?.[srs.today()] || []).includes(id));
  if (fresh.length && !document.hasFocus()) {
    try {
      const n = new Notification('Calculus SR', { body: `${due.length} section${due.length === 1 ? '' : 's'} due: ${due.join(', ')}`, silent: true });
      n.onclick = () => { window.focus(); if (!session) go('decks'); };
    } catch {}
  }
  data.notified = { [srs.today()]: due };
  save();
  if (route.name === 'decks' && !session) renderDecks();
}
setInterval(checkDue, 30 * 60 * 1000);

// ---------------------------------------------------------------- version + auto-update

let appVersion = '';
let updateReady = false;

function renderVersion(st = {}) {
  const el = $('#version');
  let extra = '';
  if (st.state === 'downloading') extra = ` · <span class="upd">updating to v${esc(st.version)}${st.progress ? ` ${Math.round(st.progress * 100)}%` : '…'}</span>`;
  else if (st.state === 'ready') extra = ` · <span class="upd">v${esc(st.version)} ready${session ? ' — restarts after this session' : ' — restarting'}</span>`;
  el.innerHTML = `v${esc(appVersion)}${extra}`;
  el.title = st.state === 'error' ? `Update check failed: ${st.error}` : '';
}

// Restart into the new version as soon as you're not mid-session.
async function maybeInstallUpdate() {
  if (!updateReady || session || route.name === 'study' || route.name === 'summary') return;
  updateReady = false;
  clearTimeout(saveTimer);
  await window.api.save(data);
  const ok = await window.api.installUpdate();
  if (!ok) renderVersion({});
}

window.api.onUpdate((st) => {
  renderVersion(st);
  if (st.state === 'ready') { updateReady = true; maybeInstallUpdate(); }
});

// ---------------------------------------------------------------- boot

(async function boot() {
  appVersion = await window.api.version();
  renderVersion(await window.api.updateStatus());
  data = (await window.api.load()) || blank();
  data = { ...blank(), ...data, settings: { ...blank().settings, ...(data.settings || {}) } };
  if (!(await window.api.hasKey())) return go('key', { first: true });
  if (!data.settings.model) {
    try { data.settings.models = await listModels(); data.settings.model = pickModel(data.settings.models); save(); } catch {}
  }
  go('decks');
  checkDue();
})();
