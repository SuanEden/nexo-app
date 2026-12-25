/* Resumo do dia no topo da tela Hoje (só no app novo). */
(() => {
'use strict';
const day=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(date);
const hour=()=>Number(new Intl.DateTimeFormat('en-GB',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
function paint(){
 const app=window.NexoTest,content=document.getElementById('content');
 if(!app||!content)return;
 const old=content.querySelector(':scope>.nx-hero');
 if(app.ui.page!=='today'||!app.state.loaded){old?.remove();document.body.classList.remove('nx-today');return;}
 document.body.classList.add('nx-today');
 const today=day(new Date()),tasks=app.state.tasks.filter(t=>!t.excluido_em);
 const open=tasks.filter(t=>t.status!=='concluida'&&t.prazo&&String(t.prazo).slice(0,10)<=today);
 const done=tasks.filter(t=>t.status==='concluida'&&t.concluido_em&&day(new Date(t.concluido_em))===today).length;
 const total=open.length+done,percent=total?Math.round(done/total*100):0;
 const late=open.filter(t=>String(t.prazo).slice(0,10)<today).length;
 const next=open.filter(t=>t.hora&&String(t.prazo).slice(0,10)===today).sort((a,b)=>String(a.hora).localeCompare(String(b.hora)))[0];
 const h=hour(),greeting=h<12?'Bom dia':h<18?'Boa tarde':'Boa noite';
 const date=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'long',day:'numeric',month:'long'}).format(new Date());
 const line=!total?'Nada marcado para hoje.':!open.length?'Tudo feito por hoje. 🎉':open.length+(open.length===1?' tarefa esperando':' tarefas esperando')+(late?' · '+late+(late===1?' atrasada':' atrasadas'):'');
 const extra=next?'Próxima: '+next.hora+' · '+next.titulo:'';
 const signature=[greeting,date,line,extra,done,total].join('|');
 let hero=old;
 if(hero?.dataset.signature===signature)return;
 if(!hero){
  hero=node('section','nx-hero');
  const text=node('div','nx-hero-text');for(const [tag,cls] of [['span','nx-hero-date'],['strong','nx-hero-hi'],['span','nx-hero-line'],['span','nx-hero-next']])text.append(node(tag,cls));
  const ring=node('div','nx-ring'),inner=node('div','nx-ring-in');inner.append(node('b'),node('small','','feitas'));ring.append(inner);hero.append(text,ring);content.prepend(hero);
 }
 hero.dataset.signature=signature;
 const set=(q,v)=>{hero.querySelector(q).textContent=v;};
 set('.nx-hero-date',date);set('.nx-hero-hi',greeting);set('.nx-hero-line',line);set('.nx-hero-next',extra);set('.nx-ring b',done+'/'+total);
 hero.querySelector('.nx-hero-next').hidden=!extra;
 const ring=hero.querySelector('.nx-ring');ring.setAttribute('aria-label',done+' de '+total+' concluídas hoje');
 requestAnimationFrame(()=>ring.style.setProperty('--p',percent));
}
/* ---- animações ---- */
const calm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
function burst(x,y,count,spread){
 const colors=['#60a5fa','#a78bfa','#34d399','#fbbf24','#f472b6'];
 for(let i=0;i<count;i++){
  const dot=node('i','nx-dot');dot.style.cssText='left:'+x+'px;top:'+y+'px;background:'+colors[i%colors.length];document.body.append(dot);
  const angle=Math.PI*2*i/count+Math.random()*.6,far=spread*(.5+Math.random()*.7);
  dot.animate([{transform:'translate(-50%,-50%) scale(1)',opacity:1},{transform:'translate('+(Math.cos(angle)*far-4)+'px,'+(Math.sin(angle)*far-4)+'px) scale(0)',opacity:0}],{duration:520+Math.random()*260,easing:'cubic-bezier(.15,.7,.3,1)'}).onfinish=()=>dot.remove();
 }
}
/* Ao concluir: o app redesenha na hora; uma cópia do cartão se despede por cima. */
document.addEventListener('change',event=>{
 const check=event.target;
 if(!(check instanceof HTMLInputElement)||!check.classList.contains('small-check')||!check.checked||window.NEXO_READ_ONLY)return;
 navigator.vibrate?.(14);
 if(calm())return;
 const box=check.getBoundingClientRect(),row=check.closest('.task-row,.calendar-agenda-item,.nexo-plan-card');
 burst(box.x+box.width/2,box.y+box.height/2,14,44);
 if(row){
  const r=row.getBoundingClientRect(),ghost=node('div','nx-ghost');
  ghost.style.cssText='left:'+r.x+'px;top:'+r.y+'px;width:'+r.width+'px;height:'+r.height+'px';
  ghost.append(node('span','nx-ghost-check','✓'),node('span','nx-ghost-title',row.querySelector('.task-title-button,.calendar-agenda-title,strong,button')?.textContent||''));
  document.body.append(ghost);
  ghost.animate([{transform:'none',opacity:1},{transform:'scale(1.02)',opacity:1,offset:.25},{transform:'scale(1.02)',opacity:1,offset:.55},{transform:'translateX(110%) rotate(2deg)',opacity:0}],{duration:850,easing:'cubic-bezier(.4,0,.2,1)'}).onfinish=()=>ghost.remove();
 }
 const app=window.NexoTest,today=day(new Date());
 const open=app.state.tasks.filter(t=>!t.excluido_em&&t.status!=='concluida'&&t.prazo&&String(t.prazo).slice(0,10)<=today);
 /* Era a última de hoje? */
 if(app.ui.page==='today'&&open.length===1)setTimeout(()=>{for(let i=0;i<4;i++)setTimeout(()=>burst(innerWidth*(.2+.2*i),innerHeight*(.25+(i%2)*.12),22,110),i*140);},350);
},true);
/* ---- listas: subtítulos, inicial do projeto e barra de progresso ---- */
function lists(){
 const app=window.NexoTest,content=document.getElementById('content');
 if(!app||!content)return;
 document.body.dataset.nx=app.ui.page.split(':')[0];
 const page=app.ui.page,kind=document.body.dataset.nx,heading=content.querySelector('.page-heading');
 if(['lists','special','special-group'].includes(kind)&&heading&&!content.querySelector(':scope>.nx-title')){
  const h1=heading.querySelector('h1')?.textContent||'',title=node('header','nx-title');
  title.append(node('span','',kind==='lists'?'Seu espaço':page==='special'?'Organização':'Minhas listas'),node('h2','',h1),
   node('p','',kind==='lists'?'Suas listas e projetos num só lugar.':page==='special'?'Compras, metas e rotinas.':'Adicione e acompanhe seus itens.'));
  content.prepend(title);
 }
 for(const row of content.querySelectorAll('.nexo-lists-row:not([data-kind])')){
  const name=row.querySelector('.nexo-lists-name'),dot=row.querySelector('.nexo-project-dot');
  if(!name||name.querySelector('small'))continue;
  if(dot)dot.textContent=name.textContent.trim().charAt(0).toUpperCase();
  const open=Number(row.querySelector('.nexo-lists-count')?.textContent)||0;
  name.append(node('small','',!open?'Nada em aberto':open+(open===1?' tarefa em aberto':' tarefas em aberto')));
 }
 const total=content.querySelector('.special-total');
 if(!total||!app.ui.page.startsWith('special:'))return;
 const items=(app.state.extras?.itens||[]).filter(i=>String(i.lista_id)===app.ui.page.slice(8)&&!i.excluido_em);
 const number=v=>Number(v)||0,marked=i=>i.marcado===true||String(i.marcado)==='true';
 const target=items.reduce((sum,i)=>sum+number(i.valor_alvo),0);
 let percent,text;
 if(target){const now=items.reduce((sum,i)=>sum+number(i.valor_atual),0);percent=Math.min(100,Math.round(now/target*100));text=percent+'% da meta';}
 else if(items.some(i=>number(i.preco)||marked(i))){const done=items.filter(marked).length;percent=Math.round(done/items.length*100);text=done+' de '+items.length+' comprados';}
 else return;
 let bar=total.querySelector('.nx-progress');
 if(bar?.dataset.text===text)return;
 if(!bar){bar=node('div','nx-progress');const track=node('div','nx-progress-track');track.append(node('i'));bar.append(track,node('small'));total.append(bar);}
 bar.dataset.text=text;bar.querySelector('small').textContent=text;bar.querySelector('i').style.width=percent+'%';
}
const more=document.getElementById('sidebar-more-details');if(more)more.open=true;
document.getElementById('menu-toggle')?.addEventListener('click',()=>{if(more)more.open=true;});
/* Entrada suave só quando se troca de tela (não a cada sincronização). */
let page='',timer=0;
function transition(){
 const now=window.NexoTest?.ui.page||'',content=document.getElementById('content');
 if(now===page)return;page=now;
 content.classList.remove('nx-enter');void content.offsetWidth;content.classList.add('nx-enter');
 clearTimeout(timer);timer=setTimeout(()=>content.classList.remove('nx-enter'),700);
}
let waiting=false;
new MutationObserver(()=>{if(waiting)return;waiting=true;requestAnimationFrame(()=>{waiting=false;paint();lists();transition();});}).observe(document.getElementById('content'),{childList:true,subtree:true});
paint();lists();transition();
/* ---- marcador: o dedo pode errar por até 12 px ---- */
document.addEventListener('click',event=>{
 if(!event.isTrusted||event.target instanceof HTMLInputElement)return;
 const row=event.target.closest?.('.task-row,.special-item,.nexo-plan-card,.board-card');
 const check=row?.querySelector('input[type=checkbox]');
 if(!check)return;
 const r=check.getBoundingClientRect(),x=event.clientX,y=event.clientY;
 if(x<r.left-12||x>r.right+12||y<r.top-12||y>r.bottom+12)return;
 event.preventDefault();event.stopPropagation();check.click();
},true);
/* ---- botão voltar do celular ---- */
/* Há sempre um passo "de guarda": voltar fecha o que está aberto, depois vai para Hoje, e só então sai. */
/* ---- lista de escolha própria no lugar da lista padrão do Android ---- */
function pick(select){
 if(document.querySelector('.nx-pick'))return;
 const options=[...select.options].filter(o=>!o.hidden);
 if(!options.length)return;
 const projects=window.NexoTest?.state.projects||[],project=o=>projects.find(p=>String(p.id)===o.value);
 const isProjects=options.some(project);
 const title=isProjects?'Projeto':select.getAttribute('aria-label')||select.labels?.[0]?.childNodes[0]?.textContent?.trim()||'Escolha uma opção';
 const box=node('dialog','nx-pick'),head=node('header'),list=node('div','nx-pick-list');
 box.setAttribute('aria-label',title);
 const close=node('button','nx-pick-close','✕');close.type='button';close.setAttribute('aria-label','Fechar');close.onclick=()=>box.close();
 head.append(node('strong','',title),close);box.append(head);
 const plain=t=>t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(options.length>7){
  const search=node('input','nx-pick-search');search.type='search';search.placeholder='Buscar…';
  search.oninput=()=>{for(const row of list.children)row.hidden=!plain(row.textContent).includes(plain(search.value));};
  box.append(search);
 }
 for(const option of options){
  const row=node('button','nx-pick-row'),chosen=option.value===select.value;row.type='button';row.disabled=option.disabled;
  row.setAttribute('aria-pressed',String(chosen));
  if(isProjects){
   const info=project(option),mark=node('span','nx-pick-mark',info?option.textContent.trim().charAt(0).toUpperCase():'–');
   mark.style.setProperty('--c',info?.cor||'#64748b');row.append(mark);
  }
  row.append(node('span','nx-pick-name',option.textContent),node('span','nx-pick-check',chosen?'✓':''));
  row.onclick=()=>{box.close();if(select.value===option.value)return;select.value=option.value;
   select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}));};
  list.append(row);
 }
 box.append(list);
 box.addEventListener('keydown',e=>e.stopPropagation());
 box.addEventListener('click',e=>{e.stopPropagation();if(e.target===box)box.close();});
 box.addEventListener('close',()=>box.remove());
 /* dentro da janela aberta, para ela não achar que o toque foi fora */
 document.body.append(box);box.showModal();close.focus();
 list.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'center'});
}
/* Horário: mesmo relógio redondo do Android, que cortava o botão de confirmar em telas com letra grande. */
function pickTime(input){
 if(document.querySelector('.nx-pick'))return;
 const two=n=>String(n).padStart(2,'0');
 let [h,m]=(input.value||'').split(':').map(Number),mode='h';
 if(!input.value){const now=new Date();h=now.getHours();m=now.getMinutes();}
 const box=node('dialog','nx-pick nx-time'),head=node('header','nx-time-head'),foot=node('footer');
 box.setAttribute('aria-label','Horário');
 const btn=(text,cls,fn)=>{const b=node('button',cls,text);b.type='button';b.onclick=fn;return b;};
 const hourTab=btn('','nx-time-part',()=>{mode='h';draw();}),minTab=btn('','nx-time-part',()=>{mode='m';draw();});
 head.append(hourTab,node('span','',':'),minTab);
 const NS='http://www.w3.org/2000/svg';
 const shape=(name,attrs,text)=>{const e=document.createElementNS(NS,name);for(const k in attrs)e.setAttribute(k,attrs[k]);if(text!==undefined)e.textContent=text;return e;};
 const dial=shape('svg',{viewBox:'0 0 300 300',class:'nx-dial',role:'slider',tabindex:'0'});
 const at=(angle,r)=>[150+r*Math.sin(angle*Math.PI/180),150-r*Math.cos(angle*Math.PI/180)];
 function draw(){
  hourTab.textContent=two(h);minTab.textContent=two(m);
  hourTab.setAttribute('aria-pressed',String(mode==='h'));minTab.setAttribute('aria-pressed',String(mode==='m'));
  dial.setAttribute('aria-label',mode==='h'?'Hora':'Minutos');dial.setAttribute('aria-valuenow',mode==='h'?h:m);
  const inner=mode==='h'&&(h===0||h>12),angle=mode==='h'?(h%12)*30:m*6,radius=inner?84:124;
  const [x,y]=at(angle,radius);
  dial.replaceChildren(shape('circle',{cx:150,cy:150,r:149,class:'nx-dial-face'}),shape('line',{x1:150,y1:150,x2:x,y2:y,class:'nx-dial-hand'}),
   shape('circle',{cx:150,cy:150,r:5,class:'nx-dial-dot'}),shape('circle',{cx:x,cy:y,r:21,class:'nx-dial-dot'}));
  const label=(text,a,r,chosen,small)=>{const [lx,ly]=at(a,r);dial.append(shape('text',{x:lx,y:ly,class:(chosen?'on ':'')+(small?'small':'')},text));};
  for(let i=0;i<12;i++){
   if(mode==='h'){label(String(i||12),i*30,124,h===(i||12));label(two(i?i+12:0),i*30,84,h===(i?i+12:0),true);}
   else label(two(i*5),i*30,124,m===i*5);
  }
 }
 function point(e){
  const r=dial.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
  const angle=(Math.atan2(x,-y)*180/Math.PI+360)%360;
  if(mode==='m'){m=Math.round(angle/6)%60;draw();return;}
  const i=Math.round(angle/30)%12;
  h=Math.hypot(x,y)*300/r.width<104?(i?i+12:0):(i||12);draw();
 }
 let dragging=false;
 dial.addEventListener('pointerdown',e=>{dragging=true;dial.setPointerCapture?.(e.pointerId);point(e);e.preventDefault();});
 dial.addEventListener('pointermove',e=>{if(dragging)point(e);});
 /* Escolhida a hora, o relógio passa para os minutos, como no Android. */
 dial.addEventListener('pointerup',()=>{if(!dragging)return;dragging=false;if(mode==='h'){mode='m';draw();}});
 dial.addEventListener('pointercancel',()=>{dragging=false;});
 dial.addEventListener('keydown',e=>{const d=['ArrowUp','ArrowRight'].includes(e.key)?1:['ArrowDown','ArrowLeft'].includes(e.key)?-1:0;if(!d)return;e.preventDefault();if(mode==='h')h=(h+d+24)%24;else m=(m+d+60)%60;draw();});
 const set=value=>{box.close();if(input.value===value)return;input.value=value;
  input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));};
 foot.append(btn('Limpar','nx-time-act',()=>set('')),btn('Cancelar','nx-time-act',()=>box.close()),btn('Definir','nx-time-act ok',()=>set(two(h)+':'+two(m))));
 box.append(head,dial,foot);
 box.addEventListener('keydown',e=>e.stopPropagation());
 box.addEventListener('click',e=>{e.stopPropagation();if(e.target===box)box.close();});
 box.addEventListener('close',()=>box.remove());
 draw();document.body.append(box);box.showModal();dial.focus({preventScroll:true});
}
const isTime=x=>x?.tagName==='INPUT'&&x.type==='time';
const nativeShow=HTMLInputElement.prototype.showPicker;
HTMLInputElement.prototype.showPicker=function(){if(isTime(this))return pickTime(this);return nativeShow?.call(this);};
const open=x=>isTime(x)?pickTime(x):pick(x);
const choosable=e=>{const s=e.target.closest?.('select,input[type=time]');return s&&!s.multiple&&!s.disabled&&!s.readOnly&&!s.closest('.nx-pick')?s:null;};
let touch=null;
document.addEventListener('touchstart',e=>{const t=e.touches[0];touch={x:t.clientX,y:t.clientY};},{capture:true,passive:true});
document.addEventListener('touchend',e=>{const s=choosable(e);if(!s||!touch)return;const t=e.changedTouches[0];
 if(Math.hypot(t.clientX-touch.x,t.clientY-touch.y)>10)return;e.preventDefault();open(s);},{capture:true,passive:false});
for(const type of ['mousedown','click'])document.addEventListener(type,e=>{const s=choosable(e);if(!s)return;e.preventDefault();if(type==='click')open(s);},true);
const arm=()=>{if(!history.state?.nx)history.pushState({nx:1},'');};
document.addEventListener('click',arm,true);
addEventListener('popstate',()=>{
 const picker=document.querySelector('.nx-pick');
 if(picker){picker.close();arm();return;}
 const layer=document.getElementById('modal-layer'),side=document.getElementById('sidebar'),app=window.NexoTest;
 if((layer&&!layer.classList.contains('hidden'))||side?.classList.contains('open')){
  (document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  arm();
 }else if(app&&app.ui.page!=='today'){app.navigate('today');arm();}
 else history.back();
});
arm();
})();
