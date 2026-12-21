// Builds directory/index.html + directory/data.json from every Easy2 platform's public list (/api/gids).
// Run by .github/workflows/directory.yml every few hours. Node 18+ (global fetch), no dependencies.
// Test locally:  node scripts/build-directory.mjs   (DIRECTORY_HOSTS=http://localhost:8787 to point at a mock)
import fs from 'node:fs';

const HOSTS = (process.env.DIRECTORY_HOSTS ? process.env.DIRECTORY_HOSTS.split(',') : [
  'https://groupcast.app', 'https://word4me.app', 'https://easy2try.app', 'https://easy2community.app',
  'https://artcast.app', 'https://clientcast.app', 'https://cookingcast.app', 'https://hobbycast.app',
  'https://learnercast.app', 'https://supportercast.app',
]);                                   // easy2.work is the test platform and is left out on purpose
const LABELS = {
  'https://groupcast.app': 'Groupcast', 'https://word4me.app': 'Word4Me', 'https://easy2try.app': 'Easy2Try',
  'https://easy2community.app': 'Easy2Community', 'https://artcast.app': 'Artcast', 'https://clientcast.app': 'Clientcast',
  'https://cookingcast.app': 'Cookingcast', 'https://hobbycast.app': 'Hobbycast', 'https://learnercast.app': 'Learnercast',
  'https://supportercast.app': 'Supportercast',
};
// Where people get the app. Leave a value '' to hide that button until the app is on Google Play / the App Store.
const APPS = {
  diary: process.env.APP_DIARY_URL || '',     // e.g. https://play.google.com/store/apps/details?id=app.easy2.easy2_diary
  connect: process.env.APP_CONNECT_URL || '',
};
const OUT = new URL('../directory/', import.meta.url).pathname;
const DATA = OUT + 'data.json';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (s, n = 120) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

let previous = {};
try { previous = JSON.parse(fs.readFileSync(DATA, 'utf8')).platforms || {}; } catch { /* first run */ }

async function one(host) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(host + '/api/gids', { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const items = (Array.isArray(j.items) ? j.items : []).map((m) => ({
      code: clean(m.code, 40), name: clean(m.name), kind: clean(m.kind, 20), tema: clean(m.tema, 20) || 'ocean',
      url: /^https:\/\//.test(m.url || '') ? String(m.url).slice(0, 200) : '',
      branches: Array.isArray(m.branches) ? m.branches.slice(0, 200).map((b) => ({ name: clean(b.name || b.naam), code: clean(b.code, 40) })).filter((b) => b.name) : [],
    })).filter((m) => m.code && m.name);
    return { ok: true, items };
  } catch (e) {
    console.warn(host, 'failed:', e.message);
    return { ok: false, items: previous[host]?.items || [] };   // keep what we had, so one bad hour does not empty the list
  } finally { clearTimeout(t); }
}

const results = await Promise.all(HOSTS.map(one));
const platforms = {}; let failed = 0;
HOSTS.forEach((h, i) => { platforms[h] = { label: LABELS[h] || h.replace(/^https?:\/\//, ''), items: results[i].items }; if (!results[i].ok) failed++; });
if (failed === HOSTS.length && Object.keys(previous).length) { console.error('Every platform failed; leaving the page as it is.'); process.exit(0); }

const total = Object.values(platforms).reduce((n, p) => n + p.items.length, 0);
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(DATA, JSON.stringify({ updated: new Date().toISOString(), platforms }, null, 1));

const kindLabel = (k) => (k === 'group' ? 'Group with branches' : '');
const cards = Object.entries(platforms).filter(([, p]) => p.items.length).map(([host, p]) => `
<section class="plat" data-plat="${esc(p.label)}"><h2>${esc(p.label)} <small>${p.items.length}</small></h2><ul>${p.items.sort((a, b) => a.name.localeCompare(b.name)).map((m) => `
<li class="card" data-s="${esc((m.name + ' ' + m.code + ' ' + m.branches.map((b) => b.name).join(' ')).toLowerCase())}">
 <div class="nm">${esc(m.name)}</div>
 <div class="meta">${kindLabel(m.kind) ? `<span class="pill">${kindLabel(m.kind)}</span>` : ''}${m.branches.length ? `<span class="pill">${m.branches.length} branches</span>` : ''}</div>
 <div class="code">Number to type in the app: <b>${esc(m.code)}</b></div>
 ${m.url ? `<a class="open" href="${esc(m.url)}" rel="noopener">Open on the web</a>` : ''}
 ${m.branches.length ? `<details><summary>Branches</summary><ul class="br">${m.branches.map((b) => `<li>${esc(b.name)}${b.code ? ` <span class="c">${esc(b.code)}</span>` : ''}</li>`).join('')}</ul></details>` : ''}
</li>`).join('')}</ul></section>`).join('');

const when = new Date().toLocaleString('en-ZA', { timeZone: 'Africa/Johannesburg', dateStyle: 'long', timeStyle: 'short' });
const btn = (u, t) => (u ? `<a class="btn" href="${esc(u)}" rel="noopener">${t}</a>` : '');
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Churches, schools and businesses on Easy2</title>
<meta name="description" content="Find a church, school or business that shares its news and messages through the Easy2 apps. Type its number into the app to follow it.">
<style>
:root{--bg:#f7f5ef;--fg:#1d2433;--soft:#5b6477;--card:#fff;--line:#e2ddd0;--accent:#d63d6a}
@media (prefers-color-scheme:dark){:root{--bg:#141a28;--fg:#eef1f7;--soft:#a3adc2;--card:#1d2536;--line:#2c3650;--accent:#ff7da1}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:860px;margin:0 auto;padding:28px 18px 60px}
h1{font-size:1.7rem;margin:0 0 6px}p.lead{color:var(--soft);margin:0 0 18px}
.how{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:0 0 18px}.how ol{margin:6px 0 0 18px;padding:0}
.btn{display:inline-block;margin:8px 8px 0 0;padding:9px 14px;border-radius:10px;background:var(--accent);color:#fff;text-decoration:none;font-weight:600}
input{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--fg);font-size:1rem;margin:0 0 6px}
.plat h2{font-size:1.15rem;margin:22px 0 8px}.plat small{color:var(--soft);font-weight:400}
ul{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.nm{font-weight:650}.meta{margin:4px 0}.pill{display:inline-block;font-size:.75rem;border:1px solid var(--line);border-radius:99px;padding:1px 8px;margin-right:4px;color:var(--soft)}
.code{font-size:.88rem;color:var(--soft)}.code b{color:var(--fg);font-size:1rem;letter-spacing:.03em}
.open{display:inline-block;margin-top:6px;font-size:.88rem;color:var(--accent)}details{margin-top:6px;font-size:.88rem}.br{display:block;margin:4px 0 0 16px;list-style:disc}.c{color:var(--soft)}
.none{display:none;color:var(--soft);padding:14px 0}footer{margin-top:34px;color:var(--soft);font-size:.85rem}footer a{color:var(--accent)}
</style></head><body><main>
<h1>Churches, schools and businesses on Easy2</h1>
<p class="lead">These groups chose to be on this list. Follow one in the app to get its news and messages on your phone.</p>
<div class="how"><b>How to follow one</b><ol><li>Install the app.</li><li>Choose <i>Add a group</i> and type the number you see below.</li></ol>${btn(APPS.diary, 'Get Easy2 Diary')}${btn(APPS.connect, 'Get Easy2 Connect')}</div>
<input id="q" type="search" placeholder="Search by name, town or number" aria-label="Search">
<div id="none" class="none">Nothing found. Try another word.</div>
${total ? cards : '<p class="lead">No groups are listed yet.</p>'}
<footer>Updated ${esc(when)}. Want your group on this list? Ask your group admin to switch on <i>Show in the list</i>. <a href="https://easy2.co.za">easy2.co.za</a> · <a href="../">Privacy</a></footer>
</main>
<script>
(function(){var q=document.getElementById('q'),none=document.getElementById('none');
function f(){var v=q.value.trim().toLowerCase(),shown=0;
document.querySelectorAll('.plat').forEach(function(p){var any=0;p.querySelectorAll('.card').forEach(function(c){var m=!v||c.getAttribute('data-s').indexOf(v)>-1;c.style.display=m?'':'none';if(m){any++;shown++}});p.style.display=any?'':'none'});
none.style.display=shown?'none':'block'}
q.addEventListener('input',f)})();
</script></body></html>`;
fs.writeFileSync(OUT + 'index.html', html);
console.log(`Directory built: ${total} listed across ${Object.values(platforms).filter((p) => p.items.length).length} platforms (${failed} platform(s) unreachable).`);
