/* Nexo PWA · etapa 2: lê a planilha pela Google Sheets API. Nada é gravado. */
(() => {
'use strict';
const CLIENT_ID='532019630129-3ud7ko8kn79v9hg2t49du0e6glb1illl.apps.googleusercontent.com';
const MODE=document.documentElement.dataset.nexoMode||'',WRITES=!!MODE;
const SCOPE='https://www.googleapis.com/auth/spreadsheets'+(WRITES?'':'.readonly');
const AGENDA_SCOPE='https://www.googleapis.com/auth/calendar.app.created';
const SHEET_KEY='nexo.teste.sheet',TOKEN_KEY=MODE==='teste'?'nexo.pwa.teste.token':WRITES?'nexo.pwa.rw2.token':'nexo.pwa.token';
const API='https://sheets.googleapis.com/v4/spreadsheets/';
const READ_ONLY='Este app novo ainda só lê. Para alterar, use o app atual.';
const $=id=>document.getElementById(id);
/* A entrada (vale cerca de 1 hora) fica guardada neste celular, para não pedir de novo a cada abertura.
   suaneden.github.io é compartilhado com outros sites da mesma conta: eles também conseguiriam lê-la. */
const KNOWN_KEY=TOKEN_KEY+'.conhecido';
const store=(area,key,value)=>{try{if(value===undefined)return area.getItem(key);area.setItem(key,value);}catch(e){}return null;};
const sheetId=value=>(/\/d\/([A-Za-z0-9_-]{20,})/.exec(value)||/^([A-Za-z0-9_-]{20,})$/.exec(String(value).trim())||[])[1]||'';
let token='',sheet='',agendaOk=false,warned=false;
function note(text,link){
 $('pwa-note')?.remove();
 const box=document.createElement(link?'a':'div');box.id='pwa-note';box.textContent=text;box.setAttribute('role','status');
 if(link){box.href=link;box.target='_blank';box.rel='noopener';}
 /* Aviso pequeno, na letra do app, acima do menu de baixo. */
 box.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:calc(92px + env(safe-area-inset-bottom));z-index:2147483000;width:max-content;max-width:calc(100% - 32px);padding:10px 18px;border-radius:999px;background:#1f2937;color:#e6edf3;border:1px solid #374151;font:500 13px/1.4 Inter,Roboto,Arial,sans-serif;text-align:center;box-shadow:0 10px 30px #0007';
 box.onclick=()=>box.remove();document.body.append(box);setTimeout(()=>box.remove(),link||text.includes('@')?15000:3000);
}

/* Os valores vêm crus (números de série para datas), como o Apps Script os enxerga. */
const serial=n=>new Date(Math.round((n-25569)*86400000));
const DAY_FIELDS=['prazo','meu_dia_data','vencimento','inicio','fim','data'];
function cell(field,value){
 if(field==='hora'){
  if(typeof value==='number'){const m=Math.round((value%1)*1440);return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');}
  return String(value??'').replace(/^'/,'');
 }
 if(typeof value==='number'){
  if(DAY_FIELDS.includes(field))return serial(value).toISOString().slice(0,10);
  /* Carimbos em horário de Brasília. */
  if(/_em$|^inicio_planejado$/.test(field))return new Date(serial(value).getTime()+3*3600000).toISOString();
 }
 return value??'';
}
function records(values){
 const [head=[],...all]=values||[];
 const columns=head.map((field,index)=>({field:String(field).trim(),index})).filter(x=>x.field);
 return all.map(row=>Object.fromEntries(columns.map(x=>[x.field,cell(x.field,row[x.index])]))).filter(x=>String(x.id||'').trim());
}
async function get(path){
 if(!token)throw new Error('Sua entrada venceu. Toque em "Entrar de novo".');
 const response=await fetch(API+sheet+path,{headers:{Authorization:'Bearer '+token},cache:'no-store'});
 if(response.status===401){store(localStorage,TOKEN_KEY,'');token='';throw new Error('Sua entrada venceu. Toque em "Entrar de novo".');}
 if(!response.ok)throw new Error(response.status===403?'A conta escolhida não tem acesso à planilha.':'O Google respondeu com erro '+response.status+'.');
 return response.json();
}
async function tabs(...names){
 const meta=await get('?fields=sheets.properties.title');
 const present=new Set(meta.sheets.map(x=>x.properties.title)),wanted=names.filter(n=>present.has(n));
 const out=Object.fromEntries(names.map(n=>[n,[]]));
 if(!wanted.length)return out;
 const data=await get('/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&'+wanted.map(n=>'ranges='+encodeURIComponent(n)).join('&'));
 data.valueRanges.forEach((range,i)=>{out[wanted[i]]=records(range.values);});
 return out;
}
const yes=v=>v===true||String(v).toLowerCase()==='true';
const active=x=>!x.excluido_em&&!yes(x.arquivado);
const ids=list=>new Set(list.map(x=>String(x.id)));

const READS={
 async getBootstrap(){
  const t=await tabs('Projetos','Tarefas','Subtarefas','KanbanQuadros');
  if(!t.Projetos||!t.Tarefas)throw new Error('Esta planilha não é a do Nexo.');
  const tasks=t.Tarefas.filter(active),open=ids(tasks);
  return {version:document.documentElement.dataset.appVersion,generatedAt:new Date().toISOString(),projects:t.Projetos.filter(active),tasks,steps:t.Subtarefas.filter(s=>active(s)&&open.has(String(s.tarefa_id))),kanbanBoards:t.KanbanQuadros};
 },
 async getOrganizador(){
  const t=await tabs('ListasEspeciais','ItensEspeciais','RegistrosRotina');
  const listas=t.ListasEspeciais.filter(active),lists=ids(listas);
  const itens=t.ItensEspeciais.filter(x=>active(x)&&lists.has(String(x.lista_id))),items=ids(itens);
  return {listas,itens,registros:t.RegistrosRotina.filter(x=>items.has(String(x.item_id)))};
 },
 async getTrash(){
  const t=await tabs('Projetos','Tarefas','Subtarefas','ListasEspeciais','ItensEspeciais'),gone=x=>!!x.excluido_em;
  return {projects:t.Projetos.filter(x=>yes(x.arquivado)),tasks:t.Tarefas.filter(gone),steps:t.Subtarefas.filter(gone),lists:t.ListasEspeciais.filter(gone),items:t.ItensEspeciais.filter(gone)};
 },
 async getProjectWorkspace(projectId){
  const t=await tabs('Projetos','Tarefas','MarcosProjeto','DependenciasTarefa','ReferenciasProjeto','AtividadesProjeto'),mine=x=>String(x.projeto_id)===String(projectId);
  const project=t.Projetos.find(x=>String(x.id)===String(projectId))||{id:projectId,nome:''};
  const tasks=t.Tarefas.filter(x=>active(x)&&mine(x)),open=ids(tasks),newest=(a,b)=>String(b.criado_em).localeCompare(String(a.criado_em));
  return {project:{id:project.id,nome:project.nome},
   milestones:t.MarcosProjeto.filter(x=>active(x)&&mine(x)).sort((a,b)=>(Number(a.ordem)||0)-(Number(b.ordem)||0)),
   dependencies:t.DependenciasTarefa.filter(x=>active(x)&&mine(x)&&open.has(String(x.tarefa_id))&&open.has(String(x.depende_de_id))),
   references:t.ReferenciasProjeto.filter(x=>active(x)&&mine(x)).sort(newest),
   activity:t.AtividadesProjeto.filter(x=>!x.excluido_em&&mine(x)).sort(newest).slice(0,30),
   tasks:tasks.map(x=>({id:x.id,titulo:x.titulo,status:x.status,responsavel:x.responsavel||''}))};
 },
 async getProjectTemplates(){return (await tabs('ModelosProjeto')).ModelosProjeto.filter(active);},
 /* Guardados fora da planilha (no Apps Script): ficam vazios aqui. */
 async getTaskTemplates(){return [];},
 async getReminderSettings(){return {email:false,scheduled:false};},
 async getFocusSummary(){const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'}).format(new Date());return {days:[],total_seconds:0,today,active:null};}
};
function runner(success,failure){return {
 withSuccessHandler:f=>runner(f,failure),
 withFailureHandler:f=>runner(success,f),
 nexoCall(method,payload){Promise.resolve().then(()=>{if(!READS[method])throw new Error(READ_ONLY);return READS[method](payload);}).then(success,failure);}
};}
window.google=window.google||{};
window.google.script={run:runner(()=>{},()=>{})};
if(!WRITES)window.NEXO_READ_ONLY=READ_ONLY;

/* Quando o app grava, quem responde são as próprias regras do app atual (Code.gs). */
async function serve(){
 const source=await (await fetch('server.gs.js',{cache:'no-cache'})).text();
 const engine=window.NexoGas.create({source,sheetId:sheet,token:()=>token,storage:localStorage,prefix:MODE==='teste'?'nexo.pwa.teste.':'nexo.pwa.',fetch:(...a)=>window.fetch(...a)});
 const agenda=window.NexoAgenda&&window.NexoAgenda.create({token:()=>token,storage:localStorage,fetch:(...a)=>window.fetch(...a)});
 function reminders(data){
  if(!agenda||!agendaOk){if(!warned&&data.tasks.some(t=>t.lembrete!==''&&t.hora)){warned=true;note('Lembretes na Agenda desligados: feche o app, entre de novo e marque a permissão da Agenda.');}return;}
  agenda.sync(data.tasks).then(r=>{if(r.changed)note('Google Agenda atualizada ('+r.changed+')'+(r.account?' na conta '+r.account:'')+'.');}).catch(e=>{
   if(warned)return;warned=true;
   if(e.message==='DESATIVADA')note('Toque aqui para ativar a Google Calendar API. Depois feche e abra o app.','https://console.cloud.google.com/apis/library/calendar-json.googleapis.com?project=532019630129');
   else note('Não foi possível atualizar a Agenda. '+e.message);
  });
 }
 const run=(success,failure)=>({withSuccessHandler:f=>run(f,failure),withFailureHandler:f=>run(success,f),nexoCall(method,payload){engine.call(method,payload).then(data=>{success(data);if(method==='getBootstrap')reminders(data);},e=>{expired(e);failure(e);});}});
 window.google.script={run:run(()=>{},()=>{})};
}
/* A entrada do Google dura cerca de 1 hora: um toque renova, sem fechar o app. */
let until=0;
function renewBar(){
 if($('pwa-renew')||!window.google?.accounts?.oauth2)return;
 const bar=document.createElement('button');bar.id='pwa-renew';bar.type='button';bar.textContent='Sua entrada venceu · Entrar de novo';
 bar.style.cssText='position:fixed;left:12px;right:12px;top:calc(8px + env(safe-area-inset-top));z-index:2147483001;min-height:52px;border:0;border-radius:14px;background:#2563eb;color:#fff;font:600 15px system-ui,sans-serif;box-shadow:0 10px 30px #0008';
 bar.onclick=()=>google.accounts.oauth2.initTokenClient({client_id:CLIENT_ID,scope:MODE==='grava'?SCOPE+' '+AGENDA_SCOPE:SCOPE,prompt:'',
  callback:answer=>{
   if(!answer.access_token)return;
   token=answer.access_token;until=Date.now()+(Number(answer.expires_in||3600)-60)*1000;
   store(localStorage,TOKEN_KEY,JSON.stringify({token,agenda:agendaOk,until}));
   bar.remove();$('nexo-sync-action')?.click();
  },
  error_callback:()=>note('A janela de entrada foi fechada ou bloqueada.')}).requestAccessToken();
 document.body.append(bar);
}
const expired=e=>{if(/entrada venceu/i.test(e?.message||''))renewBar();};
if(WRITES)setInterval(()=>{if(until&&Date.now()>until)renewBar();},20000);
async function start(){
 if(WRITES){try{await serve();}catch(e){say('Não foi possível abrir o app. Recarregue a página.');return;}}
 $('pwa-login').remove();
 window.NexoSplash?.();
 const app=document.createElement('script');app.src='app.js';
 app.onload=()=>{const extra=document.createElement('script');extra.src='enhance.js';document.body.append(extra);};
 document.body.append(app);
}
const say=text=>{$('pwa-status').textContent=text;};
function ready(){
 /* A versão principal reaproveita a planilha do teste de conexão; aceita também #planilha=ID. */
 const linked=/^#planilha=([A-Za-z0-9_-]{20,})$/.exec(location.hash);
 if(linked){store(localStorage,SHEET_KEY,linked[1]);history.replaceState(null,'',location.pathname);}
 sheet=sheetId(store(localStorage,SHEET_KEY)||'');
 $('pwa-sheet-row').hidden=!!sheet;
 const saved=(()=>{try{return JSON.parse(store(localStorage,TOKEN_KEY)||'null');}catch(e){return null;}})();
 if(sheet&&saved&&saved.until>Date.now()){token=saved.token;until=saved.until;agendaOk=!!saved.agenda;start();return;}
 /* Quem já autorizou não precisa escolher conta nem aceitar de novo: a janela do Google abre e fecha sozinha. */
 const known=!!sheet&&store(localStorage,KNOWN_KEY)==='1';
 if(known){$('pwa-enter').textContent='Continuar';$('pwa-other').hidden=false;}
 const enter=prompt=>{
  const id=sheet||sheetId($('pwa-sheet').value);
  if(!id){say('Cole o link da planilha do Nexo.');return;}
  if(!window.google?.accounts?.oauth2){say('O Google ainda está carregando. Toque de novo.');return;}
  say('Entrando…');
  google.accounts.oauth2.initTokenClient({client_id:CLIENT_ID,scope:MODE==='grava'?SCOPE+' '+AGENDA_SCOPE:SCOPE,...(prompt===undefined?{}:{prompt}),
   callback:answer=>{
    if(!answer.access_token||(google.accounts.oauth2.hasGrantedAllScopes&&!google.accounts.oauth2.hasGrantedAllScopes(answer,SCOPE))){say('Marque a permissão das planilhas e tente de novo.');return;}
    sheet=id;token=answer.access_token;
    agendaOk=MODE==='grava'&&(!google.accounts.oauth2.hasGrantedAllScopes||google.accounts.oauth2.hasGrantedAllScopes(answer,AGENDA_SCOPE));
    store(localStorage,SHEET_KEY,id);store(localStorage,KNOWN_KEY,'1');
    until=Date.now()+(Number(answer.expires_in||3600)-60)*1000;
    store(localStorage,TOKEN_KEY,JSON.stringify({token,agenda:agendaOk,until}));
    start();
   },
   error_callback:()=>say('A janela de entrada foi fechada ou bloqueada.')}).requestAccessToken();
 };
 $('pwa-enter').onclick=()=>enter(known?'':undefined);
 $('pwa-other').onclick=()=>enter('select_account');
}
ready();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
