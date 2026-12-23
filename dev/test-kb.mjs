// The bar's three phone states, in a cross-origin frame that (like an iPhone's) reports nothing about the keyboard
import http from 'http';import fs from 'fs';import assert from 'assert';import {createRequire} from 'module'
const {chromium,devices}=createRequire('/opt/')('playwright')
const T={html:'text/html',js:'text/javascript',css:'text/css',png:'image/png'}
const s=http.createServer((q,r)=>{if(q.url==='/host'){r.setHeader('content-type','text/html');return r.end('<meta name=viewport content="width=device-width"><style>*{margin:0}iframe{border:0;display:block;width:100%;height:100vh}</style><iframe src="http://127.0.0.1:8231/"></iframe>')}
 const f='.'+(q.url==='/'?'/index.html':q.url);r.setHeader('content-type',T[f.split('.').pop()]||'');fs.existsSync(f)?r.end(fs.readFileSync(f)):r.end()}).listen(8231)
const b=await chromium.launch(),errs=[],out=process.argv[2]
const phone=async(w,h,sh)=>{const c=await b.newContext({...devices['iPhone 13'],viewport:{width:w,height:h},screen:{width:w,height:sh}}),p=await c.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errs.push(e.message));await p.goto('http://localhost:8231/host');await p.waitForTimeout(500);return[p,p.frames()[1]]}
let [p,f]=await phone(390,749,844)
const S=ms=>p.waitForTimeout(ms)
const top=()=>f.evaluate(()=>['tools','more','back'].map(i=>{const r=document.querySelector('#'+i).getBoundingClientRect();return [r.left,r.top,r.width].map(Math.round)}).join('|'))
const room=(g=f)=>g.evaluate(()=>{const n=getSelection(),x=n.getRangeAt(0).getClientRects()[0]||n.anchorNode.getBoundingClientRect();return x.top>=44?Math.round(innerHeight-x.bottom):-1})
const blur=async()=>{await f.evaluate(()=>document.activeElement.blur());await S(400)}
const tapLine=async n=>{await f.locator('.tiptap p').nth(n).tap();await S(500)}
const soft=async t=>{for(const c of t){await p.keyboard.insertText(c);await S(5)}}
await p.emulateMedia({colorScheme:'dark'});await p.reload();await S(400);f=p.frames()[1]
await f.locator('#new').tap();await S(400);const T0=await top(),same=async w=>assert.equal(await top(),T0,'tools moved: '+w)
// on-screen keyboard: every typed line stays above it, tools never move
await soft('Title');for(let i=0;i<30;i++){await p.keyboard.press('Enter');await soft('line '+i);await S(20);const r=await room();assert.ok(r>=386,'line '+i+' at '+r)}await same('typing')
await p.screenshot({path:out+'/v1.png'})
// tools and menu keep the keyboard open
await f.locator('#strip button').nth(5).tap();await S(200);assert.ok(await f.evaluate(()=>document.activeElement.classList.contains('tiptap')));await f.locator('#strip button').nth(5).tap()
await f.locator('#more').tap();await S(150);assert.ok(await f.locator('#menu').isVisible());assert.ok(await f.evaluate(()=>document.activeElement.classList.contains('tiptap')));await same('menu');await p.screenshot({path:out+'/v4.png'})
await f.locator('.tiptap p').nth(27).tap();await S(200);assert.equal(await f.locator('#menu').isVisible(),false)
// closed
await blur();await same('closed');await f.evaluate(()=>document.querySelector('#sheet').scrollTop=0);await S(100);await same('scrolled');await p.screenshot({path:out+'/v2.png'})
// focus never lets iOS slide the page, and the cursor lands where the tap was
await f.evaluate(()=>{window.foc=[];const o=HTMLElement.prototype.focus;HTMLElement.prototype.focus=function(a){foc.push(!!a?.preventScroll);return o.call(this,a)};document.addEventListener('mousedown',e=>setTimeout(()=>window.prevented=e.defaultPrevented))})
await tapLine(5);assert.ok(await f.evaluate(()=>prevented&&foc.length&&foc.every(Boolean)));assert.equal(await f.evaluate(()=>getSelection().anchorNode.textContent),'line 5')
await blur();await f.evaluate(()=>document.querySelector('#sheet').scrollTop=600);await S(100);await f.locator('.tiptap p').last().tap();await S(500);assert.ok(await room()>=386);await same('tap low')
// external keyboard
await p.keyboard.press('ArrowRight',{delay:60});await S(300);await p.keyboard.press('c',{delay:60});await S(200);assert.ok(await room()>=92);await same('external');await p.screenshot({path:out+'/v3.png'})
// the frame being scrolled is undone
await f.evaluate(()=>{document.documentElement.scrollTop=80;scrollTo(0,80)});await S(200);assert.equal(await f.evaluate(()=>scrollY),0);await same('frame scroll')
// a host that shortens the frame
await p.setViewportSize({width:390,height:369});await S(500);const r=await room();assert.ok(r>=0&&r<369);await same('shortened')
for(const[w,h2,sh,e]of[[430,837,932,396],[375,572,667,310]]){const[q,k]=await phone(w,h2,sh);await k.locator('#new').tap();for(let i=0;i<22;i++){await q.keyboard.insertText('x');await q.keyboard.press('Enter')}await q.waitForTimeout(300);assert.ok(await room(k)>=e,w+': '+await room(k))}
assert.deepEqual(errs,[]);console.log('keyboard ALL PASS');await b.close();s.close()
