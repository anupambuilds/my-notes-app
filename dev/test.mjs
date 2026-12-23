import http from 'http';import fs from 'fs';import {createRequire} from 'module';import assert from 'assert'
const {chromium}=createRequire('/opt/')( 'playwright')
const PART=process.argv[3]||'sync',PORT=PART==='sync'?8223:8224
const out=process.argv[2]
const T={html:'text/html',js:'text/javascript',css:'text/css'}
const srv=http.createServer((q,r)=>{const f=q.url==='/'?'/index.html':q.url;try{r.setHeader('content-type',T[f.split('.').pop()]||'');r.end(fs.readFileSync('.'+f))}catch{r.statusCode=404;r.end()}}).listen(PORT)
const b=await chromium.launch(); const data=new Map(), pages=new Set(); const net={down:new Set()}
const push=()=>{for(const p of pages)if(!net.down.has(p))p.evaluate(d=>window.__push?.(d),[...data]).catch(()=>{})}
const errs=[]
async function client(vp){const c=await b.newContext({viewport:vp||{width:1100,height:750},deviceScaleFactor:1});return page(c)}
async function page(c){const p=await c.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()=='error'&&!/ERR_|404/.test(m.text())&&errs.push(m.text()))
 await p.exposeFunction('__w',async(id,d)=>{await new Promise(r=>setTimeout(r,120));if(net.down.has(p))return false;d?data.set(id,d):data.delete(id);setTimeout(push,60);return true})
 await p.exposeFunction('__r',()=>[...data])
 await p.addInitScript(()=>{const w=async(id,d)=>{if(!await __w(id,d))throw{code:'unavailable'}}
  const col={doc:id=>({set:d=>w(id,JSON.parse(JSON.stringify(d))),delete:()=>w(id,null)}),onSnapshot(n){window.__push=a=>n({docs:a.map(([id,d])=>({id,data:()=>Object.freeze(d)})),metadata:{fromCache:false}});__r().then(window.__push)}}
  window.notesBackend=col})
 pages.add(p);await p.goto('http://localhost:'+PORT+'/');await p.waitForTimeout(600);return p}
const txt=p=>p.locator('.tiptap').innerText(), S=ms=>new Promise(r=>setTimeout(r,ms))
const A=await client()
await A.click('.tiptap');const k=A.keyboard
await k.type('Trip to Lisbon');await k.press('Enter')
await k.type('## Packing');await k.press('Enter')
await k.type('[] Passport');await k.press('Enter');await k.type('Charger');await k.press('Enter');await k.press('Enter')
await k.type('- Try **pasteis** and `ginjinha`');await k.press('Enter');await k.type('[ ] from bullet');await k.press('Enter');await k.press('Enter')
await k.type('> Book the tram early');await k.press('Enter');await k.press('Enter');await k.type('1. one');await k.press('Enter');await k.press('Enter');await k.type('last para');await S(1300)
assert.equal(await A.innerText('#status'),'Synced')
assert.equal(await A.locator('ul:not([data-type]) li').count(),1)
const B=await client();assert.match(await txt(B),/last para/)
if(PART==='sync'){
// live both ways, cursor kept
await A.locator('input[type=checkbox]').first().click();await S(1300);assert.equal(await B.locator('input:checked').count(),1)
// concurrent in different blocks + same todo list
await B.click('.tiptap >> :is(p,h2):visible >> text=last para');await B.keyboard.press('End')
await A.click('.tiptap >> :is(p,h2):visible >> text=Packing');await A.keyboard.press('End')
await Promise.all([A.keyboard.type(' list for A',{delay:60}),B.keyboard.type(' typed by B',{delay:60})]);await S(3000)
for(const p of[A,B]){const t=await txt(p);assert.match(t,/Packing list for A/);assert.match(t,/last para typed by B/)}
assert.equal(await txt(A),await txt(B))
// offline: A down, both edit same list and page reload keeps draft
net.down.add(A);await A.locator('input[type=checkbox]').nth(1).click();await A.click('.tiptap >> :is(p,h2):visible >> text=Packing');await A.keyboard.press('End');await A.keyboard.type(' offline')
await B.click('.tiptap >> :is(p,h2):visible >> text=Passport');await B.keyboard.press('End');await B.keyboard.type(' and visa');await S(1500)
assert.match(await A.innerText('#status'),/Offline/)
net.down.delete(A);push();await S(9000)
for(const p of[A,B]){const t=await txt(p);assert.match(t,/list for A offline/);assert.match(t,/Passport and visa/);assert.equal(await p.locator('input:checked').count(),2);assert.equal(await p.locator('.tiptap p:has-text("Passport")').count(),1)}
assert.equal(await txt(A),await txt(B))
// close immediately after typing, reopen
await A.click('.tiptap >> :is(p,h2):visible >> text=last para');await A.keyboard.press('End');await A.keyboard.type(' QUICK');net.down.add(A);await A.reload();net.down.delete(A);await S(1500);assert.match(await txt(A),/QUICK/);await S(1500);assert.match(await txt(B),/QUICK/)
}else{
// second note, md note from outside, pin, search, delete+undo
await A.click('#new');await A.keyboard.type('Second');await A.keyboard.press('Enter');await A.keyboard.type('body');await S(1300)
data.set('ext1',{md:'# From Claude\n\n- [ ] task a\n- [x] task b\n\nHello **bold**',updated:Date.now()});push();await S(500)
assert.equal(await B.locator('.row').count(),3)
await A.click('.row:has-text("From Claude")');console.log(await A.locator('.tiptap').innerHTML())
await A.click('#more');await A.click('#pin');assert.equal(await A.isVisible('#menu'),false);await A.fill('#search','lisbon');assert.equal(await A.locator('.row').count(),1);await A.fill('#search','')
await A.click('.row:has-text("Second")');await A.click('#more');await A.click('#del');await S(600);assert.equal(await B.locator('.row').count(),2);await A.click('#act');await S(800);assert.equal(await B.locator('.row').count(),3)
// markdown paste
await A.click('#new');await A.evaluate(()=>{const d=new DataTransfer();d.setData('text/plain','# Pasted\n\n- x\n- y');document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))});await S(300)
assert.equal(await A.locator('.tiptap li').count(),2);await S(1000);await A.click('#more');await A.click('#del');await S(400)
await A.click('.row:has-text("Lisbon")');await S(300);
await A.screenshot({path:out+'/light.png'});await A.locator('.tiptap input').first().check();await A.click('#theme');await A.setViewportSize({width:700,height:700});await A.screenshot({path:out+'/dark.png'})
const M=await client({width:390,height:760});await M.screenshot({path:out+'/m1.png'});await M.click('.row:has-text("Lisbon")');await S(300);await M.screenshot({path:out+'/m2.png'})
await M.click('.tiptap >> text=last para');await S(400);await M.screenshot({path:out+'/m3.png'});for(const w of[360,390,430,700,1100]){await M.setViewportSize({width:w,height:760});await S(80)
 assert.ok(await M.evaluate(()=>document.querySelector('#tools').offsetHeight)<62)
 assert.ok(await M.evaluate(()=>{const s=document.querySelector('#strip');return [...s.querySelectorAll('button')].every(b=>{b.scrollIntoView({inline:'nearest'});const r=b.getBoundingClientRect(),q=s.getBoundingClientRect();return r.left>=q.left-1&&r.right<=q.right+1})}))
 await M.evaluate(()=>document.querySelector('#strip').scrollLeft=0);if(w<481)assert.equal(await M.evaluate(()=>{const s=document.querySelector('#strip'),q=s.getBoundingClientRect();return [...s.querySelectorAll('button')].filter(b=>b.getBoundingClientRect().left<q.right-1).map(b=>b.getBoundingClientRect().right<=q.right+1).join()}),Array(6).fill(true).join());assert.ok(await M.evaluate(()=>{const t=document.querySelector('#strip').getBoundingClientRect(),m=document.querySelector('#more').getBoundingClientRect();return t.right<=m.left+1&&t.right>m.left-3&&Math.abs(t.top-m.top)<2}),'tools not right aligned')}
await M.setViewportSize({width:390,height:760})
assert.equal(await M.evaluate(()=>document.documentElement.scrollWidth),390)
}
assert.deepEqual(errs,[]);
if(PART==='ui'){await A.context().setOffline(true);await S(200);assert.match(await A.innerText('#status'),/Offline/);await A.context().setOffline(false);await S(300);assert.equal(await A.innerText('#status'),'Synced');
 assert.equal(await A.locator('#install,#how').count(),0)
 for(const w of[1100,760]){await A.setViewportSize({width:w,height:700});const c=await A.evaluate(()=>['#theme','#new','#nav','#strip button','#more','h1'].map(q=>{const r=document.querySelector(q).getBoundingClientRect();return r.top+r.height/2}));assert.ok(Math.max(...c)-Math.min(...c)<.6,'top icons not in line '+c)}
 // the host forcing its own scheme must not defeat the switch
 const bg=()=>A.evaluate(()=>getComputedStyle(document.body).backgroundColor)
 await A.evaluate(()=>{const r=document.documentElement;r.style.colorScheme='light';r.dataset.theme='light'});assert.equal(await bg(),'rgb(17, 17, 17)')
 await A.click('#theme');assert.equal(await bg(),'rgb(255, 255, 255)');await A.click('#theme');assert.equal(await bg(),'rgb(17, 17, 17)');await A.reload();await S(500);assert.equal(await bg(),'rgb(17, 17, 17)')
 await A.click('#nav');assert.equal(await A.isVisible('aside'),false);assert.ok(await A.isVisible('#new2'));await A.setViewportSize({width:1100,height:640});await A.focus('#more');await A.keyboard.press('Enter');assert.equal(await A.evaluate(()=>document.activeElement.id),'pin');await A.keyboard.press('ArrowDown');assert.equal(await A.evaluate(()=>document.activeElement.id),'copy');await A.keyboard.press('Escape');assert.equal(await A.isVisible('#menu'),false);assert.equal(await A.evaluate(()=>document.activeElement.id),'more');await A.click('#more');await A.click('#sheet');assert.equal(await A.isVisible('#menu'),false);await A.click('#nav');await A.click('#more');await A.screenshot({path:out+'/desk.png'});await A.keyboard.press('Escape');await A.click('#nav');await A.keyboard.press('Control+k');assert.ok(await A.isVisible('aside'))}
console.log(PART,'errors',errs,'ALL PASS');await b.close();srv.close()
