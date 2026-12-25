/* Animação de abertura: três tarefas são marcadas, ligam-se (o "nexo") e viram o logo.
   Toca uma vez a cada entrada no app; recarregar a mesma sessão não repete. Toque pula. */
window.NexoSplash=function(){
'use strict';
const KEY='nexo.pwa.abertura';
try{if(sessionStorage.getItem(KEY))return;sessionStorage.setItem(KEY,'1');}catch(e){}
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
const row=(i,y,w)=>'<g class="r r'+i+'"><rect x="40" y="'+y+'" width="200" height="44" rx="14" class="card"/><rect x="54" y="'+(y+11)+'" width="22" height="22" rx="7" class="box"/><rect x="54" y="'+(y+11)+'" width="22" height="22" rx="7" class="fill"/><path d="M59 '+(y+22)+'l4.500 4.500 8-9" class="tick"/><rect x="90" y="'+(y+18)+'" width="'+w+'" height="8" rx="4" class="text"/></g>';
const box=document.createElement('div');box.id='nx-splash';box.setAttribute('role','status');box.setAttribute('aria-label','Abrindo o Nexo Listas');
if(calm)box.className='calm';
box.innerHTML='<style>'
+'#nx-splash{position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;justify-items:center;background:radial-gradient(90% 55% at 50% 40%,#17264a,#0a0e17 75%);transition:opacity .45s,transform .45s;font-family:Manrope,Inter,Roboto,Arial,sans-serif;color:#eef2ff;cursor:pointer}'
+'#nx-splash.out{opacity:0;transform:scale(1.06);pointer-events:none}'
+'#nx-splash svg{width:min(84vw,340px);height:auto;overflow:visible}'
+'#nx-splash .card{fill:#ffffff0f;stroke:#ffffff1f}#nx-splash .box{fill:none;stroke:#64748b;stroke-width:2}#nx-splash .text{fill:#94a3b866}'
+'#nx-splash .fill{fill:url(#nxg);opacity:0;transform-box:fill-box;transform-origin:center}'
+'#nx-splash .tick{fill:none;stroke:#fff;stroke-width:3.200;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:22;stroke-dashoffset:22}'
+'#nx-splash .r{opacity:0;transform:translateY(18px);transform-box:view-box;transform-origin:140px 130px;animation:nxin .4s cubic-bezier(.2,.9,.3,1.3) forwards,nxgo .45s cubic-bezier(.6,0,.8,.4) forwards}'
+'#nx-splash .r1{animation-delay:.05s,1.55s}#nx-splash .r2{animation-delay:.15s,1.6s}#nx-splash .r3{animation-delay:.25s,1.65s}'
+'#nx-splash .r1 .fill{animation:nxpop .3s .5s forwards}#nx-splash .r1 .tick{animation:nxdraw .25s .62s forwards}'
+'#nx-splash .r2 .fill{animation:nxpop .3s .75s forwards}#nx-splash .r2 .tick{animation:nxdraw .25s .87s forwards}'
+'#nx-splash .r3 .fill{animation:nxpop .3s 1s forwards}#nx-splash .r3 .tick{animation:nxdraw .25s 1.12s forwards}'
+'#nx-splash .link{fill:none;stroke:#60a5fa;stroke-width:2.500;stroke-linecap:round;stroke-dasharray:80;stroke-dashoffset:80;animation:nxdraw .35s 1.2s forwards,nxfade .25s 1.6s forwards}'
+'#nx-splash .logo{opacity:0;transform-box:view-box;transform-origin:140px 130px;transform:scale(.2) rotate(-25deg);animation:nxlogo .55s 1.85s cubic-bezier(.2,.9,.25,1.4) forwards}'
+'#nx-splash .big{fill:none;stroke:#fff;stroke-width:34;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:80;stroke-dashoffset:80;animation:nxdraw .25s 2.1s forwards}#nx-splash .b2{animation-delay:2.25s}#nx-splash .b3{animation-delay:2.4s}#nx-splash .b4{animation-delay:2.55s}'
+'#nx-splash .dim{fill:none;stroke:#fff;stroke-width:24;stroke-linecap:round;opacity:0;animation:nxdim .3s 2.7s forwards}@keyframes nxdim{to{opacity:.65}}'
+'#nx-splash .ring{fill:none;stroke:#60a5fa;stroke-width:2;opacity:0;transform-box:view-box;transform-origin:140px 130px;animation:nxring .8s 2.25s ease-out forwards}'
+'#nx-splash b{font-size:30px;font-weight:800;letter-spacing:-.5px;margin-top:4px;opacity:0;animation:nxup .45s 2.2s forwards}#nx-splash b span{color:#60a5fa}'
+'#nx-splash small{margin-top:6px;font-size:14px;color:#94a3b8;opacity:0;animation:nxup .45s 2.35s forwards}'
+'@keyframes nxin{to{opacity:1;transform:none}}@keyframes nxgo{from{opacity:1;transform:none}to{opacity:0;transform:scale(.15)}}'
+'@keyframes nxpop{0%{opacity:0;transform:scale(.3)}70%{opacity:1;transform:scale(1.25)}100%{opacity:1;transform:scale(1)}}'
+'@keyframes nxdraw{to{stroke-dashoffset:0}}@keyframes nxfade{to{opacity:0}}@keyframes nxlogo{to{opacity:1;transform:none}}'
+'@keyframes nxring{0%{opacity:.9;transform:scale(1)}100%{opacity:0;transform:scale(2.1)}}@keyframes nxup{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}'
+'#nx-splash.calm *{animation:none!important}#nx-splash.calm .r,#nx-splash.calm .link,#nx-splash.calm .ring{display:none}#nx-splash.calm .logo,#nx-splash.calm b,#nx-splash.calm small{opacity:1;transform:none}#nx-splash.calm .big{stroke-dashoffset:0}#nx-splash.calm .dim{opacity:.65}'
+'</style>'
+'<svg viewBox="0 0 280 250" aria-hidden="true"><defs><linearGradient id="nxg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#10b981"/><stop offset="1" stop-color="#06b6d4"/></linearGradient><linearGradient id="nxl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs>'
+row(1,54,120)+row(2,108,92)+row(3,162,108)
+'<path class="link" d="M65 87C40 100 40 108 65 119"/><path class="link" d="M65 141C40 154 40 162 65 173"/>'
+'<circle class="ring" cx="140" cy="130" r="52"/><g class="logo"><rect x="92" y="82" width="96" height="96" rx="28" fill="url(#nxl)"/><g transform="translate(92 82) scale(.1875) translate(256 256) scale(.92) translate(-258 -279)"><path class="big" pathLength="80" d="M118 160l26 26 48-52"/><path class="big b2" pathLength="80" d="M250 162H398"/><path class="big b3" pathLength="80" d="M118 278l26 26 48-52"/><path class="big b4" pathLength="80" d="M250 280H398"/><g class="dim"><rect x="124" y="364" width="62" height="62" rx="18"/><path d="M250 396H340"/></g></g></g></svg>'
+'<b>Nexo <span>Listas</span></b><small>Tudo ligado, tudo em dia.</small>';
document.body.append(box);
const started=performance.now();let gone=false;
const leave=()=>{if(gone)return;gone=true;box.classList.add('out');setTimeout(()=>box.remove(),460);};
box.addEventListener('click',leave);
/* Espera a animação terminar e o app ficar pronto (no máximo 9 s). */
const wait=()=>{if(gone)return;const age=performance.now()-started;if(age>=(calm?900:3400)&&(!document.getElementById('nexo-opening-overlay')||age>9000))leave();else setTimeout(wait,150);};
wait();
};
