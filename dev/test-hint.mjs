import http from 'http';import fs from 'fs';import assert from 'assert';import {createRequire} from 'module'
const {chromium}=createRequire('/opt/')('playwright'),T={html:'text/html',js:'text/javascript',css:'text/css'},out=process.argv[2]
const s=http.createServer((q,r)=>{const f='.'+(q.url==='/'?'/index.html':q.url);r.setHeader('content-type',T[f.split('.').pop()]||'');fs.existsSync(f)?r.end(fs.readFileSync(f)):r.end()}).listen(8731)
const b=await chromium.launch()
for(const w of[900,390]){const p=await(await b.newContext({viewport:{width:w,height:420}})).newPage(),k=p.keyboard;await p.goto('http://localhost:8731/');await p.waitForTimeout(500);await p.click(':is(#new,#new2):visible');await p.waitForTimeout(200)
const seen=()=>p.evaluate(()=>[...document.querySelectorAll('.tiptap *')].flatMap(e=>['::before','::after'].map(x=>getComputedStyle(e,x).content).filter(c=>/Write|Title|Heading/.test(c))))
const v=await seen();assert.equal(v.length,2,v);await p.screenshot({path:`${out}/ph${w}.png`})
await k.press('Enter');assert.deepEqual(await seen(),[],'blank second line');await k.press('Backspace');assert.equal((await seen()).length,1);await p.click(':is(#new,#new2):visible');await p.waitForTimeout(100)
await k.type('My title');assert.deepEqual(await seen(),[]);await k.press('Enter');assert.deepEqual(await seen(),[],'line after title')
await k.type('body');await k.press('Enter');assert.deepEqual(await seen(),[]);await k.type('## ');assert.deepEqual(await seen(),[],'empty heading');await k.press('Backspace');await k.type('- ');assert.deepEqual(await seen(),[],'empty bullet')
await p.click(':is(#new,#new2):visible');await p.waitForTimeout(100);await k.type('x');await k.press('Backspace');assert.equal((await seen()).length,2,'emptied again')}
console.log('placeholder ALL PASS');await b.close();s.close()
