/* Lembretes na Google Agenda: uma agenda própria ("Nexo Listas"), criada pelo app.
   Tarefa em aberto com data, hora e lembrete vira um evento com aviso no celular. */
(function(global){
'use strict';
const API='https://www.googleapis.com/calendar/v3/calendars';
const MINUTES=['0','5','15','30','60'];
const eventId=id=>'ne'+Array.from(new TextEncoder().encode(String(id)),b=>b.toString(16).padStart(2,'0')).join('');
function wanted(tasks,now){
 const list=new Map();
 for(const t of tasks){
  const hora=String(t.hora||'').replace(/^'/,''),lembrete=String(t.lembrete??'').trim(),prazo=String(t.prazo||'');
  if(t.status==='concluida'||t.excluido_em||!/^\d{4}-\d{2}-\d{2}$/.test(prazo)||!/^\d{2}:\d{2}$/.test(hora)||!MINUTES.includes(lembrete))continue;
  const start=new Date(prazo+'T'+hora+':00-03:00');
  if(start.getTime()<=now)continue;
  const all=[...new Set([lembrete,...String(t.lembretes_extra??'').split('|')])].filter(x=>MINUTES.includes(x));
  list.set(eventId(t.id),{id:eventId(t.id),status:'confirmed',summary:String(t.titulo||'Tarefa'),
   start:{dateTime:start.toISOString(),timeZone:'America/Sao_Paulo'},end:{dateTime:new Date(start.getTime()+15*60000).toISOString(),timeZone:'America/Sao_Paulo'},
   reminders:{useDefault:false,overrides:all.map(x=>({method:'popup',minutes:Number(x)}))}});
 }
 return list;
}
const minutesOf=e=>(e.reminders?.overrides||[]).map(o=>o.minutes).sort((x,y)=>x-y).join();
const same=(a,b)=>a.summary===b.summary&&Date.parse(a.start?.dateTime)===Date.parse(b.start.dateTime)&&minutesOf(a)===minutesOf(b);

function create({token,storage,fetch,now=()=>Date.now()}){
 const KEY='nexo.pwa.agenda';
 async function http(path,method='GET',body){
  const response=await fetch(API+path,{method,cache:'no-store',headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
  if(response.ok)return response.status===204?{}:response.json();
  const detail=JSON.stringify(await response.json().catch(()=>({})));
  const error=new Error(/SERVICE_DISABLED|accessNotConfigured|has not been used|is disabled/.test(detail)?'DESATIVADA':'A Agenda respondeu com erro '+response.status+'.');
  error.status=response.status;throw error;
 }
 async function sync(tasks,retry=true){
  const desired=wanted(tasks,now());
  let calendar=storage.getItem(KEY);
  if(!calendar){
   if(!desired.size)return {changed:0};
   calendar=(await http('','POST',{summary:'Nexo Listas',timeZone:'America/Sao_Paulo'})).id;storage.setItem(KEY,calendar);storage.setItem(KEY+'.nome','Nexo Listas');
  }
  // agenda criada com o nome antigo: renomeia uma vez; se falhar, os lembretes seguem normais
  if(storage.getItem(KEY+'.nome')!=='Nexo Listas'){try{await http('/'+encodeURIComponent(calendar),'PATCH',{summary:'Nexo Listas'});storage.setItem(KEY+'.nome','Nexo Listas');}catch(e){}}
  const base='/'+encodeURIComponent(calendar)+'/events';
  let current;
  try{current=(await http(base+'?maxResults=2500&singleEvents=true&timeMin='+encodeURIComponent(new Date(now()).toISOString()))).items||[];}
  catch(e){if(retry&&(e.status===404||e.status===410)){storage.setItem(KEY,'');return sync(tasks,false);}throw e;}
  const existing=new Map(current.map(x=>[x.id,x]));let changed=0;
  /* O Google informa em cada evento quem o criou: serve para mostrar em qual conta os avisos estão. */
  const remember=event=>{const email=event?.creator?.email;if(email)storage.setItem(KEY+'.conta',email);};
  current.forEach(remember);
  for(const [id,event] of desired){
   const old=existing.get(id);
   if(old&&same(old,event))continue;
   if(old)remember(await http(base+'/'+id,'PUT',event));
   else try{remember(await http(base,'POST',event));}catch(e){if(e.status!==409)throw e;remember(await http(base+'/'+id,'PUT',event));}
   changed++;
  }
  /* Só remove avisos que ainda não começaram; o que já passou fica como histórico. */
  for(const [id,old] of existing)if(!desired.has(id)&&id.startsWith('ne')&&Date.parse(old.start?.dateTime)>now()){await http(base+'/'+id,'DELETE');changed++;}
  return {changed,account:storage.getItem(KEY+'.conta')||''};
 }
 let queue=Promise.resolve();
 return {sync(tasks){const next=queue.then(()=>sync(tasks));queue=next.catch(()=>{});return next;}};
}
global.NexoAgenda={create,wanted,eventId};
if(typeof module!=='undefined')module.exports=global.NexoAgenda;
})(typeof window!=='undefined'?window:globalThis);
