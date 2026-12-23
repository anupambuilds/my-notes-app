// The GitHub storage against a stand-in for api.github.com. Run from the repository root: node dev/test-github.mjs <outdir>
import http from 'http'; import fs from 'fs'; import assert from 'assert'; import crypto from 'crypto'; import { createRequire } from 'module'
const { chromium, devices } = createRequire('/opt/')('playwright'), out = process.argv[2]
const T = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' }
const srv = http.createServer((q, r) => { const f = '.' + (q.url.split('?')[0] === '/' ? '/index.html' : q.url.split('?')[0]); r.setHeader('content-type', T[f.split('.').pop()] || ''); fs.existsSync(f) ? r.end(fs.readFileSync(f)) : (r.statusCode = 404, r.end()) }).listen(8931)
const KEY = 'github_pat_TESTING', S = ms => new Promise(r => setTimeout(r, ms)), errs = [], seen = []
const gh = { private: true, empty: true, access: true, write: true, files: new Map(), blobs: new Map(), commits: [], lag: 0, lose: 0, stale: null }
const sha = t => { const h = crypto.createHash('sha1').update(t).digest('hex'); gh.blobs.set(h, t); return h }
const write = (path, text, msg) => { gh.stale = { at: Date.now(), list: new Map(gh.files) }; text === null ? gh.files.delete(path) : gh.files.set(path, sha(text)); gh.commits.push(msg + ' ' + path); gh.empty = false }
async function api(route) {
  const q = route.request(), u = new URL(q.url()), m = q.method(), H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
  const send = (status, body) => route.fulfill({ status, headers: H, contentType: 'application/json', body: typeof body === 'string' ? body : JSON.stringify(body) }).catch(() => { })
  if (m === 'OPTIONS') return send(204, '')
  seen.push(m + ' ' + u.href); assert.ok(!u.href.includes(KEY))
  if (q.headers().authorization !== 'Bearer ' + KEY) return send(401, {})
  const path = decodeURIComponent(u.pathname.replace('/repos/me/my-notes-data', ''))
  if (!gh.access || !u.pathname.startsWith('/repos/me/my-notes-data')) return send(404, {})
  if (path === '') return send(200, { private: gh.private })
  if (path === '/git/blobs') return gh.empty ? send(409, {}) : gh.write ? send(201, { sha: 'x' }) : send(403, { message: 'Resource not accessible by personal access token' })
  if (path.startsWith('/git/blobs/')) return send(200, gh.blobs.get(path.slice(11)))
  if (path === '/contents/notes') { const l = gh.stale && Date.now() - gh.stale.at < gh.lag ? gh.stale.list : gh.files, a = [...l].filter(([p]) => p.startsWith('notes/')); return a.length ? send(200, a.map(([p, s]) => ({ type: 'file', name: p.slice(6), sha: s }))) : send(404, {}) }
  const f = path.slice(10), b = q.postDataJSON(), cur = gh.files.get(f)
  if (!gh.write) return send(403, { message: 'Resource not accessible by personal access token' })
  if (m === 'PUT') { if (cur && !b.sha) return send(422, {}); if (cur !== b.sha) return send(409, {}); write(f, Buffer.from(b.content, 'base64').toString(), b.message); if (gh.lose) { gh.lose--; return route.abort().catch(() => { }) } return send(200, { content: { sha: gh.files.get(f) } }) }
  if (m === 'DELETE') { if (!cur) return send(404, {}); if (cur !== b.sha) return send(409, {}); write(f, null, b.message); return send(200, {}) }
}
const b = await chromium.launch()
async function device(o = {}, ready = true) {
  const c = await b.newContext({ viewport: { width: 1100, height: 700 }, serviceWorkers: 'block', ...o }), p = await c.newPage(); p.setDefaultTimeout(6000)
  await c.route('https://api.github.com/**', api); p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && /Content Security|Refused/.test(m.text()) && errs.push(m.text()))
  await p.goto('http://localhost:8931/'); if (ready) await p.evaluate(k => { localStorage['notes.github'] = JSON.stringify({ repo: 'me/my-notes-data', key: k }) }, KEY), await p.reload(), await S(700); return p
}
const poll = async (...ps) => { for (const p of ps) await p.evaluate(() => dispatchEvent(new Event('online'))); await S(450) }
const status = async (p, re) => { await p.waitForFunction(r => new RegExp(r).test(document.querySelector('#status').textContent), re.source, { timeout: 15000 }).catch(async () => { throw new Error('status is ' + await p.innerText('#status') + ', wanted ' + re) }) }
const save = async p => { await p.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, code: 'KeyS' }))); await status(p, /Synced/) }
const text = p => p.evaluate(() => [...document.querySelectorAll('.tiptap>*')].map(x => x.textContent).join('|')), file = () => gh.blobs.get([...gh.files].filter(([p]) => p.startsWith('notes/')).pop()[1])

// setting up: every way it can go wrong is refused with a reason, and nothing written before is lost
const A = await device({}, false)
await A.click('#new'); await A.keyboard.type('Before setup'); await S(200); assert.match(await A.innerText('#status'), /this device only/)
await A.click('#status'); assert.equal(await A.isVisible('#connect'), true); if (out) await A.screenshot({ path: out + '/setup.png' })
const tryKey = async (repo, key, re) => { await A.fill('#repo', repo); await A.fill('#key', key); await A.click('#go'); await A.waitForFunction(r => new RegExp(r).test(document.querySelector('#oops').textContent), re.source) }
await tryKey('nonsense', KEY, /owner\/name/); await tryKey('me/my-notes-data', 'wrong', /doesn’t accept/); await tryKey('me/other', KEY, /No such repository/)
gh.private = false; await tryKey('me/my-notes-data', KEY, /public/); gh.private = true
gh.write = false; gh.empty = false; await tryKey('me/my-notes-data', KEY, /only read/); gh.write = true; gh.empty = true
await A.fill('#repo', 'https://github.com/me/my-notes-data'); await A.fill('#key', KEY); await A.click('#go'); await A.waitForURL('**/'); await status(A, /Synced/)
assert.ok(gh.files.has('README.md')); assert.match(file(), /^# Before setup\n/)
// a second device: notes, exact blank lines and to-dos arrive; the file reads as plain Markdown
await A.keyboard.press('Control+k'); await A.click('.row'); await A.click('.tiptap'); await A.keyboard.press('Control+End')
await A.keyboard.press('Enter'); await A.keyboard.type('first'); await A.keyboard.press('Enter'); await A.keyboard.press('Enter'); await A.keyboard.type('[] milk --> <b> é 🎉'); await save(A)
const B = await device(); await B.click('.row'); assert.equal(await text(B), await text(A)); assert.equal(await B.locator('.tiptap li[data-checked]').count(), 1)
assert.match(file(), /- \[ \] milk/); if (out) fs.writeFileSync(out + '/note.md', file())
// both edit different lines without seeing each other: GitHub refuses the later one, which is merged and saved
await A.click('.tiptap >> text=first'); await A.keyboard.press('End'); await A.keyboard.type(' from A'); await B.click('.tiptap h1'); await B.keyboard.press('End'); await B.keyboard.type(' from B')
await save(A); await save(B); await poll(A); assert.match(await text(A), /Before setup from B.*first from A/); assert.equal(await text(A), await text(B))
// the answer to a save gets lost: saved once more, never doubled
gh.lose = 1; await A.click('.tiptap >> text=first'); await A.keyboard.press('End'); await A.keyboard.type(' once'); await save(A); await poll(A, B); assert.equal((await text(A)).match(/once/g).length, 1); assert.equal(await text(B), await text(A))
// GitHub's listing lags behind: nothing vanishes, comes back, or reverts
gh.lag = 1500; await A.click('#new'); await A.keyboard.type('Lagging'); await save(A); await poll(A); await poll(A); assert.equal(await A.locator('.row').count(), 2); await A.keyboard.type(' two'); await save(A); await poll(A); assert.match(await text(A), /Lagging two/)
await S(1600); await poll(B); assert.equal(await B.locator('.row').count(), 2)
await A.click('#more'); await A.click('#del'); await S(300); await poll(A); assert.equal(await A.locator('.row').count(), 1); gh.lag = 0; await S(1500); await poll(A, B); assert.equal(await B.locator('.row').count(), 1)
// losing access must not look like "no notes"
gh.access = false; await poll(B); await status(B, /open your notes/); assert.equal(await B.locator('.row').count(), 1); gh.access = true; await poll(B); await status(B, /Synced/)
// edited by hand on GitHub, and a plain file dropped in
const id = [...gh.files.keys()].find(k => k.startsWith('notes/')); write(id, gh.blobs.get(gh.files.get(id)).replace('first from A once', 'changed on GitHub'), 'web'); write('notes/dropped.md', '# Dropped in\n\n- one\n', 'web')
await poll(A, B); assert.equal(await A.locator('.row').count(), 2); await A.click('.row:has-text("Before setup")'); assert.match(await text(A), /changed on GitHub/); assert.equal((await text(A)).match(/Before setup/g).length, 1)
// written offline, sent when back
await A.context().setOffline(true); await A.keyboard.press('Control+End'); await A.click('.tiptap h1'); await A.keyboard.press('End'); await A.keyboard.type(' offline'); await status(A, /Offline/)
await A.context().setOffline(false); await S(100); await save(A); await poll(B); assert.ok(await B.locator('.row:has-text("offline")').count())
// typing makes few commits
{ const n = gh.commits.length; await A.click('.tiptap h1'); for (let i = 0; i < 12; i++) { await A.keyboard.type('ab '); await S(150) } assert.equal(gh.commits.length, n); await save(A); assert.equal(gh.commits.length, n + 1) }
// disconnecting wipes this device and leaves GitHub alone
const left = gh.files.size; await B.click('#status'); await B.click('#forget'); await S(900); assert.equal(await B.locator('.row').count(), 0); assert.equal(await B.evaluate(k => JSON.stringify(localStorage).includes(k), KEY), false); assert.equal(gh.files.size, left)

// installed on a phone: opens and shows notes with no connection at all
const P = await device({ ...devices['iPhone 13'], serviceWorkers: 'allow' }); await P.evaluate(() => navigator.serviceWorker.ready); await S(500); await P.reload(); await S(500)
await P.context().setOffline(true); srv.closeAllConnections(); await P.reload(); await S(700); assert.equal(await P.locator('.row').count(), 2); await P.locator('.row:has-text("Dropped")').tap(); assert.match(await text(P), /Dropped in/); await P.context().setOffline(false)
// its keyboard: the page shrinks to what shows above it, so the tools stay on top and the cursor in view
await P.evaluate(() => { for (const [k, v] of [['height', 330], ['offsetTop', 90]]) Object.defineProperty(visualViewport, k, { value: v, configurable: true }); document.querySelector('.tiptap').focus(); visualViewport.dispatchEvent(new Event('resize')) }); await S(400)
assert.deepEqual(await P.evaluate(() => { const r = document.documentElement.getBoundingClientRect(), t = document.querySelector('#top').getBoundingClientRect(); return [r.top, r.height, t.top] }), [90, 330, 90])
await P.evaluate(() => { delete visualViewport.height; delete visualViewport.offsetTop; visualViewport.dispatchEvent(new Event('resize')) }); await S(200); assert.equal(await P.evaluate(() => document.documentElement.getBoundingClientRect().top), 0)
await P.locator('#back').tap(); await P.locator('#status').tap(); await S(200); if (out) await P.screenshot({ path: out + '/setup-phone.png' })
// connected: only what it is connected to, replacing the key, and disconnecting
const shown = p => p.evaluate(() => ['linked', 'renew', 'where', 'key', 'go', 'swap', 'forget', 'later'].filter(i => document.getElementById(i).offsetParent || document.getElementById(i).getClientRects().length).join())
assert.equal(await shown(P), 'linked,swap,forget,later'); assert.equal(await P.innerText('#linked'), 'Connected to me/my-notes-data'); assert.equal(await P.isVisible('dialog ol'), false)
await P.locator('#swap').tap(); assert.equal(await shown(P), 'linked,renew,key,go,forget,later'); assert.equal(await P.innerText('#go'), 'Save key'); assert.equal(await P.evaluate(() => document.activeElement.id), 'key')
await P.fill('#key', 'wrong'); await P.locator('#go').tap(); await P.waitForFunction(() => /doesn’t accept/.test(document.querySelector('#oops').textContent)); assert.equal(await P.innerText('#go'), 'Save key'); await P.locator('#later').tap(); await P.locator('#status').tap(); assert.equal(await shown(P), 'linked,swap,forget,later')
await P.locator('#swap').tap(); await P.fill('#key', KEY); await P.locator('#go').tap(); await S(1500); await status(P, /Synced/)
// a key GitHub rejects opens straight on the key field
await A.evaluate(() => { localStorage['notes.github'] = JSON.stringify({ repo: 'me/my-notes-data', key: 'old' }) }); await A.reload(); await status(A, /no longer accepts/); await A.click('#status'); assert.equal(await shown(A), 'linked,renew,key,go,forget,later'); assert.match(await A.innerText('#linked'), /doesn’t accept/)
// the sync dialog with the keyboard up: whole in the part that shows, both fields and the buttons reachable
const Q = await device({ ...devices['iPhone 13'] }, false); await Q.locator('#status').tap(); await S(200); assert.equal(await Q.isVisible('#forget'), false); assert.equal(await Q.isVisible('#swap'), false)
for (const [height, offsetTop] of [[330, 0], [330, 90], [250, 40]]) for (const f of ['#repo', '#key']) {
  await Q.locator(f).tap(); await Q.evaluate(v => { for (const k in v) Object.defineProperty(visualViewport, k, { value: v[k], configurable: true }); visualViewport.dispatchEvent(new Event('resize')) }, { height, offsetTop }); await S(420)
  const r = await Q.evaluate(f => { const q = s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top, r.bottom] }, d = document.querySelector('#connect'); return { d: q('#connect'), f: q(f), scrolls: d.scrollHeight > d.clientHeight } }, f)
  assert.ok(r.d[0] >= offsetTop && r.d[1] <= offsetTop + height && r.f[0] >= r.d[0] && r.f[1] <= r.d[1] && r.scrolls, f + JSON.stringify(r))
  if (out && offsetTop === 0) await Q.screenshot({ path: out + '/key' + f.slice(1) + '.png', scale: 'css' })
  const z = await Q.evaluate(() => { const q = s => document.querySelector(s).getBoundingClientRect(), d = document.querySelector('#connect'), seen = () => q('#go').top >= q('#later').bottom && q('#go').bottom <= q('#connect').bottom; const now = seen(); let ever = now; for (let y = 0; y < d.scrollHeight; y += 20) { d.scrollTop = y; ever ||= seen() } const bar = q('#later').top - q('#connect').top; d.scrollTop = 0; return { now, ever, bar, wide: q('#connect').width === innerWidth && d.scrollWidth <= innerWidth } })
  assert.ok(z.ever && z.wide && z.bar >= 0 && z.bar < 20 && (height < 330 || f !== '#key' || z.now), f + height + JSON.stringify(z))
}
await Q.evaluate(() => { delete visualViewport.height; delete visualViewport.offsetTop; visualViewport.dispatchEvent(new Event('resize')) })
assert.ok(seen.every(u => u.includes('https://api.github.com/repos/'))); assert.deepEqual(errs, []); console.log('github ALL PASS', gh.commits.length, 'commits'); await b.close(); srv.close()
