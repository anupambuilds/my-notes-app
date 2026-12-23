// Notes storage in a private GitHub repository: one Markdown file per note, one commit per save.
// It offers the same few calls as the store in sync.js expects of any backend: onSnapshot, doc(id).set, doc(id).delete.
const MARK = '\n<!-- my-notes '
const sum = s => [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)) | 0, 7)

// A file is plain Markdown. A comment at its end, invisible on GitHub, keeps the exact note and its sync history.
function encodeNote(d, toMarkdown) {
  const doc = JSON.parse(d.doc)
  let body; try { body = toMarkdown(doc).trim() } catch { body = d.title || '' }
  const { pinned, created, updated, rev, hist } = d
  const meta = JSON.stringify({ v: 1, pinned, created, updated, rev, hist, sum: sum(body), doc })
  return body + '\n' + MARK + meta.replace(/</g, '\\u003c').replace(/>/g, '\\u003e') + ' -->\n'
}
function decodeNote(text) {
  text = text.replace(/\r\n/g, '\n')
  const at = text.lastIndexOf(MARK)
  try {
    const m = JSON.parse(text.slice(at + MARK.length, text.lastIndexOf('-->'))), body = text.slice(0, at).trim()
    if (at < 0 || !m.doc) throw 0
    if (sum(body) === m.sum) return { ...m, doc: JSON.stringify(m.doc) }
    return { md: body, pinned: m.pinned, created: m.created, updated: m.updated, hist: [...(m.hist || []), m.rev] } // edited by hand on GitHub
  } catch { return { md: (at < 0 ? text : text.slice(0, at)).trim() } }
}

const toBase64 = s => { const b = new TextEncoder().encode(s); let out = ''; for (let i = 0; i < b.length; i += 8192) out += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(out) }
const fail = code => Object.assign(new Error(code), { code })

// This device's copy of the files, so notes open at once and without a connection
const shelf = {
  run(mode, fn) {
    return new Promise((ok, no) => {
      const r = indexedDB.open('my-notes', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('files')
      r.onerror = () => no(r.error)
      r.onsuccess = () => { const db = r.result, t = db.transaction('files', mode), q = fn(t.objectStore('files')); t.oncomplete = () => { db.close(); ok(q.result) }; t.onerror = t.onabort = () => { db.close(); no(t.error) } }
    })
  },
  async get(repo) { try { return await shelf.run('readonly', s => s.get(repo)) || [] } catch { return [] } },
  async set(repo, v) { try { await shelf.run('readwrite', s => s.put(v, repo)) } catch { } },
  async clear() { try { await shelf.run('readwrite', s => s.clear()) } catch { } }
}

class GitHubNotes {
  files = new Map() // id -> { sha, data }
  recent = new Map() // id -> { at, old: shas replaced, gone }: GitHub's listing can lag behind a save for a moment
  line = Promise.resolve(); until = 0
  constructor({ repo, key, toMarkdown }) { Object.assign(this, { repo, key, toMarkdown }) }

  async api(path, { method = 'GET', body, raw, keepalive } = {}) {
    if (Date.now() < this.until) throw fail('resource_exhausted')
    let r
    try {
      r = await fetch('https://api.github.com/repos/' + this.repo + path, {
        method, keepalive, cache: 'no-cache', body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(20000),
        headers: { Authorization: 'Bearer ' + this.key, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
      })
    } catch { throw fail('unavailable') }
    if (r.ok) return raw ? r.text() : r.json()
    if (r.status === 401) throw fail('gh_key')
    if (r.status === 404) throw fail('missing')
    if (r.status === 409 || r.status === 422) throw fail('conflict')
    if (r.status === 429 || r.status === 403) {
      const wait = +r.headers.get('retry-after'), left = r.headers.get('x-ratelimit-remaining'), reset = +r.headers.get('x-ratelimit-reset')
      const text = await r.text().catch(() => '')
      if (r.status === 429 || wait || left === '0' || /rate limit/i.test(text)) {
        this.until = Math.min(wait ? Date.now() + wait * 1000 : left === '0' && reset ? reset * 1000 : Date.now() + 60000, Date.now() + 36e5)
        throw fail('resource_exhausted')
      }
      throw fail('gh_access')
    }
    throw fail('unavailable')
  }
  path = id => '/contents/notes/' + encodeURIComponent(id) + '.md'

  // Before a key is accepted: the repository must be private, and the key must be able to write to it
  async check() {
    let info
    try { info = await this.api('') } catch (e) { throw e.code === 'missing' ? fail('gh_repo') : e }
    if (!info.private) throw fail('gh_public')
    try { await this.api('/git/blobs', { method: 'POST', body: { content: 'ok', encoding: 'utf-8' } }) } catch (e) {
      if (e.code === 'missing') throw fail('gh_access')
      if (e.code !== 'conflict') throw e
      // a brand-new repository has no first commit yet
      await this.api('/contents/README.md', { method: 'PUT', body: { message: 'Start notes', content: toBase64('# My notes\n\nWritten by the My notes app. Each file in `notes` is one note.\n') } })
        .catch(e => { throw e.code === 'missing' ? fail('gh_access') : e })
    }
  }

  onSnapshot(next, error) {
    this.next = next; this.error = error
    this.ready = shelf.get(this.repo).then(old => {
      for (const [id, f] of old) this.files.set(id, f)
      if (this.files.size) this.emit(true)
    })
    const now = () => { if (!document.hidden && navigator.onLine) this.poll() }
    this.ready.then(() => { this.poll(); this.timer = setInterval(now, 15000) })
    for (const e of ['focus', 'online']) addEventListener(e, now)
    document.addEventListener('visibilitychange', now)
  }
  emit(fromCache) {
    this.next({ metadata: { fromCache }, docs: [...this.files].map(([id, f]) => ({ id, data: () => f.data })) })
  }
  keep() { clearTimeout(this.kept); this.kept = setTimeout(() => shelf.set(this.repo, [...this.files]), 200) }
  poll() { return this.polling ||= this.look().then(() => this.emit(false), e => this.error(e)).finally(() => this.polling = null) }

  async look() {
    let list
    try { list = await this.api('/contents/notes') } catch (e) {
      if (e.code !== 'missing') throw e
      // No folder yet, or no access any more? Only the first means there are no notes.
      try { await this.api('') } catch (e) { throw e.code === 'missing' ? fail('gh_repo') : e }
      list = []
    }
    const found = new Map(list.filter(f => f.type === 'file' && f.name.endsWith('.md')).map(f => [f.name.slice(0, -3), f.sha]))
    for (const [id, r] of this.recent) {
      if (Date.now() - r.at > 60000) { this.recent.delete(id); continue }
      const mine = this.files.get(id)
      if (r.gone) { if (r.old.has(found.get(id))) found.delete(id) }
      else if (mine && (!found.has(id) || r.old.has(found.get(id)))) found.set(id, mine.sha)
    }
    const want = [...found].filter(([id, sha]) => this.files.get(id)?.sha !== sha)
    const load = async () => {
      for (let job; job = want.pop();) {
        const [id, sha] = job, before = this.files.get(id)?.sha, text = await this.api('/git/blobs/' + sha, { raw: true })
        if (this.files.get(id)?.sha === before && !this.recent.get(id)?.gone && !this.recent.get(id)?.old.has(sha)) this.files.set(id, { sha, data: decodeNote(text) })
      }
    }
    await Promise.all([1, 2, 3, 4, 5, 6].map(load))
    for (const id of [...this.files.keys()]) if (!found.has(id) && !this.recent.has(id)) this.files.delete(id)
    this.keep()
  }

  doc(id) {
    // GitHub takes one commit at a time on a branch, so writes wait their turn
    const turn = fn => { const p = this.line.then(fn); this.line = p.catch(() => { }); return p }
    return { set: d => turn(() => this.put(id, d)), delete: () => turn(() => this.drop(id)) }
  }
  mark(id, sha, gone) { const old = this.recent.get(id)?.old || new Set(); old.add(sha); this.recent.set(id, { at: Date.now(), old, gone }) }
  async put(id, d) {
    const sha = this.files.get(id)?.sha, body = { message: sha ? 'Update note' : 'Add note', content: toBase64(encodeNote(d, this.toMarkdown)), sha }
    try {
      const r = await this.api(this.path(id), { method: 'PUT', body, keepalive: body.content.length < 6e4 })
      this.mark(id, sha); this.files.set(id, { sha: r.content.sha, data: d }); this.keep()
    } catch (e) {
      if (e.code !== 'conflict' && e.code !== 'missing') throw e
      await this.polling; await this.poll() // changed on another device: fetch that, the store merges it and saves again
      throw fail('conflict')
    }
  }
  async drop(id, again) {
    const sha = this.files.get(id)?.sha; if (!sha) return
    try { await this.api(this.path(id), { method: 'DELETE', body: { message: 'Delete note', sha } }) } catch (e) {
      if (e.code === 'conflict' && !again) { await this.polling; await this.poll(); return this.drop(id, true) }
      if (e.code !== 'missing') throw e
      await this.api('').catch(() => { throw fail('gh_repo') })
    }
    this.mark(id, sha, true); this.files.delete(id); this.keep()
  }
}
