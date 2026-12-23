// Run after changing any app file: lists the files and stamps a version, so devices pick up the new app
import fs from 'fs'; import crypto from 'crypto'
const root = new URL('..', import.meta.url).pathname, list = d => fs.readdirSync(root + d).map(f => d + f)
const files = ['index.html', 'mode.js', 'style.css', 'editor-lib.js', 'sync.js', 'github.js', 'app.js', 'manifest.webmanifest', ...list('fonts/').filter(f => f.endsWith('woff2')), ...list('icons/')]
const h = crypto.createHash('sha256'); for (const f of files) h.update(f).update(fs.readFileSync(root + f))
const old = fs.readFileSync(root + 'sw.js', 'utf8')
const now = old.replace(/VERSION = '.*?'/, `VERSION = '${h.digest('hex').slice(0, 12)}'`).replace(/FILES = \[.*?\]/s, 'FILES = ' + JSON.stringify(['./', ...files.slice(1)]).replace(/"/g, "'").replace(/,/g, ', '))
if (process.argv[2] === 'check') { if (old !== now) { console.error('sw.js is out of date: run npm run stamp'); process.exit(1) } } else fs.writeFileSync(root + 'sw.js', now)
