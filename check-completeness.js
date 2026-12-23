'use strict';
// Source-completeness check: every local src/href/import/require/url() reference and every /api/* call must resolve to a file.
const fs = require('fs'), path = require('path'); const root = process.cwd(); const miss = []; let refs = 0;
const skip = /^(node_modules|\.git|docs\/audit\/tmp)/; const files = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name), r = path.relative(root, p); if (skip.test(r)) continue; f.isDirectory() ? walk(p) : files.push(r); } })(root);
const ext = (u) => /^(https?:|\/\/|data:|mailto:|tel:|#|javascript:|blob:|wa\.me|sms:)/.test(u) || u.includes('${') || u.includes('{{') || /['"+]/.test(u);
function check(from, u) { if (!u || ext(u)) return; refs++; u = u.split('#')[0].split('?')[0]; if (!u) return;
  const t = u.startsWith('/') ? path.join(root, u) : path.join(root, path.dirname(from), u);
  if (u.startsWith('/_vercel/')) return; if (fs.existsSync(t) || fs.existsSync(t + '.html') || fs.existsSync(t + '.js')) return; miss.push(from + ' -> ' + u); }
for (const f of files) { let s; if (/\.(html|css|js)$/.test(f) && !/^(tests|docs)\//.test(f) && !/node_modules/.test(f)) s = fs.readFileSync(path.join(root, f), 'utf8'); else continue;
  if (f.endsWith('.html')) { for (const m of s.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)) check(f, m[1]); }
  if (f.endsWith('.css')) { for (const m of s.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) check(f, m[1]); for (const m of s.matchAll(/@import\s+["']([^"']+)["']/g)) check(f, m[1]); }
  if (f.endsWith('.js')) { for (const m of s.matchAll(/require\(\s*["'](\.{1,2}\/[^"']+)["']\s*\)/g)) check(f, m[1]); for (const m of s.matchAll(/from\s+["'](\.{1,2}\/[^"']+)["']/g)) check(f, m[1]); }
  for (const m of s.matchAll(/["'`](\/api\/[a-zA-Z0-9_-]+)["'`]/g)) { refs++; if (!fs.existsSync(path.join(root, m[1].slice(1) + '.js'))) miss.push(f + ' -> API route ' + m[1] + ' has no api file'); } }
console.log('references checked:', refs); console.log('unresolved:', miss.length); miss.forEach((m) => console.log('  MISSING', m)); process.exit(miss.length ? 1 : 0);
