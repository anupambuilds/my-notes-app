// Tab, Shift+Tab and the indent buttons. Run from the repository root: node dev/test-indent.mjs <outdir>
import http from 'http'; import fs from 'fs'; import assert from 'assert'; import { createRequire } from 'module'
const { chromium, devices } = createRequire('/opt/')('playwright'), out = process.argv[2]
const T = { html: 'text/html', js: 'text/javascript', css: 'text/css' }
const srv = http.createServer((q, r) => { const f = '.' + (q.url === '/' ? '/index.html' : q.url); r.setHeader('content-type', T[f.split('.').pop()] || ''); fs.existsSync(f) ? r.end(fs.readFileSync(f)) : (r.statusCode = 404, r.end()) }).listen(8741)
const b = await chromium.launch(), errs = [], STEP = 24
const p = await (await b.newContext({ viewport: { width: 1100, height: 800 }, serviceWorkers: 'block' })).newPage(), k = p.keyboard
p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && /Content Security|Refused/.test(m.text()) && errs.push(m.text()))
await p.goto('http://localhost:8741/'); await p.waitForTimeout(400)
const press = async (key, n = 1) => { while (n--) await k.press(key) }
const fresh = async (...ls) => { await p.click('#new'); await p.waitForFunction(() => document.activeElement?.matches('.tiptap')); await k.type('Title'); for (const l of ls) { await k.press('Enter'); await k.type(l) } }
// where each line's text starts, in steps from the title, and what holds it
const left = () => p.evaluate(() => { const x = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().left }, ls = [...document.querySelectorAll('.tiptap :is(p,h1,h2,h3)')]; return Object.fromEntries(ls.map(e => [e.textContent, x(e) - x(ls[0])])) })
const steps = async () => Object.fromEntries(Object.entries(await left()).map(([t, x]) => [t, Math.round(x / STEP * 10) / 10]))
const saved = () => p.evaluate(() => { const d = Object.keys(localStorage).filter(k => k.startsWith('notes.draft.')).map(k => JSON.parse(localStorage[k])); return d.sort((a, b) => b.updated - a.updated)[0].doc.content })
const caret = async t => { await p.locator('.tiptap p', { hasText: t }).last().click(); await k.press('End') }

// plain text: the whole line, from anywhere in it, as far as wanted, and back
await fresh('one', 'two'); await press('ArrowLeft'); await press('Tab', 5)
assert.deepEqual(await steps(), { Title: 0, one: 0, two: 5 })
await k.type('X'); assert.ok('twXo' in await steps(), 'the cursor stays where it was')
await press('Shift+Tab', 2); assert.equal((await steps()).twXo, 3)
await press('Shift+Tab', 9); assert.equal((await steps()).twXo, 0)
assert.ok(!JSON.stringify(await saved()).includes('indent'), 'no indent leaves no trace in the note')
// several lines at once, title included; undo; a new line keeps the indent; Backspace steps back
await k.press('ControlOrMeta+a'); await press('Tab', 2)
assert.deepEqual(await p.$$eval('.tiptap>*', e => e.map(x => x.dataset.indent)), ['2', '2', '2'])
await p.waitForTimeout(600); await press('Shift+Tab'); assert.equal((await saved())[1].attrs.indent, 1)
await k.press('ControlOrMeta+z'); await k.press('End'); await k.press('Enter'); await k.type('new'); assert.equal((await saved()).at(-1).attrs.indent, (await saved()).at(-2).attrs.indent)
await k.press('Home'); const was = (await saved()).at(-1).attrs.indent; await k.press('Backspace'); assert.equal((await saved()).at(-1).attrs?.indent || 0, was - 1); assert.equal((await saved()).length, 4)

// lists: every press is one step, the first item too; numbers and to-dos keep their kind
for (const [mark, name] of [['- ', 'bulletList'], ['1. ', 'orderedList'], ['[] ', 'taskList']]) {
  await fresh(mark + 'a'); await k.press('Enter'); await k.type('b'); await k.press('Enter'); await k.type('c')
  const at = async () => { const s = await left(); return ['b', 'c'].map(t => Math.round((s[t] - s.a) / STEP)) }
  await caret('b'); await press('Tab'); assert.deepEqual(await at(), [1, 0], name)
  await press('Tab', 3); assert.deepEqual(await at(), [4, 0], name)
  await press('Shift+Tab', 2); assert.deepEqual(await at(), [2, 0], name)
  await press('Shift+Tab', 5); assert.deepEqual(await at(), [0, 0], name)
  assert.equal((await saved()).filter(n => n.type === name).length, 1); assert.equal((await saved())[1].content.length, 3, name + ' stays a list')
  const x = (await left()).a; await caret('a'); await press('Tab', 3); assert.equal(Math.round(((await left()).a - x) / STEP), 3, name + ' first item')
  await caret('c'); await press('Tab'); assert.equal(Math.round(((await left()).c - x) / STEP), 1, name + ' one step even below an item far to the right')
  await press('Tab', 3); assert.equal(Math.round(((await left()).c - x) / STEP), 4, name); await press('Shift+Tab', 4); assert.equal(Math.round(((await left()).c - x) / STEP), 0, name)
}
// several items together, with what is nested in them
await fresh('- a'); for (const t of ['b', 'c']) { await k.press('Enter'); await k.type(t) }
await k.press('Shift+ArrowUp'); const b0 = await left(); await press('Tab', 2); let b1 = await left()
assert.deepEqual(['a', 'b', 'c'].map(t => Math.round((b1[t] - b0[t]) / STEP)), [0, 2, 2]); await press('Shift+Tab', 2); assert.deepEqual(await left(), b0)
// a to-do nested in a bullet moves out as a to-do, and what follows it stays in place
await fresh('- a'); await k.press('Enter'); await k.press('Tab'); await k.type('[ ] t1'); for (const t of ['t2', 't3']) { await k.press('Enter'); await k.type(t) }
await caret('t2'); const t0 = await left(); await k.press('Shift+Tab'); const t1 = await left()
assert.deepEqual((await saved()).map(n => n.type), ['heading', 'bulletList', 'taskList']); assert.ok(t1.t2 < t0.t2); assert.equal(t1.t1, t0.t1); assert.ok(Math.abs(t1.t3 - t0.t3) < 8)
// an indented line made into a bullet takes its bullet along
await fresh('x'); await press('Tab', 3); await k.press('Home'); await k.type('- '); const li = (await saved())[1].content[0]
assert.equal(li.attrs.indent, 3); assert.equal(li.content[0].attrs, undefined)
await k.press('End'); await k.press('Enter'); await k.type('y'); assert.equal((await saved())[1].content[1].attrs.indent, 3)
// code: two spaces on each line selected
await fresh('``` '); await k.type('if'); await k.press('Enter'); await k.type('go'); await press('Tab', 2); await k.press('Shift+ArrowUp'); await k.press('Tab')
const code = () => p.locator('.tiptap pre').innerText(); assert.equal((await code()).trimEnd(), '  if\n      go'); await press('Shift+Tab', 4); assert.equal((await code()).trimEnd(), 'if\ngo')
// it is still there after a reload, and there is always room to read
await fresh('- far', ); await press('Tab', 4); const far = await left(); await p.waitForTimeout(200); await p.reload(); await p.waitForTimeout(500); assert.deepEqual(await left(), far)
await fresh('deep down'); await press('Tab', 60); const n = (await saved())[1].attrs.indent; assert.ok(n > 15 && n < 60); assert.equal(await p.locator('.tiptap>p').evaluate(e => e.offsetWidth), 130)
await press('Shift+Tab', 2); assert.equal((await saved())[1].attrs.indent, n - 2)

// phone: the buttons do the same, and the cursor stays in the note
const m = await (await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, serviceWorkers: 'block' })).newPage(); m.on('pageerror', e => errs.push(e.message))
await m.goto('http://localhost:8741/'); await m.waitForTimeout(400); await m.tap('#new'); await m.waitForTimeout(300); await m.keyboard.type('Title'); await m.keyboard.press('Enter'); await m.keyboard.type('body')
const more = m.locator('#tools [aria-label^="Increase"]'), less = m.locator('#tools [aria-label^="Decrease"]'), ind = () => m.locator('.tiptap>p').getAttribute('data-indent')
await more.tap(); await more.tap(); await more.tap(); await less.tap(); assert.equal(await ind(), '2'); assert.ok(await m.evaluate(() => document.activeElement.matches('.tiptap')))
if (out) await m.screenshot({ path: out + '/indent-phone.png' })

// two devices: an indent and a text edit on the same line both survive, as does taking an indent away
const merged = await p.evaluate(() => {
  const doc = (...content) => ({ type: 'doc', content }), P = (text, indent) => ({ type: 'paragraph', ...(indent && { attrs: { indent } }), content: [{ type: 'text', text }] })
  const L = (text, indent) => ({ type: 'bulletList', content: [{ type: 'listItem', ...(indent && { attrs: { indent } }), content: [P(text)] }] })
  return [[P('a'), P('a', 2), P('b')], [P('a', 2), P('a'), P('b', 2)], [L('a'), L('b'), L('a', 1)], [L('a', 1), L('a'), L('b', 1)]].map(v => JSON.stringify(mergeDocs(...v.map(n => doc(n))).content) + '')
    .concat([doc(P('b', 2)), doc(P('b')), doc(L('b', 1)), doc(L('b'))].map(d => JSON.stringify(d.content)))
})
assert.deepEqual(merged.slice(0, 4), merged.slice(4))
if (out) { await fresh('Plain line', 'Moved twice'); await press('Tab', 2); await k.press('Enter'); await press('Shift+Tab', 2); await k.type('[] Task'); await k.press('Enter'); await press('Tab', 3); await k.type('Three steps in'); await p.screenshot({ path: out + '/indent.png' }) }
assert.deepEqual(errs, []); console.log('indent ALL PASS'); await b.close(); srv.close()
