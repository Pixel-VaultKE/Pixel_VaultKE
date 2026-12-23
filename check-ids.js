#!/usr/bin/env node
/* Pixel Hub migration guard.
   Usage: node tools/check-ids.js <baseline.html> <candidate.html> [extra.js|css ...]
   Fails (exit 1) if the candidate:
     - drops any element id the baseline had,
     - lacks an id that the candidate's own JS looks up,
     - no longer contains a class name the baseline JS adds/removes/toggles/queries,
     - has an inline <script> that does not parse.
   Static check only: it proves nothing about behaviour, it catches the
   commonest migration breakage (a renamed or deleted hook). */
const fs = require('fs'), vm = require('vm');

function scan(html) {
  const ids = new Set(), refIds = new Set(), jsClasses = new Set(), scripts = [];
  let m;
  const idRe = /\bid\s*=\s*\\?["']([^"'\\\s]+)\\?["']/g;
  while ((m = idRe.exec(html))) ids.add(m[1]);
  const scRe = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = scRe.exec(html))) {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    if (/type\s*=\s*["'](?!module|text\/javascript)/i.test(tag)) continue; // JSON-LD etc, not JS
    scripts.push(m[1]);
  }
  const js = scripts.join('\n');
  const refRes = [
    /getElementById\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\$\(\s*['"]([A-Za-z][\w-]*)['"]\s*\)/g,
    /querySelector(?:All)?\(\s*['"]#([\w-]+)['"]/g
  ];
  refRes.forEach(re => { while ((m = re.exec(js))) refIds.add(m[1]); });
  const clsRes = [
    /classList\.(?:add|remove|toggle|contains)\(([^)]*)\)/g,
    /querySelector(?:All)?\(\s*['"][^'"]*?\.([\w-]+)/g
  ];
  let cm;
  while ((cm = clsRes[0].exec(js))) {
    (cm[1].match(/['"]([\w-]+)['"]/g) || []).forEach(s => jsClasses.add(s.slice(1, -1)));
  }
  while ((cm = clsRes[1].exec(js))) jsClasses.add(cm[1]);
  return { ids, refIds, jsClasses, scripts };
}
function classPresent(html, cls) {
  return new RegExp('[\\s"\'.]' + cls.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&') + '(?=[\\s"\'{:.,>\\[)#+~]|$)').test(html);
}

const [, , basePath, candPath, ...extra] = process.argv; // extra: JS/CSS files that now hold moved behaviour
if (!basePath || !candPath) { console.error('usage: check-ids.js <baseline.html> <candidate.html>'); process.exit(2); }
const baseHtml = fs.readFileSync(basePath, 'utf8'), candHtml = fs.readFileSync(candPath, 'utf8');
const extraText = extra.map(f => fs.readFileSync(f, 'utf8')).join('\n');
const base = scan(baseHtml), cand = scan(candHtml);
const problems = [];

base.ids.forEach(id => { if (!cand.ids.has(id)) problems.push('id removed: #' + id); });
cand.refIds.forEach(id => { if (!cand.ids.has(id)) problems.push('JS looks up #' + id + ' but no such id in candidate (may be created at runtime: verify)'); });
base.jsClasses.forEach(c => { if (!classPresent(candHtml + '\n' + extraText, c)) problems.push('class used by JS missing: .' + c); });
cand.scripts.forEach((s, i) => { try { new vm.Script(s); } catch (e) { problems.push('inline script #' + (i + 1) + ' does not parse: ' + e.message); } });

console.log('baseline: ' + base.ids.size + ' ids, ' + base.refIds.size + ' JS id lookups, ' + base.jsClasses.size + ' JS classes');
console.log('candidate: ' + cand.ids.size + ' ids, ' + cand.scripts.length + ' inline scripts parsed');
if (problems.length) { console.log('FAIL (' + problems.length + ')'); problems.forEach(p => console.log(' - ' + p)); process.exit(1); }
console.log('PASS');
