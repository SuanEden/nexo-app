/* Nexo PWA · etapa 2: lê a planilha pela Google Sheets API. Nada é gravado. */
(() => {
'use strict';
const CLIENT_ID='532019630129-3ud7ko8kn79v9hg2t49du0e6glb1illl.apps.googleusercontent.com';
const TRIAL=document.documentElement.dataset.nexoMode==='teste';
const SCOPE='https://www.googleapis.com/auth/spreadsheets'+(TRIAL?'':'.readonly');
const SHEET_KEY=TRIAL?'nexo.pwa.teste.sheet':'nexo.teste.sheet',TOKEN_KEY=TRIAL?'nexo.pwa.teste.token':'nexo.pwa.token';
const API='https://sheets.googleapis.com/v4/spreadsheets/';
const READ_ONLY='Este app novo ainda só lê. Para alterar, use o app atual.';
const $=id=>document.getElementById(id);
/* suaneden.github.io é compartilhado por outros sites: o acesso fica só nesta aba. */
const store=(area,key,value)=>{try{if(value===undefined)return area.getItem(key);area.setItem(key,value);}catch(e){}return null;};
const sheetId=value=>(/\/d\/([A-Za-z0-9_-]{20,})/.exec(value)||/^([A-Za-z0-9_-]{20,})$/.exec(String(value).trim())||[])[1]||'';
let token='',sheet='';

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
 if(!token)throw new Error('Sua entrada venceu. Feche o app e abra de novo.');
 const response=await fetch(API+sheet+path,{headers:{Authorization:'Bearer '+token},cache:'no-store'});
 if(response.status===401){store(sessionStorage,TOKEN_KEY,'');token='';throw new Error('Sua entrada venceu. Feche o app e abra de novo.');}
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
if(!TRIAL)window.NEXO_READ_ONLY=READ_ONLY;

/* Na versão de teste, quem responde são as próprias regras do app atual (Code.gs). */
async function serve(){
 const source=await (await fetch('server.gs.js',{cache:'no-cache'})).text();
 const engine=window.NexoGas.create({source,sheetId:sheet,token:()=>token,storage:localStorage,prefix:'nexo.pwa.teste.',fetch:(...a)=>window.fetch(...a)});
 const run=(success,failure)=>({withSuccessHandler:f=>run(f,failure),withFailureHandler:f=>run(success,f),nexoCall(method,payload){engine.call(method,payload).then(success,failure);}});
 window.google.script={run:run(()=>{},()=>{})};
}
async function start(){
 if(TRIAL){try{await serve();}catch(e){say('Não foi possível abrir a versão de teste. Recarregue a página.');return;}}
 $('pwa-login').remove();
 const app=document.createElement('script');app.src='app.js';document.body.append(app);
}
const say=text=>{$('pwa-status').textContent=text;};
function ready(){
 /* A versão principal reaproveita a planilha do teste de conexão; aceita também #planilha=ID. */
 const linked=/^#planilha=([A-Za-z0-9_-]{20,})$/.exec(location.hash);
 if(linked){store(localStorage,SHEET_KEY,linked[1]);history.replaceState(null,'',location.pathname);}
 sheet=sheetId(store(localStorage,SHEET_KEY)||'');
 $('pwa-sheet-row').hidden=!!sheet;
 const saved=(()=>{try{return JSON.parse(store(sessionStorage,TOKEN_KEY)||'null');}catch(e){return null;}})();
 if(sheet&&saved&&saved.until>Date.now()){token=saved.token;start();return;}
 $('pwa-enter').onclick=()=>{
  const id=sheet||sheetId($('pwa-sheet').value);
  if(!id){say(TRIAL?'Cole o link da CÓPIA da planilha.':'Cole o link da planilha do Nexo.');return;}
  if(TRIAL&&id===sheetId(store(localStorage,'nexo.teste.sheet')||'')){say('Esse é o link da planilha verdadeira. Faça uma cópia e cole o link dela.');return;}
  if(!window.google?.accounts?.oauth2){say('O Google ainda está carregando. Toque de novo.');return;}
  say('Entrando…');
  google.accounts.oauth2.initTokenClient({client_id:CLIENT_ID,scope:SCOPE,
   callback:answer=>{
    if(!answer.access_token||(google.accounts.oauth2.hasGrantedAllScopes&&!google.accounts.oauth2.hasGrantedAllScopes(answer,SCOPE))){say('Marque a permissão das planilhas e tente de novo.');return;}
    sheet=id;token=answer.access_token;
    store(localStorage,SHEET_KEY,id);
    store(sessionStorage,TOKEN_KEY,JSON.stringify({token,until:Date.now()+(Number(answer.expires_in||3600)-60)*1000}));
    start();
   },
   error_callback:()=>say('A janela de entrada foi fechada ou bloqueada.')}).requestAccessToken();
 };
}
ready();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
