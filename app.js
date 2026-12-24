{
  const { Editor, Extension, InputRule, Plugin, StarterKit, TaskList, TaskItem, Placeholder, Markdown } = Tiptap
  const $ = id => document.getElementById(id), root = document.documentElement
  const mem = { get: k => { try { return localStorage[k] } catch { } }, set: (k, v) => { try { localStorage[k] = v } catch { } } }
  const wide = matchMedia('(min-width:641px)')
  let editor = null, open = null, query = ''

  /* ---------- light / dark ---------- */
  const night = matchMedia('(prefers-color-scheme:dark)')
  let chosen = mem.get('notes.mode') // until a mode is chosen, follow Claude's theme, else the device's
  function theme() {
    const m = chosen || root.dataset.theme || (night.matches ? 'dark' : 'light'), t = m === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
    if (root.dataset.mode !== m) root.dataset.mode = m
    $('tint').content = m === 'dark' ? '#111111' : '#ffffff'
    $('theme').title = $('theme').ariaLabel = t; $('theme').dataset.dark = m === 'dark'
  }
  $('theme').onclick = () => { chosen = root.dataset.mode === 'dark' ? 'light' : 'dark'; mem.set('notes.mode', chosen); theme() }
  night.addEventListener('change', theme)
  const themeWatch = new MutationObserver(theme); themeWatch.observe(root, { attributeFilter: ['data-theme', 'data-mode'] })
  theme()

  /* ---------- show / hide the notes list ---------- */
  function nav(hide) {
    document.body.classList.toggle('wide', hide); mem.set('notes.nav', hide ? 'hidden' : '')
    $('nav').title = $('nav').ariaLabel = hide ? 'Show notes list' : 'Hide notes list'; $('nav').setAttribute('aria-expanded', !hide)
  }
  $('nav').onclick = () => nav(!document.body.classList.contains('wide'))
  nav(mem.get('notes.nav') === 'hidden')

  /* ---------- editor ---------- */
  // "- [ ] " is how most people type a to-do; turn the bullet into a checkbox
  const TodoInBullet = Extension.create({
    name: 'todoInBullet', priority: 1000,
    addInputRules() {
      return [new InputRule({
        find: /^\s*\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const { tr, schema } = state, $p = tr.doc.resolve(range.from), d = $p.depth - 1
          if (d < 2 || $p.node(d).type.name !== 'listItem' || $p.index(d) !== 0) return null
          // split the bullet list around this item, so the bullets before and after stay bullets
          const { taskList, taskItem } = schema.nodes, list = $p.node(d - 1), at = $p.index(d - 1), start = $p.before(d - 1)
          const kids = []; list.forEach(k => kids.push(k))
          const item = kids[at], para = item.firstChild
          const body = item.content.replaceChild(0, para.copy(para.content.cut(range.to - range.from)))
          const part = ks => ks.length ? [list.type.create(list.attrs, ks)] : []
          const head = part(kids.slice(0, at)), todo = taskList.create(null, taskItem.create({ checked: match[1].toLowerCase() === 'x' }, body))
          tr.replaceWith(start, start + list.nodeSize, [...head, todo, ...part(kids.slice(at + 1))])
          tr.setSelection(state.selection.constructor.near(tr.doc.resolve(start + (head[0]?.nodeSize || 0) + 3)))
        }
      })]
    }
  })
  // Tab and Shift+Tab move whole lines a step right or left, as far as wanted. A list item goes under the one above it
  // where it can, so numbering and Markdown keep their structure; any step beyond that is kept as an `indent` on the line.
  const isItem = n => n?.type.name === 'listItem' || n?.type.name === 'taskItem'
  const ROOM = 130 // px: narrower than this, a line does not go further right
  const Indent = Extension.create({
    name: 'indent', priority: 1000,
    addGlobalAttributes() {
      return [{
        types: ['paragraph', 'heading', 'listItem', 'taskItem'],
        attributes: { indent: {
          default: 0,
          parseHTML: el => Math.max(0, parseInt(el.dataset.indent) || 0),
          renderHTML: ({ indent: n }) => n > 0 ? { 'data-indent': n, style: `margin-left:max(0px,min(${n}*var(--step),100% - ${ROOM}px))` } : {}
        } }
      }]
    },
    addCommands() {
      return {
        indent: by => ({ tr, state, commands, view }) => {
          const { from, to, anchor, head } = tr.selection, Text = tr.selection.constructor, plain = !!tr.selection.$cursor || tr.selection.toJSON().type === 'text'
          const lines = [], begun = tr.mapping.maps.length, now = pos => tr.mapping.slice(begun).map(pos)
          // The lines selected. An item brings what is nested in it along, unless only the nested part is selected
          tr.doc.nodesBetween(from, to, (n, pos) => {
            if (isItem(n)) {
              if (pos + 1 + n.firstChild.nodeSize <= from) return true
              lines.push(pos + 2); return false
            }
            if (n.isTextblock) lines.push(pos + 1)
            return !n.isTextblock
          })
          const put = pos => { tr.setSelection(Text.create(tr.doc, pos)); return state.tr } // reading state.tr lets the next command see it
          const set = (pos, n) => tr.setNodeAttribute(pos, 'indent', n)
          for (const line of lines) {
            const $l = tr.doc.resolve(now(line)), block = $l.parent
            if (block.type.name === 'codeBlock') { // two spaces at the start of each line of code
              let at = 0
              const starts = block.textContent.split('\n').map(t => { const s = { at: $l.start() + at, t }; at += t.length + 1; return s })
              for (const { at, t } of starts.filter(s => s.at + s.t.length >= now(from) && s.at <= now(to)).reverse())
                by > 0 ? tr.insertText('  ', at) : tr.delete(at, at + /^(\t| {0,2})/.exec(t)[0].length)
              continue
            }
            const d = $l.depth - (isItem($l.node(-1)) && $l.index(-1) === 0 ? 1 : 0), node = $l.node(d), pos = $l.before(d), own = node.attrs.indent
            if (by > 0) {
              const el = view.nodeDOM(line - (d < $l.depth ? 2 : 1))
              if (el?.offsetWidth && el.offsetWidth <= ROOM) continue // no room left on the page
              const above = isItem(node) && $l.index(d - 1) ? $l.node(d - 1).child($l.index(d - 1) - 1) : null
              if (above && own >= above.attrs.indent && put(now(line)) && commands.sinkListItem(node.type))
                set(now(line) - 2, own - above.attrs.indent)
              else set(pos, own + 1)
            } else if (own > 0) set(pos, own - 1)
            else if (isItem(node) && isItem($l.node(d - 2))) { // out of the item it is nested in
              const outer = $l.node(d - 2)
              put(now(line))
              if (outer.type === node.type ? commands.liftListItem(node.type) : liftOther(tr, commands, put, () => now(line))) set(now(line) - 2, outer.attrs.indent)
            }
          }
          if (plain) tr.setSelection(Text.create(tr.doc, now(anchor), now(head)))
          return true
        }
      }
    },
    addKeyboardShortcuts() {
      return {
        Tab: ({ editor }) => editor.commands.indent(1),
        'Shift-Tab': ({ editor }) => editor.commands.indent(-1),
        Backspace: ({ editor }) => { // at the start of an indented line: a step back first
          const { $from, empty } = editor.state.selection
          return empty && !$from.parentOffset && $from.parent.attrs.indent > 0 && editor.commands.indent(-1)
        }
      }
    },
    addProseMirrorPlugins() {
      // an indented line made into a list item: the bullet moves along with its text
      return [new Plugin({
        appendTransaction(trs, _, { doc, tr }) {
          if (!trs.some(t => t.docChanged)) return
          doc.descendants((n, pos) => {
            const first = isItem(n) && n.firstChild.attrs.indent
            if (first) tr.setNodeAttribute(pos, 'indent', n.attrs.indent + first).setNodeAttribute(pos + 1, 'indent', 0)
          })
          return tr.docChanged ? tr : null
        }
      })]
    }
  })
  // A to-do nested in a bullet, or the other way round, moves out as a list of its own, so it stays what it is
  function liftOther(tr, commands, put, line) {
    const at = () => tr.doc.resolve(line()), depth = at().depth - 1, type = at().node(depth).type
    const host = at().node(depth - 2), next = host.maybeChild(at().index(depth - 2) + 1)
    if (next && next.type.name !== 'paragraph') return false // what would be left behind is no list item
    // the items after it stay in place on the page, which now means: nested in it
    for (let $l; $l = at(), $l.index(depth - 1) < $l.node(depth - 1).childCount - 1;) {
      put($l.after(depth) + 2)
      if (!commands.sinkListItem(type)) return false
    }
    if (at().index(depth - 1)) tr.split(at().before(depth))
    const $l = at()
    tr.lift($l.blockRange($l, n => n.type === host.type), depth - 4); return true
  }
  // The document as it is stored. An indent of 0 is left out, so notes from before indents read the same and merge cleanly
  const tidy = ({ type, attrs, content, ...rest }) => {
    if (attrs && !attrs.indent) { const { indent, ...others } = attrs; attrs = Object.keys(others).length ? others : null }
    return { type, ...(attrs && { attrs }), ...(content && { content: content.map(tidy) }), ...rest } // in the editor's own order, as notes are compared as text
  }
  const hint = 'Write, or type # heading, [] to-do, - bullet, > quote'
  const extensions = [
    StarterKit.configure({ trailingNode: false, heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, HTMLAttributes: { title: 'Ctrl or ⌘ + click to open' } } }),
    TaskList, TaskItem.configure({ nested: true }), TodoInBullet, Indent, Markdown,
    Placeholder.configure({
      // only in a note that is still completely empty; blank lines in a written note show just the cursor
      placeholder: ({ editor, node }) => editor.state.doc.childCount > 1 || !editor.isEmpty ? '' : node.type.name === 'heading' ? 'Title' : hint
    })
  ]
  const looksMarkdown = t => /^(#{1,3} |\s*[-*+] |\s*\d+\. |> |```)|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:/m.test(t)
  const parser = new Editor({ element: null, extensions })
  const parse = md => parser.markdown.parse(md)

  function mount(n) {
    editor?.destroy(); editor = null; $('paper').textContent = ''
    if (!n) return
    editor = new Editor({
      element: $('paper'), extensions, content: n.doc,
      editorProps: {
        scrollMargin: { top: 20, right: 0, bottom: 24, left: 0 }, scrollThreshold: { top: 20, right: 0, bottom: 24, left: 0 },
        attributes: { 'aria-label': 'Note', spellcheck: 'true' },
        handlePaste(view, e) {
          const t = e.clipboardData?.getData('text/plain')
          if (!t || e.clipboardData.getData('text/html') || editor.isActive('codeBlock') || !looksMarkdown(t)) return false
          return editor.commands.insertContent(t, { contentType: 'markdown' })
        },
        handleClick(view, pos, e) {
          const a = e.target.closest?.('a[href]')
          if (!a || !(e.ctrlKey || e.metaKey) || !/^(https?:|mailto:)/i.test(a.href)) return false
          const l = Object.assign(document.createElement('a'), { href: a.href, target: '_blank', rel: 'noopener' }); l.click(); return true
        },
        handleDOMEvents: { compositionend: () => { setTimeout(() => store.release(n.id)); return false } }
      },
      onUpdate({ editor: ed }) {
        const doc = tidy(ed.getJSON()), cur = store.notes.get(n.id)
        if (cur && JSON.stringify(doc) !== JSON.stringify(cur.doc)) store.edit(n.id, { doc })
      },
      onTransaction: ({ transaction: t }) => { bar(); if (typing && t.scrolledIntoView) reveal() }
    })
    // iOS re-centres the whole page on a text box when it gains focus, and the tools at the top ride along.
    // WebKit skips that only for a focus made with preventScroll, so every focus here is made that way.
    const dom = editor.view.dom
    dom.focus = o => HTMLElement.prototype.focus.call(dom, { ...o, preventScroll: true })
    bar()
  }
  // The first tap into a note would focus it natively (see above): focus it here and put the cursor where the tap was
  $('paper').addEventListener('mousedown', e => {
    if (!editor || editor.view.hasFocus() || wide.matches || e.button || e.target.closest('input,label')) return
    e.preventDefault()
    const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })
    editor.view.dom.focus()
    if (at) editor.commands.setTextSelection(at.pos)
  }, true)
  // Put another device's edit into the open note, touching only what differs, so the cursor stays put
  function patch(doc) {
    const { state, view } = editor
    let next; try { next = state.schema.nodeFromJSON(doc); next.check() } catch { return }
    const a = state.doc.content.findDiffStart(next.content); if (a == null) return
    let { a: x, b: y } = state.doc.content.findDiffEnd(next.content)
    const over = a - Math.min(x, y); if (over > 0) { x += over; y += over }
    view.dispatch(state.tr.replace(a, x, next.slice(a, y)).setMeta('addToHistory', false))
  }

  /* ---------- toolbar ---------- */
  const ico = (d, w = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
  const tools = [
    ['Heading 1', 'H1', c => c.toggleHeading({ level: 1 }), e => e.isActive('heading', { level: 1 })],
    ['Heading 2', 'H2', c => c.toggleHeading({ level: 2 }), e => e.isActive('heading', { level: 2 })],
    ['Heading 3', 'H3', c => c.toggleHeading({ level: 3 }), e => e.isActive('heading', { level: 3 })],
    0,
    ['To-do list', ico('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8 12 3 3 5-6"/>'), c => c.toggleTaskList(), e => e.isActive('taskList')],
    ['Bullet list', ico('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" stroke-width="3"/>'), c => c.toggleBulletList(), e => e.isActive('bulletList')],
    ['Numbered list', ico('<path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 15.5c.3-1.6 2.6-1.3 2.4.2C6.3 17 4 18 4 19.5h2.6"/>'), c => c.toggleOrderedList(), e => e.isActive('orderedList')],
    ['Decrease indent (Shift + Tab)', ico('<path d="M4 5h16M11 10h9M11 14h9M4 19h16M7 9.500 4.500 12 7 14.500"/>'), c => c.indent(-1)],
    ['Increase indent (Tab)', ico('<path d="M4 5h16M11 10h9M11 14h9M4 19h16M4.500 9.500 7 12l-2.500 2.500"/>'), c => c.indent(1)],
    0,
    ['Bold', '<b>B</b>', c => c.toggleBold(), e => e.isActive('bold')],
    ['Italic', '<i>I</i>', c => c.toggleItalic(), e => e.isActive('italic')],
    ['Strikethrough', '<s>S</s>', c => c.toggleStrike(), e => e.isActive('strike')],
    ['Inline code', ico('<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>'), c => c.toggleCode(), e => e.isActive('code')],
    0,
    ['Quote', ico('<path d="M5 5v14M10 8h10M10 12h10M10 16h6"/>'), c => c.toggleBlockquote(), e => e.isActive('blockquote')],
    ['Code block', ico('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m8 10 2 2-2 2M13 15h3"/>'), c => c.toggleCodeBlock(), e => e.isActive('codeBlock')],
    ['Divider', ico('<path d="M3 12h18"/>'), c => c.setHorizontalRule()],
    0,
    ['Undo', ico('<path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>'), c => c.undo(), null, e => e.can().undo()],
    ['Redo', ico('<path d="m16 5 4 4-4 4M20 9H10a6 6 0 0 0 0 12h3"/>'), c => c.redo(), null, e => e.can().redo()]
  ]
  $('strip').innerHTML = tools.map((t, i) => t ? `<button type="button" data-i="${i}" title="${t[0]}" aria-label="${t[0]}">${t[1]}</button>` : '<span></span>').join('')
  $('tools').onmousedown = e => e.preventDefault() // keep the cursor in the note
  $('tools').onclick = e => { const b = e.target.closest('button'); if (b && editor) tools[b.dataset.i][2](editor.chain().focus()).run() }
  const toolButtons = [...$('tools').querySelectorAll('button')]
  const strip = $('strip'), edges = () => { strip.classList.toggle('less', strip.scrollLeft > 4); strip.classList.toggle('more', strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 4) }
  strip.addEventListener('scroll', edges, { passive: true })
  const stripSize = new ResizeObserver(edges); stripSize.observe(strip)
  function bar() {
    if (!editor) return
    for (const b of toolButtons) {
      const [, , , on, can] = tools[b.dataset.i]
      if (on) b.setAttribute('aria-pressed', on(editor))
      if (can) b.disabled = !can(editor)
    }
  }

  /* ---------- note list ---------- */
  const rows = new Map()
  const when = t => {
    const d = new Date(t), now = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate())
    const ago = Math.round((day(now) - day(d)) / 864e5)
    return ago <= 0 ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ago === 1 ? 'Yesterday'
      : ago < 7 ? d.toLocaleDateString([], { weekday: 'long' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) })
  }
  const todos = doc => { let a = 0, b = 0; const w = n => { if (n.type === 'taskItem') { b++; if (n.attrs?.checked) a++ } n.content?.forEach(w) }; w(doc); return b ? `${a}/${b} done` : '' }
  const sorted = () => [...store.notes.values()].filter(n => !n.blank).sort((a, b) => b.pinned - a.pinned || b.updated - a.updated)
  function list() {
    const q = query.trim().toLowerCase().split(/\s+/).filter(Boolean), all = sorted(), show = []
    for (const n of all) {
      if (n.seen !== n.doc) { n.seen = n.doc; n.lines = lines(n.doc); n.todo = todos(n.doc); n.hay = n.lines.join('\n').toLowerCase() }
      if (q.every(w => n.hay.includes(w))) show.push(n)
    }
    const els = show.map(n => {
      let el = rows.get(n.id)
      if (!el) {
        el = document.createElement('button'); el.type = 'button'; el.className = 'row'; el.dataset.id = n.id
        el.innerHTML = '<strong></strong><span class="snip"></span><small></small>'; rows.set(n.id, el)
      }
      const hit = q.length && n.lines.slice(1).find(l => l.toLowerCase().includes(q[0]))
      const set = (s, v) => { const x = el.querySelector(s); if (x.textContent !== v) x.textContent = v }
      set('strong', n.lines[0] || 'Untitled'); set('.snip', (hit || n.lines[1] || '').slice(0, 140))
      set('small', [n.pinned && 'Pinned', when(n.updated), n.todo].filter(Boolean).join('  ·  '))
      n.id === open ? el.setAttribute('aria-current', 'true') : el.removeAttribute('aria-current')
      return el
    })
    const box = $('list')
    for (const el of [...box.children]) if (!els.includes(el)) el.remove()
    els.forEach((el, i) => { if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null) })
    for (const id of rows.keys()) if (!store.notes.has(id)) rows.delete(id)
    $('none').hidden = !!show.length
    $('none').textContent = all.length ? 'No notes match your search.' : store.ready || local || store.problem ? 'No notes yet. Start typing and your first one appears here.' : 'Loading your notes…'
    const n = store.notes.get(open)
    $('pin').setAttribute('aria-pressed', !!n?.pinned); $('pin').lastChild.textContent = n?.pinned ? 'Unpin note' : 'Pin note'
    for (const b of ['pin', 'copy', 'del']) $(b).disabled = !n || !!n.blank
  }
  $('list').onclick = e => { const b = e.target.closest('.row'); if (b) go(b.dataset.id) }
  $('search').oninput = e => { query = e.target.value; list() }

  /* ---------- moving around ---------- */
  function go(id, { focus = false, view = true } = {}) {
    const old = store.notes.get(open)
    if (old && old.id !== id) { if (old.blank) store.notes.delete(open); else store.flush() }
    if (id !== open || !editor) { open = id; mount(store.notes.get(id)); $('sheet').scrollTop = 0 }
    if (id) mem.set('notes.open', id)
    if (view) document.body.classList.toggle('reading', !!id)
    list(); if (focus) editor?.commands.focus('end')
  }
  const add = () => { $('search').value = query = ''; go(store.notes.get(open)?.blank ? open : store.create().id, { focus: true }) }
  $('new').onclick = $('new2').onclick = add
  $('back').onclick = () => { store.flush(); editor?.commands.blur(); document.body.classList.remove('reading') }
  let pressed // a click counts only if it began here too: not when a selection dragged out of the text ends here
  $('sheet').addEventListener('mousedown', e => pressed = e.target, true)
  $('sheet').onclick = e => { if (e.target === pressed && (e.target === $('sheet') || e.target === $('paper'))) editor?.commands.focus('end') }
  $('pin').onclick = () => { const n = store.notes.get(open); if (n) store.edit(n.id, { pinned: !n.pinned }) }
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(editor.getMarkdown()); toast('Copied as Markdown') } catch { toast('The browser blocked copying') }
  }
  $('del').onclick = async () => {
    const id = open, ids = sorted().map(n => n.id), next = ids[ids.indexOf(id) + 1] || ids[ids.indexOf(id) - 1]
    const gone = store.remove(id); open = null
    if (wide.matches) next ? go(next) : go(store.create().id); else { mount(null); document.body.classList.remove('reading'); list() }
    const n = await gone
    n ? toast('Note deleted', 'Undo', () => go(store.restore(n).id)) : toast('Could not delete. Try again.')
  }
  // Note actions menu
  const menu = $('menu'), more = $('more'), entries = () => [...menu.children].filter(b => !b.disabled)
  const drop = (on, keyboard) => {
    if (menu.hidden === !on) return
    menu.hidden = !on; more.setAttribute('aria-expanded', on)
    if (on && keyboard) entries()[0]?.focus(); else if (!on && menu.contains(document.activeElement)) more.focus()
  }
  $('acts').onmousedown = e => e.preventDefault() // keep the cursor, and the phone's keyboard, as they are
  more.onclick = e => drop(menu.hidden, e.detail === 0)
  menu.addEventListener('click', e => { if (e.target.closest('button')) drop(false) })
  document.addEventListener('pointerdown', e => { if (!$('acts').contains(e.target)) drop(false) }, true)
  addEventListener('blur', () => drop(false))
  $('acts').onkeydown = e => {
    if (menu.hidden) return
    const all = entries(), at = all.indexOf(document.activeElement), step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step) { e.preventDefault(); all[(at + step + all.length) % all.length]?.focus() }
    if (e.key === 'Escape' || e.key === 'Tab') drop(false)
  }
  let toastTimer
  function toast(msg, act, fn) {
    $('msg').textContent = msg; $('act').hidden = !act; $('act').textContent = act || ''; $('act').onclick = () => { $('toast').hidden = true; fn() }
    $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, act ? 8000 : 2500)
  }
  addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey)) return
    if (e.code === 'KeyK' && !e.shiftKey) { e.preventDefault(); document.body.classList.remove('reading'); nav(false); $('search').focus(); $('search').select() }
    if (e.code === 'KeyN' && e.altKey) { e.preventDefault(); add() }
    if (e.code === 'Backslash') { e.preventDefault(); $('nav').click() }
    if (e.code === 'KeyS') { e.preventDefault(); store.flush() }
  })

  /* ---------- keeping the line being typed above a phone's keyboard ----------
     On its own, the page is told how much of it shows above the keyboard, and shrinks to exactly that.
     In a frame an iPhone never tells it, so there the keyboard's usual height,
     with the strip of arrows iOS puts on top, is kept free below the text while typing (--kb adds room to scroll).
     Letters look the same from an external keyboard, so only keys the on-screen one lacks show that one is in use. */
  const vv = window.visualViewport, iphone = /iPhone/.test(navigator.userAgent)
  const keysHeight = () => (screen.height <= 740 ? 260 : screen.width >= 414 ? 346 : 336) + 50 // keys + the strip of arrows
  let full = innerHeight, fullWidth = innerWidth, typing = false, hard = false, covered = 0
  const framed = window.top !== window
  function lift() {
    if (innerWidth !== fullWidth) { fullWidth = innerWidth; full = innerHeight }
    if (!typing) full = Math.max(full, innerHeight)
    const told = vv && vv.scale <= 1.01 ? Math.round(innerHeight - vv.height - vv.offsetTop) : 0 // when not in a frame
    const shrunk = full - innerHeight > 120 // the frame was made shorter for us
    covered = wide.matches || !typing ? 0 : told > 20 ? told : shrunk || !iphone || !framed ? 0 : hard ? 92 : Math.min(keysHeight(), Math.round(innerHeight * .62))
    if (!framed && vv && !wide.matches) {
      const fit = vv.scale <= 1.01 && innerHeight - vv.height > 20
      root.style.height = fit ? vv.height + 'px' : ''; root.style.top = fit ? vv.offsetTop + 'px' : ''; root.style.bottom = fit ? 'auto' : ''
      root.style.setProperty('--kb', '0px'); root.style.setProperty('--keys', covered + 'px')
    } else root.style.setProperty('--kb', covered + 'px')
    if (typing) { requestAnimationFrame(reveal); setTimeout(reveal, 80); setTimeout(reveal, 350) } // again once the tapped cursor position is known
  }
  function reveal() { // scroll the line being edited clear of the keyboard
    if (!editor?.isFocused) return
    const at = editor.view.coordsAtPos(editor.state.selection.head), low = innerHeight - covered - 16, high = $('sheet').getBoundingClientRect().top + 8
    if (at.bottom > low) $('sheet').scrollTop += at.bottom - low; else if (at.top < high) $('sheet').scrollTop -= high - at.top
  }
  let blurTimer
  $('paper').addEventListener('focusin', e => { if (e.target.matches('input')) return; clearTimeout(blurTimer); if (!typing) hard = false; typing = true; lift() })
  $('paper').addEventListener('focusout', () => { clearTimeout(blurTimer); blurTimer = setTimeout(() => { typing = !!editor?.isFocused; lift() }, 120) })
  addEventListener('resize', lift); vv?.addEventListener('resize', lift); vv?.addEventListener('scroll', lift)
  $('paper').addEventListener('keydown', e => {
    if (!hard && (/^(Shift|Control|Alt|Meta|Arrow|Escape|Tab)/.test(e.key) || e.metaKey || e.ctrlKey)) { hard = true; lift() }
  }, true)
  // An iPhone may scroll the frame itself to show the cursor, dragging the tools along: undo that, the note scrolls instead
  addEventListener('scroll', () => { if (scrollY || scrollX) { scrollTo(0, 0); reveal() } })
  wide.addEventListener('change', () => { root.style.height = root.style.top = root.style.bottom = ''; lift() }); lift()

  /* ---------- sync status ---------- */
  let local = false
  const words = { quota_exceeded: 'Storage is full. Delete a few notes to keep syncing.', invalid_argument: 'This note can’t sync. It may be too long.', revoked: 'Sync stopped. Reload to reconnect.', resource_exhausted: 'GitHub asked for a short pause. Syncing resumes by itself.',
    gh_key: 'GitHub no longer accepts the key. Click to add a new one.', gh_repo: 'Can’t open your notes on GitHub. Click to check the key.', gh_access: 'The key can’t save notes. Click to replace it.' }
  function status() {
    const p = store.problem
    const [k, t] = local ? ['off', 'Saved on this device only. Click to sync with GitHub.'] : p && p !== 'conflict' || !navigator.onLine ? ['off', words[p] || 'Offline. Changes are kept here and sync later.']
      : !store.ready ? ['busy', 'Connecting…'] : p ? ['busy', 'Saving…'] : store.pending ? ['busy', 'Saving…'] : ['ok', 'Synced']
    $('status').dataset.s = k; if ($('status').textContent !== t) $('status').textContent = t
  }

  const store = new Store({
    parse, onStatus: status, busy: id => id === open && !!editor?.view.composing,
    onList: () => { list(); start() },
    onDoc(id, doc) {
      if (id !== open) return
      if (doc) return patch(doc)
      open = null; mount(null); document.body.classList.remove('reading'); toast('Note deleted on another device')
      if (wide.matches) go(sorted()[0]?.id || store.create().id, { view: false })
    }
  })
  // First view: the note you had open last, else the newest, else a blank page
  let started = false
  function start(force) {
    if (started || open || !(store.ready || store.cached || force)) return
    started = true
    const last = mem.get('notes.open'), n = store.notes.get(last) || sorted()[0]
    if (wide.matches) go((n || store.create()).id, { view: false })
  }
  wide.addEventListener('change', () => { if (wide.matches && !open) { started = false; start(true) } })

  const persist = () => { for (const n of store.notes.values()) if (n.dirty || n.saving) store.draft(n) }
  addEventListener('pagehide', () => { persist(); store.flush() })
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.flush() })
  addEventListener('online', () => { status(); store.flush() })
  addEventListener('offline', () => { persist(); status() })

  list(); status()
  const setup = (() => { try { return JSON.parse(mem.get('notes.github')) } catch { } })()
  if (window.notesBackend) store.connect(window.notesBackend) // tests bring their own
  else if (setup?.key) {
    store.wait = 4000 // every save is a commit: wait for a pause in the typing
    store.connect(new GitHubNotes({ ...setup, toMarkdown: doc => parser.markdown.serialize(doc) }))
  } else { local = true; status(); list(); start(true) }

  /* ---------- connecting to GitHub ---------- */
  const owner = /^([\w-]+)\.github\.io$/.exec(location.hostname)?.[1] || ''
  const problems = {
    gh_key: 'GitHub doesn’t accept this key. Copy it again, or create a new one.',
    gh_repo: 'No such repository, or the key can’t open it. Check the name, and that the key was given this repository.',
    gh_public: 'This repository is public, so anyone could read your notes. Make it private first.',
    gh_access: 'The key can only read. Give it the Contents permission with “Read and write”.',
    resource_exhausted: 'GitHub asked for a short pause. Try again in a minute.', unavailable: 'Can’t reach GitHub. Check your connection and try again.'
  }
  // Three faces: 'new' to set up, 'on' when connected, 'key' to replace the key
  const face = f => { $('connect').dataset.face = f; $('go').textContent = f === 'key' ? 'Save key' : 'Connect' }
  function connectForm() {
    $('repo').value = setup?.repo || (owner && owner + '/my-notes-data'); $('key').value = ''; $('oops').textContent = ''
    const bad = setup && store.problem.startsWith('gh_')
    $('linked').textContent = bad ? problems[store.problem] : 'Connected to '
    if (setup && !bad) $('linked').append(Object.assign(document.createElement('b'), { textContent: setup.repo }))
    face(!setup ? 'new' : bad ? 'key' : 'on'); $('connect').showModal(); fit()
  }
  // A phone's keyboard covers the page: keep the dialog in the part still showing, and the field being filled in view
  const fit = () => {
    const d = $('connect'); if (!d.open) return
    d.style.setProperty('--seen', (vv?.height || innerHeight) + 'px'); d.style.setProperty('--from', (vv?.offsetTop || 0) + 'px')
    const f = document.activeElement
    if (f?.matches('#connect input')) { const l = f.closest('label').getBoundingClientRect(), b = d.getBoundingClientRect(), top = Math.max(b.top, getComputedStyle($('ct')).position === 'sticky' ? $('later').getBoundingClientRect().bottom : 0) + 12; if (l.top < top) d.scrollTop -= top - l.top; else if (l.bottom > b.bottom - 12) d.scrollTop += l.bottom - b.bottom + 12 }
  }
  vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit); addEventListener('resize', fit)
  $('connect').addEventListener('focusin', () => { fit(); setTimeout(fit, 350) })
  $('status').onclick = connectForm
  $('swap').onclick = () => { face('key'); $('key').focus() }
  $('later').onclick = () => $('connect').close()
  $('connect').onsubmit = async e => {
    e.preventDefault()
    const repo = $('repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/*$/, ''), key = $('key').value.trim()
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return $('oops').textContent = 'Write the repository as owner/name.'
    if (!key || /[^\x21-\x7e]/.test(key)) return $('oops').textContent = 'Paste the key from GitHub.'
    $('go').disabled = true; $('go').textContent = 'Checking…'; $('oops').textContent = ''
    try {
      await new GitHubNotes({ repo, key }).check()
      localStorage['notes.github'] = JSON.stringify({ repo, key }); persist(); location.reload()
    } catch (e) { $('oops').textContent = problems[e.code] || 'That did not work. Try again.' }
    $('go').disabled = false; face($('connect').dataset.face)
  }
  $('forget').onclick = async () => {
    if (store.pending && !confirm('Some changes are not on GitHub yet and would be lost from this device. Disconnect anyway?')) return
    for (const n of store.notes.values()) clearTimeout(n.timer)
    store.notes.clear(); store.col = null
    for (const k of Object.keys(localStorage)) if (k === 'notes.github' || k === 'notes.open' || k.startsWith('notes.draft.')) localStorage.removeItem(k)
    await shelf.clear(); location.reload()
  }

  /* ---------- works offline ---------- */
  if (!window.notesBackend) navigator.serviceWorker?.register('sw.js').catch(() => { })
}
