// Local, deterministic math checking. Two jobs:
//  1. verifyExercise(): catch wrong answer keys from the model before you ever see them
//     (numeric derivative / antiderivative / limit / integral checks).
//  2. checkAnswer(): compare your typed answer to the key by evaluating both at sample
//     points, so equivalent forms (x^{-1} vs 1/x, factored vs expanded) count as correct.
// Anything it can't decide returns 'unknown' and gets handed to Gemini.

import { ComputeEngine, compile } from '../node_modules/@cortex-js/compute-engine/dist/esm-min/compute-engine.js';

const ce = new ComputeEngine();
const cache = new Map();

const PTS = [0.37, 0.83, 1.29, 1.71, 2.43, -0.61, -1.37, 3.1, 0.12, 4.7, -2.6, 0.55];

function real(v) {
  if (typeof v === 'number') return v;
  if (v && typeof v.re === 'number') return Math.abs(v.im) > 1e-10 * Math.max(1, Math.abs(v.re)) ? NaN : v.re;
  if (typeof v === 'boolean') return NaN;
  return NaN;
}

export function clean(latex) {
  let s = String(latex ?? '').trim();
  s = s.replace(/^\$+|\$+$/g, '').replace(/^\\\(|\\\)$/g, '').replace(/^\\\[|\\\]$/g, '');
  s = s.replace(/\\[dt]frac/g, '\\frac')
    .replace(/\\varepsilon/g, '\\epsilon')
    .replace(/\\(?:,|;|:|!|quad|qquad)/g, ' ')
    .replace(/\\displaystyle/g, '')
    .replace(/\\operatorname\{([a-z]+)\}/g, '\\$1')
    .replace(/\\mathrm\{d\}/g, 'd')
    .replace(/\\exponentialE/g, 'e')
    .replace(/\\imaginaryI/g, 'i')
    .replace(/\\placeholder\{\}/g, '')
    .trim();
  return s;
}

function isDNE(s) {
  const t = s.replace(/\\(?:text|mathrm|mathit|textrm|operatorname)\{([^}]*)\}/g, '$1').replace(/[\s{}\\]/g, '').toUpperCase();
  return t === 'DNE' || t === 'DOESNOTEXIST' || t === 'DOESN\'TEXIST';
}

// Take the right-hand side of "y = ...", "f'(x) = ...", "x = 3".
function rhs(s) {
  const depth0 = splitTop(s, '=');
  return depth0[depth0.length - 1].trim();
}

function stripConstant(s) {
  return s.replace(/\s*\+\s*(?:C|K|c)\s*$/, '').replace(/^\s*(?:C|K)\s*\+\s*/, '');
}

function stripUnits(s) {
  return s.replace(/\\(?:text|mathrm)\{[^}]*\}/g, '').replace(/\^\{?\\circ\}?/g, '').trim();
}

// Split on a separator at brace/paren depth 0.
function splitTop(s, sep) {
  const out = []; let depth = 0; let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{' || ch === '(' || ch === '[') depth++;
    else if (ch === '}' || ch === ')' || ch === ']') depth--;
    if (depth === 0 && s.startsWith(sep, i)) { out.push(cur); cur = ''; i += sep.length - 1; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

export function compileLatex(latex) {
  const key = latex;
  if (cache.has(key)) return cache.get(key);
  let res = null;
  try {
    const expr = ce.parse(latex);
    if (expr.isValid === false || /Error/.test(JSON.stringify(expr.json))) throw new Error('parse');
    const c = compile(expr);
    if (!c?.success) throw new Error('compile');
    const vars = (expr.unknowns || []).map(String);
    res = { run: (env) => { try { return real(c.run(env)); } catch { return NaN; } }, vars };
  } catch { res = null; }
  cache.set(key, res);
  return res;
}

function close(a, b, rel = 1e-6, abs = 1e-9) {
  if (a === b) return true; // infinities
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= abs + rel * Math.max(1, Math.abs(a), Math.abs(b));
}

function envFor(vars, i) {
  const env = {};
  vars.forEach((v, k) => { env[v] = PTS[(i + 3 * k) % PTS.length] * (k % 2 ? 1.13 : 1); });
  return env;
}

function constValue(latex) {
  const c = compileLatex(latex);
  if (!c) return null;
  const bad = c.vars.filter((v) => !['Pi', 'ExponentialE'].includes(v));
  if (bad.length) return null;
  return c.run({});
}

function decimals(s) {
  const m = s.match(/\d\.(\d+)/);
  return m ? m[1].length : 0;
}

// ---------- answer checking ----------

// Returns { verdict: 'correct' | 'wrong' | 'unknown', note }
export function checkAnswer(ex, rawUser) {
  let user = clean(rawUser);
  let key = clean(ex.answer);
  if (!user) return { verdict: 'wrong', note: 'Empty answer.' };

  const type = ex.answerType;
  try {
    if (type === 'list') return checkList(key, user);
    if (type === 'function' || type === 'antiderivative') return checkFunction(ex, key, user, type === 'antiderivative');
    return checkValue(key, user);
  } catch {
    return { verdict: 'unknown' };
  }
}

function checkValue(key, user) {
  key = rhs(key); user = rhs(user);
  if (isDNE(key) || isDNE(user)) return { verdict: isDNE(key) === isDNE(user) ? 'correct' : 'wrong' };
  key = stripUnits(key); user = stripUnits(user);
  const k = constValue(key);
  const u = constValue(user);
  if (k == null || Number.isNaN(k)) return { verdict: 'unknown' };
  if (u == null || Number.isNaN(u)) return { verdict: 'unknown' };
  if (close(k, u)) return { verdict: 'correct' };
  // Rounded answers: if the key is a decimal, accept anything within half a unit of its last place.
  const d = decimals(key);
  if (d && Math.abs(k - u) <= 0.5 * 10 ** -d * 1.001 + 1e-12) return { verdict: 'correct' };
  // You typed a decimal for an exact key: accept it if it's correct to the places you gave (≥ 3).
  const du = decimals(user);
  if (du >= 3 && Math.abs(k - u) <= 0.5 * 10 ** -du * 1.001) return { verdict: 'correct' };
  return { verdict: 'wrong' };
}

function listItems(s) {
  s = s.replace(/\\(?:text|mathrm)\{\s*(?:and|or)\s*\}/g, ',').replace(/\\(?:lbrace|rbrace)|\\\{|\\\}/g, '');
  const parts = splitTop(s, ',').map((p) => rhs(p.trim())).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const pm = p.match(/^\\pm\s*(.+)$/);
    if (pm) { const v = constValue(pm[1]); out.push(v, v == null ? null : -v); }
    else out.push(constValue(p));
  }
  return out;
}

function checkList(key, user) {
  const k = listItems(key); const u = listItems(user);
  if (k.some((v) => v == null || Number.isNaN(v))) return { verdict: 'unknown' };
  if (u.some((v) => v == null || Number.isNaN(v))) return { verdict: 'unknown' };
  if (k.length !== u.length) return { verdict: 'wrong', note: `Expected ${k.length} value${k.length === 1 ? '' : 's'}, got ${u.length}.` };
  const rest = [...u];
  for (const v of k) {
    const i = rest.findIndex((w) => close(v, w));
    if (i < 0) return { verdict: 'wrong' };
    rest.splice(i, 1);
  }
  return { verdict: 'correct' };
}

function checkFunction(ex, key, user, upToConstant) {
  key = rhs(key); user = rhs(user);
  if (upToConstant) { key = stripConstant(key); user = stripConstant(user); }
  const k = compileLatex(key); const u = compileLatex(user);
  if (!k) return { verdict: 'unknown' };
  if (!u) return { verdict: 'unknown' };
  const declared = String(ex.variable || '').split(/[,\s]+/).map((v) => v.replace(/\\/g, '')).filter(Boolean);
  const vars = [...new Set([...declared, ...k.vars])];
  const strange = u.vars.filter((v) => !vars.includes(v));
  if (strange.length) return { verdict: 'wrong', note: `Your answer uses ${strange.join(', ')}, which isn't a variable here.` };

  let agree = 0; let offset = null;
  for (let i = 0; i < PTS.length; i++) {
    const env = envFor(vars, i);
    const a = k.run(env); const b = u.run(env);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    if (upToConstant) {
      const d = b - a;
      if (offset == null) offset = d;
      if (!close(d, offset, 1e-6, 1e-7)) return { verdict: 'wrong' };
    } else if (!close(a, b)) {
      return { verdict: 'wrong' };
    }
    agree++;
  }
  return agree >= 3 ? { verdict: 'correct' } : { verdict: 'unknown' };
}

// ---------- verifying the model's answer key ----------

function numDeriv(f, env, v) {
  const x = env[v];
  const h = 1e-5 * Math.max(1, Math.abs(x));
  const a = f.run({ ...env, [v]: x + h }); const b = f.run({ ...env, [v]: x - h });
  return (a - b) / (2 * h);
}

function simpson(f, v, a, b, n = 600) {
  const h = (b - a) / n; let s = 0;
  for (let i = 0; i <= n; i++) {
    const y = f.run({ [v]: a + i * h });
    if (!Number.isFinite(y)) return NaN;
    s += y * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2);
  }
  return (s * h) / 3;
}

// Returns 'pass' | 'fail' | 'skip'
export function verifyExercise(ex) {
  const chk = ex.check || {};
  const kind = chk.kind || 'none';
  if (kind === 'none') return 'skip';
  try {
    const v = (String(chk.variable || ex.variable || 'x').split(/[,\s]+/)[0] || 'x').replace(/\\/g, '');
    const f = compileLatex(clean(chk.f));
    if (!f) return 'skip';
    const ans = stripConstant(rhs(clean(ex.answer)));

    if (kind === 'derivative' || kind === 'antiderivative') {
      const hasAt = chk.at !== undefined && chk.at !== null && String(chk.at).trim() !== '';
      if (kind === 'derivative' && hasAt) {
        const at = constValue(clean(String(chk.at)));
        const want = constValue(ans);
        if (at == null || want == null || !Number.isFinite(want)) return 'skip';
        const got = numDeriv(f, { [v]: at }, v);
        if (!Number.isFinite(got)) return 'skip';
        return close(got, want, 1e-4, 1e-6) ? 'pass' : 'fail';
      }
      const A = compileLatex(ans);
      if (!A) return 'skip';
      let ok = 0;
      for (let i = 0; i < PTS.length; i++) {
        const env = { [v]: PTS[i] };
        const lhs = kind === 'derivative' ? A.run(env) : numDeriv(A, env, v);
        const rhsV = kind === 'derivative' ? numDeriv(f, env, v) : f.run(env);
        if (!Number.isFinite(lhs) || !Number.isFinite(rhsV) || Math.abs(rhsV) > 1e6) continue;
        if (!close(lhs, rhsV, 1e-4, 1e-6)) return 'fail';
        ok++;
      }
      return ok >= 3 ? 'pass' : 'skip';
    }

    if (kind === 'integral') {
      const a = constValue(clean(String(chk.lower))); const b = constValue(clean(String(chk.upper)));
      const want = constValue(ans);
      if ([a, b, want].some((x) => x == null || !Number.isFinite(x))) return 'skip';
      const got = simpson(f, v, a, b);
      if (!Number.isFinite(got)) return 'skip';
      return close(got, want, 1e-4, 1e-6) ? 'pass' : 'fail';
    }

    if (kind === 'limit') {
      if (isDNE(ans)) return 'skip';
      const want = constValue(ans);
      if (want == null || Number.isNaN(want)) return 'skip';
      const atStr = clean(String(chk.at));
      const at = constValue(atStr);
      if (at == null || Number.isNaN(at)) return 'skip';
      const side = chk.side || 'both';
      let samples;
      if (!Number.isFinite(at)) {
        const sgn = at > 0 ? 1 : -1;
        samples = [[sgn * 1e5], [sgn * 1e7]];
      } else {
        const hs = [1e-4, 1e-6];
        samples = hs.map((h) => side === 'left' ? [at - h] : side === 'right' ? [at + h] : [at - h, at + h]);
      }
      const vals = samples.map((xs) => xs.map((x) => f.run({ [v]: x })));
      const last = vals[vals.length - 1];
      if (last.some((y) => Number.isNaN(y))) return 'skip';
      if (!Number.isFinite(want)) {
        const big = last.every((y) => Math.sign(y) === Math.sign(want) && Math.abs(y) > 1e3);
        return big ? 'pass' : 'fail';
      }
      return last.every((y) => close(y, want, 1e-2, 1e-2)) ? 'pass' : 'fail';
    }
  } catch {
    return 'skip';
  }
  return 'skip';
}
