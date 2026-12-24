// Local-first sync. Every note is one document; every save carries a revision id
// plus the ids it was built on, so edits made in two places are merged, not lost.
const str = JSON.stringify
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => (b % 36).toString(36)).join('') + Date.now().toString(36)
const KEEP = 40

/* ---------- three-way merge of document blocks ---------- */
const NEST = new Set(['bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote'])

function match(a, b) { // longest common subsequence: index in a -> index in b
  const m = new Map(); let s = 0, x = a.length, y = b.length
  while (s < x && s < y && a[s] === b[s]) { m.set(s, s); s++ }
  while (x > s && y > s && a[x - 1] === b[y - 1]) m.set(--x, --y)
  const w = y - s + 1, t = new Uint32Array((x - s + 1) * w)
  for (let i = x - s - 1; i >= 0; i--) for (let j = y - s - 1; j >= 0; j--)
    t[i * w + j] = a[s + i] === b[s + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1])
  for (let i = 0, j = 0; i < x - s && j < y - s;) {
    if (a[s + i] === b[s + j]) m.set(s + i++, s + j++)
    else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++; else j++
  }
  return m
}
const textOf = n => n.text ?? (n.type === 'hardBreak' ? '\n' : (n.content || []).map(textOf).join(''))

function mergeNode(b, l, r) {
  const B = str(b), L = str(l), R = str(r)
  if (L === R || B === R) return [l]
  if (B === L) return [r]
  if (l.type === r.type) {
    const attrs = {}
    for (const k of Object.keys({ indent: 0, ...l.attrs, ...r.attrs })) { // in the editor's order; one that is missing, such as indent, was taken away
      const v = (str(l.attrs?.[k]) === str(b.attrs?.[k]) ? r : l).attrs?.[k]; if (v !== undefined) attrs[k] = v
    }
    const made = ({ type }, content) => [{ type, ...(Object.keys(attrs).length && { attrs }), ...(content && { content }) }]
    if (NEST.has(l.type)) { const c = merge3(b.content || [], l.content || [], r.content || []); return made(l, c.length ? c : l.content) }
    // the text was changed in one place at most, and in the other only the kind of line, such as its indent
    if (b.type === l.type) { const [B, L, R] = [b, l, r].map(n => str(n.content)); if (B === L) return made(r, r.content); if (B === R || L === R) return made(l, l.content) }
  }
  const lt = textOf(l), rt = textOf(r)
  if (l.type === r.type && lt !== rt) { if (lt.startsWith(rt)) return [l]; if (rt.startsWith(lt)) return [r] }
  return [l, r] // the same line was rewritten in both places: keep both
}
function region(b, l, r) {
  const B = str(b), L = str(l), R = str(r)
  if (L === R || B === R) return l
  if (B === L) return r
  if (b.length === l.length && l.length === r.length) return b.flatMap((n, i) => mergeNode(n, l[i], r[i]))
  const have = new Set(l.map(n => str(n)))
  return [...l, ...r.filter(n => !have.has(str(n)))]
}
function merge3(b, l, r) {
  const S = a => a.map(n => str(n)), B = S(b), ml = match(B, S(l)), mr = match(B, S(r)), out = []
  for (let i = 0, j = 0, k = 0; ;) {
    let e = i
    while (e < b.length && !(ml.has(e) && mr.has(e))) e++
    const end = e >= b.length, x = end ? l.length : ml.get(e), y = end ? r.length : mr.get(e)
    out.push(...region(b.slice(i, e), l.slice(j, x), r.slice(k, y)))
    if (end) return out
    out.push(b[e]); i = e + 1; j = x + 1; k = y + 1
  }
}
function mergeDocs(base, local, remote) {
  const l = local.content || [], r = remote.content || []
  let b = base?.content
  if (!b) { const have = new Set(r.map(n => str(n))); b = l.filter(n => have.has(str(n))) }
  return { type: 'doc', content: merge3(b, l, r) }
}

/* ---------- store ---------- */
class Store {
  notes = new Map(); col = null; ready = false; problem = ''; wait = 700
  constructor({ onList, onDoc, onStatus, parse, busy }) {
    Object.assign(this, { onList, onDoc, onStatus, parse, busy }); this.held = new Map(); this.loadDrafts()
  }
  // --- drafts: unsaved text also lives in this browser until the server has it
  key = id => 'notes.draft.' + id
  loadDrafts() {
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('notes.draft.')) {
        const d = JSON.parse(localStorage[k])
        this.notes.set(d.id, { ...d, past: new Map(d.base ? [[d.rev, d.base]] : []), dirty: true })
      }
    } catch { }
  }
  draft(n) {
    try {
      if (!n.dirty && !n.saving) return localStorage.removeItem(this.key(n.id))
      const { id, doc, pinned, created, updated, rev, hist } = n
      localStorage[this.key(id)] = str({ id, doc, pinned, created, updated, rev, hist, base: n.past.get(rev) })
    } catch { }
  }
  get pending() { return [...this.notes.values()].some(n => n.dirty || n.saving) }

  connect(col) {
    this.col = col
    const slow = setTimeout(() => { this.problem = 'slow'; this.onStatus() }, 10000)
    col.onSnapshot(s => {
      const fresh = !s.metadata.fromCache
      if (fresh) { clearTimeout(slow); if (!this.failing) this.problem = '' }
      const live = new Set()
      for (const d of s.docs) { live.add(d.id); this.receive(d.id, d.data()) }
      if (!fresh && live.size) this.cached = true
      if (fresh) {
        for (const n of [...this.notes.values()]) if (n.rev && !live.has(n.id) && !n.dirty && !n.saving) { this.notes.delete(n.id); this.onDoc(n.id, null) }
        const first = !this.ready; this.ready = true
        if (first) for (const n of this.notes.values()) if (n.dirty) this.schedule(n, 0)
      }
      this.onList(); this.onStatus()
    }, e => { clearTimeout(slow); this.problem = e.code || 'error'; this.onStatus(); this.onList() })
  }
  receive(id, d) {
    if (!d) return
    let doc
    try { doc = d.doc ? JSON.parse(d.doc) : this.parse(String(d.md ?? '')) } catch { return }
    // notes written without a revision (for example by Claude, as { md }) get one from their text
    const rev = d.rev || 'ext' + [...(d.md ?? d.doc ?? '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)
    const hist = Array.isArray(d.hist) ? d.hist : []
    const n = this.notes.get(id), pinned = !!d.pinned
    if (!n) return void this.notes.set(id, { id, doc, pinned, created: +d.created || Date.now(), updated: +d.updated || Date.now(), rev, hist, past: new Map([[rev, { doc: str(doc), pinned }]]) })
    if (n.rev === rev || n.hist.includes(rev)) return
    if (this.busy(id)) return void this.held.set(id, d) // mid-composition (IME): apply after
    const from = hist.includes(n.rev) ? n.rev : [...hist].reverse().find(r => n.past.has(r))
    const base = n.past.get(from)
    const clean = !n.dirty && !n.saving && hist.includes(n.rev)
    const next = clean ? doc : mergeDocs(base && JSON.parse(base.doc), n.doc, doc)
    const pin = !clean && base && n.pinned !== base.pinned ? n.pinned : pinned
    n.hist = [...new Set([...n.hist, n.rev, ...hist])].filter(r => r && r !== rev).slice(-KEEP)
    n.rev = rev; this.remember(n, rev, { doc: str(doc), pinned })
    const changed = str(next) !== str(n.doc)
    n.doc = next; n.pinned = pin; n.updated = Math.max(n.updated, +d.updated || 0)
    n.dirty = str(next) !== str(doc) || pin !== pinned
    if (n.dirty) this.schedule(n)
    this.draft(n)
    if (changed) this.onDoc(id, next)
  }
  release(id) { const d = this.held.get(id); this.held.delete(id); if (d && this.notes.has(id)) { this.receive(id, d); this.onList() } }
  remember(n, rev, v) { n.past.set(rev, v); if (n.past.size > KEEP) n.past.delete(n.past.keys().next().value) }

  create() {
    const now = Date.now(), n = { id: uid(), doc: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 } }] }, pinned: false, created: now, updated: now, rev: '', hist: [], past: new Map(), blank: true }
    this.notes.set(n.id, n); return n
  }
  edit(id, patch) {
    const n = this.notes.get(id); if (!n) return
    Object.assign(n, patch); if (patch.doc) n.updated = Date.now()
    n.blank = false; n.dirty = true; this.draft(n); this.schedule(n); this.onList(); this.onStatus()
  }
  schedule(n, ms = this.wait) { clearTimeout(n.timer); n.timer = setTimeout(() => this.save(n), ms) }
  flush() { for (const n of this.notes.values()) if (n.dirty) { clearTimeout(n.timer); this.save(n) } }
  async save(n) {
    if (!this.col || !this.ready || !n.dirty || n.saving || this.notes.get(n.id) !== n) return
    n.saving = true; n.dirty = false
    const rev = uid(), doc = str(n.doc), hist = [...n.hist, n.rev].filter(Boolean).slice(-KEEP)
    n.hist = hist; n.rev = rev; this.remember(n, rev, { doc, pinned: n.pinned })
    this.onStatus()
    let ok = true
    try {
      // a request cut off by a dropped connection may never answer: give up and retry
      await Promise.race([new Promise((_, no) => setTimeout(() => no({ code: 'unavailable' }), 20000)), this.col.doc(n.id).set({ title: titleOf(n.doc), doc, pinned: n.pinned, created: n.created, updated: n.updated, rev, hist })])
      this.failing = false; if (this.problem !== 'slow') this.problem = ''
    } catch (e) { ok = false; n.dirty = true; this.failing = true; this.problem = e?.code || 'unavailable' }
    n.saving = false
    if (this.notes.get(n.id) !== n) { // deleted while this save was on its way
      if (ok && !this.notes.has(n.id)) this.col.doc(n.id).delete().catch(() => { })
      return
    }
    if (n.dirty) this.schedule(n, ok ? this.wait : 4000 + Math.random() * 3000)
    this.draft(n); this.onStatus()
  }
  async remove(id) {
    const n = this.notes.get(id); if (!n) return
    clearTimeout(n.timer); this.notes.delete(id)
    try { localStorage.removeItem(this.key(id)) } catch { }
    this.onList()
    if (n.rev && this.col) try { await this.col.doc(id).delete() } catch (e) {
      this.notes.set(id, n); this.problem = e?.code || 'unavailable'; this.onList(); this.onStatus(); return false
    }
    this.onStatus(); return n
  }
  restore(n) { // brought back under a new id, so a late echo of the delete cannot take it
    const m = { ...n, id: uid(), rev: '', hist: [], past: new Map(), dirty: true, saving: false }
    this.notes.set(m.id, m); this.draft(m); this.schedule(m, 0); this.onList(); return m
  }
}
const lines = doc => {
  const out = [], walk = n => { if (n.content?.some(c => c.type === 'text')) out.push(textOf(n).trim()); else n.content?.forEach(walk) }
  walk(doc); return out.filter(Boolean)
}
const titleOf = doc => (lines(doc)[0] || '').slice(0, 200)
