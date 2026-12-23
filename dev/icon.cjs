const {chromium}=require('playwright');const fs=require('fs')
const svg=(r,s)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 512 512"><defs><clipPath id="c"><rect width="512" height="512" rx="${r}"/></clipPath>
<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#a9dcff"/><stop offset="1" stop-color="#6fc0fb"/></linearGradient><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#f3f7fa"/></linearGradient></defs>
<g clip-path="url(#c)"><rect width="512" height="512" fill="url(#p)"/><rect width="512" height="142" fill="url(#b)"/><rect y="142" width="512" height="5" fill="#4fa6e6" opacity=".45"/>
<path d="M22 182H500" stroke="#9fb4c4" stroke-width="13" stroke-linecap="round" stroke-dasharray="0 31.200"/>
<path d="M0 270H512M0 352H512M0 434H512" stroke="#c9d6e0" stroke-width="9"/></g></svg>`
;(async()=>{const b=await chromium.launch(),p=await b.newPage()
const shot=async(f,r,s)=>{await p.setViewportSize({width:s,height:s});await p.setContent(`<style>*{margin:0}svg{display:block}</style>${svg(r,s)}`);await p.screenshot({path:f,omitBackground:true})}
await shot('icon/iphone-icon.png',0,1024);await shot('icon/desktop-icon.png',116,1024);await shot('site/icon.png',116,256);await b.close()})()
