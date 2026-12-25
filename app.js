(() => {
'use strict';
const VERSION='3.4.2';
document.documentElement.dataset.version=VERSION;
let nexoOpeningDismissed=false;
function nexoFinishOpening(immediate=false){
 const overlay=document.getElementById('nexo-opening-overlay');
 if(!overlay||nexoOpeningDismissed)return;
 nexoOpeningDismissed=true;
 // Não atrasa a abertura para exibir uma animação decorativa.
 overlay.remove();
 for(const id of ['shell','mobile-bottom-nav']){
  const node=document.getElementById(id);
  if(node){node.removeAttribute('inert');node.removeAttribute('aria-busy');}
 }
}
const NEXO_STARTUP_HTML=document.getElementById('content')?.innerHTML||'';
const NEXO_REDUCE_MOTION=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $=id=>document.getElementById(id);
const NEXO_WORKSPACE=String(document.documentElement.dataset.workspaceKey||'');
function nexoStoragePrefix(){if(!NEXO_WORKSPACE)throw Error('Sessão não identificada.');return NEXO_WORKSPACE==='owner-v1'?'':'nexo.workspace.'+NEXO_WORKSPACE+'.';}
const suanStorage={
 getItem(key){return localStorage.getItem(nexoStoragePrefix()+key);},
 setItem(key,value){return localStorage.setItem(nexoStoragePrefix()+key,value);},
 removeItem(key){return localStorage.removeItem(nexoStoragePrefix()+key);},
 keys(prefix){const base=nexoStoragePrefix(),found=[];for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(base+prefix))found.push(key.slice(base.length));}return found;}
};
const state={projects:[],tasks:[],steps:[],kanbanBoards:[],loaded:false,extras:{listas:[],itens:[],registros:[]},trash:{projects:[],tasks:[],steps:[],lists:[],items:[]}};
let projectWorkspaceCache={},projectWorkspaceLoading={},projectTemplatesCache=null;
const nexoInitialProject=String(document.documentElement.dataset.initialProject||'');
const NEXO_RELOAD_CONTEXT='nexo.reload.v1.'+NEXO_WORKSPACE;
const NEXO_SAFE_ROUTE=/^(today|all|dashboard|board|calendar|important|planned|completed|trash|diagnostics|projects|special|special-group:(compras|financas|rotinas)|(?:project|special):[A-Za-z0-9_-]{1,100})$/;
let nexoReloadContext=null;
try{
 if(NEXO_WORKSPACE){const stored=sessionStorage.getItem(NEXO_RELOAD_CONTEXT);sessionStorage.removeItem(NEXO_RELOAD_CONTEXT);
  const parsed=stored?JSON.parse(stored):null;if(parsed&&NEXO_SAFE_ROUTE.test(String(parsed.page))&&Date.now()-Number(parsed.at)<600000&&!nexoInitialProject)nexoReloadContext=parsed;}
}catch(e){/* Contexto opcional, nunca uma autorização de acesso. */}
const ui={page:nexoInitialProject?'project:'+nexoInitialProject:nexoReloadContext?.page||'today',search:'',filter:['all','open','done','overdue'].includes(nexoReloadContext?.filter)?nexoReloadContext.filter:'all',sort:['recent','due','title'].includes(nexoReloadContext?.sort)?nexoReloadContext.sort:'recent',mode:'list',busy:false,month:new Date(),mobile:false,loading:false,chip:'',collapsed:new Set(['done']),upDay:''};
const STATUS=[['pendente','A fazer'],['em_andamento','Em andamento'],['concluida','Concluídas']];
const PRIORITIES={1:'Urgente',2:'Alta',3:'Média',4:'Baixa'};
const PRIORITY_SYMBOLS={1:'◆',2:'⚑',3:'▲',4:'—'};
const PALETTE=['#316cc6','#6489cf','#457fab','#5e70c3','#5396c1'];
const PREFERENCES_KEY='nexo.tasks.preferences.v1';
let preferences={theme:'dark',views:{}};
try {const saved=JSON.parse(suanStorage.getItem(PREFERENCES_KEY)||'{}');
 if(saved&&typeof saved==='object') {preferences={theme:saved.theme==='light'?'light':'dark',views:(saved.views&&typeof saved.views==='object')?saved.views:{}};
  /* 3.3: preserva também lembretes (3.2), cor de destaque e tema do sistema ao recarregar. */
  if(saved.reminders&&typeof saved.reminders==='object')preferences.reminders=saved.reminders;
  if(['green','violet','amber'].includes(saved.accent))preferences.accent=saved.accent;
  if(saved.themeSystem===true)preferences.themeSystem=true;}
} catch(e) { /* Navegadores que bloqueiam armazenamento continuam funcionando. */ }
/* Migração de aparência: aplica o novo padrão preto/azul uma vez,
   preservando as alterações manuais posteriores. */
try{
 if(suanStorage.getItem('nexo.tasks.darkminimal.migrated.v1')!=='1'){
  preferences.theme='dark';
  suanStorage.setItem('nexo.tasks.darkminimal.migrated.v1','1');
 }
}catch(e){preferences.theme='dark';}
function savePreferences(){try{suanStorage.setItem(PREFERENCES_KEY,JSON.stringify(preferences));}catch(e){}}
function viewFor(page){return preferences.views[page]==='board'?'board':'list';}
function setView(view){ui.mode=view==='board'?'board':'list';preferences.views[ui.page]=ui.mode;savePreferences();drawTaskView();}
function applyTheme(theme){preferences.theme=theme==='light'?'light':'dark';document.documentElement.dataset.theme=preferences.theme;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',preferences.theme==='dark'?'#0d1117':'#f7f8fa');
 const b=$('theme-toggle');if(b){b.innerHTML=(preferences.theme==='dark'?'<i class="suan-theme-glyph" aria-hidden="true">☀</i> <span>Tema claro</span>':'<i class="suan-theme-glyph" aria-hidden="true">☾</i> <span>Tema escuro</span>');b.setAttribute('aria-label',preferences.theme==='dark'?'Ativar tema claro':'Ativar tema escuro');b.setAttribute('aria-pressed',String(preferences.theme==='dark'));}
 savePreferences();}

const ICONS={
 circle:'<circle cx="12" cy="12" r="9"/>',
 trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/>',
 overview:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
 inbox:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 14h5l2 3h4l2-3h5"/>',
 copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
 share:'<circle cx="18" cy="5" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="18" cy="19" r="2"/><path d="m8 11 8-5M8 13l8 5"/>',
 star:'<path d="m12 2 3 6.3 7 1-5 4.9 1.2 7-6.2-3.3-6.2 3.3L7 14.2 2 9.3l7-1z"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 folder:'<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3z"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 chev:'<path d="m9 18 6-6-6-6"/>',
 dots:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
 list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
 board:'<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>',
 arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
 refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5 9a8 8 0 0 1 14-2l1 5M4 12l1 5a8 8 0 0 0 14-2"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
 mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
 repeat:'<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
 x:'<path d="M6 6l12 12M18 6 6 18"/>',
 chart:'<path d="M3 17l6-6 4 3 8-9"/><path d="M3 21h18"/>',
 tag:'<path d="M20 13l-7 7-10-10V3h7z"/><circle cx="7.5" cy="7.5" r="1"/>',
 download:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3"/>'};
function icon(name,cls=''){return `<svg class="${cls}" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]||ICONS.dots}</svg>`;}
function el(tag,cls='',text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;}
function elt(tag,cls,children=[]){const e=el(tag,cls);children.forEach(c=>e.append(c));return e;}
function button(label,onClick,cls='btn'){const n=el('button',cls);n.type='button';n.innerHTML=label;n.addEventListener('click',onClick);return n;}
function safe(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));}
function fmt(date,withWeek=false){const d=parseDate(date);if(!d)return '';return new Intl.DateTimeFormat('pt-BR',withWeek?{weekday:'short',day:'numeric',month:'short'}:{day:'numeric',month:'short'}).format(d).replace('.','');}
function parseDate(v){const m=String(v||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?new Date(+m[1],+m[2]-1,+m[3]):null;}
function iso(v){const m=String(v||'').match(/^\d{4}-\d{2}-\d{2}/);return m?m[0]:'';}
function nexoLocalDateTime(value){
 const str=String(value||'');if(!str)return '';
 if(/^\d{4}-\d{2}-\d{2}$/.test(str))return str;
 const date=new Date(str);if(!Number.isFinite(date.getTime()))return iso(str);
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
}
function day(d=new Date()){if(arguments.length===0)return nexoLocalDateTime(d);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function done(t){return t.status==='concluida';}
function important(t){return t.importante===true||String(t.importante)==='true';}
function stepDone(s){return s.concluida===true||String(s.concluida)==='true';}
function project(t){return state.projects.find(p=>String(p.id)===String(t.projeto_id));}
function asPriority(t){return [1,2,3,4].includes(Number(t.prioridade))?Number(t.prioridade):4;}
function toast(message,error=false,undo=null){
 const region=$('toast-region');if(!region)return;const n=el('div','toast'+(error?' error':''));n.setAttribute('role',error?'alert':'status');
 n.append(el('span','toast-message',message));
 if(typeof undo==='function'){const b=button('Desfazer',()=>{n.remove();undo();},'toast-undo');n.append(b);}
 if(error){const dismiss=button('Fechar',()=>n.remove(),'toast-dismiss');dismiss.setAttribute('aria-label','Dispensar mensagem de erro');n.append(dismiss);}region.append(n);if(!error)setTimeout(()=>n.remove(),undo?8000:4500);
}
function syncStatus(text,pending=false){
 const f=document.querySelector('.sidebar-sync-line>span:nth-child(2)');
 if(f){f.textContent=text;f.closest('.sidebar-foot')?.classList.toggle('is-syncing',pending);}
 const compact=$('nexo-sync-text'),control=$('nexo-sync-action');
 if(control){
  const error=/falha|erro/i.test(text),warning=/atualização pendente/i.test(text);
  control.classList.toggle('is-error',error||warning);
  control.classList.toggle('is-pending',pending);control.setAttribute('aria-busy',String(pending));
  control.title=text;
  control.setAttribute('aria-label',text+(error?' · clique para tentar novamente':''));
  if(compact)compact.textContent=error?'Falha na sincronização':warning?'Atualização pendente':pending?'Sincronizando…':/conectando/i.test(text)?'Conectando':'Sincronizado';
 }
}

/* 1.3.9: escrita otimista com fila local durável.
   Nunca informa "sincronizado" até a confirmação do Apps Script.
   IDs gerados no navegador tornam tentativas repetidas idempotentes. */
const NEXO_QUEUE_KEY='nexo.tasks.outbox.v1'; // legado: nunca reenviar sem conferência
const NEXO_OP_PREFIX='nexo.tasks.outbox.v2.op.';
const NEXO_ARCHIVE_PREFIX='nexo.tasks.outbox.archive.';
const OPTIMISTIC_METHODS=new Set(['setItemMarked','patchTask','upsertTask','upsertStep','removeStep','upsertProject','setProjectFavorite','saveKanbanBoard','saveKanbanOrder','saveListaEspecial','saveItemEspecial']);
let pendingWrites=[],queueRunning=false,queueFailed=false,queueRefreshError=false,queueReconciling=false,queueStorageError='',nexoLastCreated=0;
function localId(){return (window.crypto&&crypto.randomUUID)?crypto.randomUUID():'nexo_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,12);}
function journalSnapshot(){
 const result={};const old=suanStorage.getItem(NEXO_QUEUE_KEY);
 if(old!==null&&old!=='[]')result[NEXO_QUEUE_KEY]=old;
 for(const key of suanStorage.keys(NEXO_OP_PREFIX)){const raw=suanStorage.getItem(key);if(raw!==null)result[key]=raw;}
 return result;
}
function validJournalOp(op){return !!op&&typeof op.id==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(op.id)&&OPTIMISTIC_METHODS.has(op.method)&&op.payload&&typeof op.payload==='object';}
function refreshPending(){
 try{
  const snapshot=journalSnapshot(),next=[];
  for(const [key,raw] of Object.entries(snapshot)){
   const data=JSON.parse(raw);
   if(key===NEXO_QUEUE_KEY){if(!Array.isArray(data)||data.some(x=>!validJournalOp(x)))throw Error('Fila legada ilegível.');for(const op of data)next.push({...op,legacy:true});}
   else {if(!validJournalOp(data)||key!==NEXO_OP_PREFIX+data.id||!Number.isSafeInteger(data.createdAt))throw Error('Registro de fila ilegível.');next.push(data);}
  }
  next.sort((a,b)=>Number(Boolean(b.legacy))-Number(Boolean(a.legacy))||Number(a.createdAt||0)-Number(b.createdAt||0)||a.id.localeCompare(b.id));
  pendingWrites=next;queueStorageError='';
  if(next.some(op=>op.legacy))queueFailed=true;
  else if(!next.length)queueFailed=false;
  return true;
 }catch(e){queueStorageError=e?.message||String(e);queueFailed=true;return false;}
}
refreshPending();
function persistOperation(op){
 try{const key=NEXO_OP_PREFIX+op.id,raw=JSON.stringify(op);suanStorage.setItem(key,raw);return suanStorage.getItem(key)===raw;}
 catch(e){queueStorageError=e?.message||String(e);queueFailed=true;return false;}
}
function removeConfirmedOperation(op){
 try{const key=NEXO_OP_PREFIX+op.id;suanStorage.removeItem(key);return suanStorage.getItem(key)===null;}
 catch(e){queueStorageError=e?.message||String(e);queueFailed=true;return false;}
}
function downloadJournal(){
 let raw=null;try{raw=journalSnapshot();}catch(e){}
 const json=JSON.stringify({schema:'nexo-outbox-v2',exportado_em:new Date().toISOString(),versao:VERSION,pendencias:pendingWrites,registros:raw},null,2);
 const blob=new Blob([json],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);
 const link=el('a');link.href=url;link.download='nexo-pendencias-'+day()+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function archiveJournal(){
 if(queueRunning||queueReconciling||ui.busy||ui.loading){toast('Aguarde o fim da sincronização antes de arquivar.',true);return;}
 if(!confirm('Feche outras abas do Nexo e confira os dados reais na planilha. Arquivar guarda uma cópia local das pendências e para novas tentativas; NÃO cancela gravações já enviadas, NÃO altera a planilha e NÃO confirma sucesso. Deseja arquivar as pendências conferidas?'))return;
 try{
  const snapshot=journalSnapshot();if(!Object.keys(snapshot).length)throw Error('Nenhuma pendência para arquivar.');
  const archiveKey=NEXO_ARCHIVE_PREFIX+localId(),raw=JSON.stringify({schema:'nexo-outbox-v2',arquivado_em:new Date().toISOString(),versao:VERSION,registros:snapshot});
  suanStorage.setItem(archiveKey,raw);if(suanStorage.getItem(archiveKey)!==raw)throw Error('Não foi possível preservar a cópia local.');
  // Somente os registros efetivamente copiados, jamais alterações novas de outra aba.
  if(Object.entries(snapshot).some(([key,value])=>suanStorage.getItem(key)!==value))throw Error('A fila mudou em outra aba; nenhuma remoção iniciada. A cópia foi preservada.');
  for(const [key,value] of Object.entries(snapshot)){if(suanStorage.getItem(key)===value)suanStorage.removeItem(key);}
  queueFailed=false;refreshPending();if(pendingWrites.length)queueFailed=true;queueLabel();
  if(!pendingWrites.length&&!queueStorageError){toast('Pendências arquivadas neste navegador; confira o estado confirmado na planilha.');load(false);}
 }catch(e){queueFailed=true;queueLabel();toast('Não foi possível arquivar com segurança. '+(e?.message||String(e)),true);}
}
function downloadArchives(){
 try{
  const archives=suanStorage.keys(NEXO_ARCHIVE_PREFIX).map(key=>({key,raw:suanStorage.getItem(key)}));
  const blob=new Blob([JSON.stringify({schema:'nexo-outbox-archives-v2',versao:VERSION,archives},null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);
  const link=el('a');link.href=url;link.download='nexo-pendencias-arquivadas-'+day()+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
 }catch(e){toast('Não foi possível ler as cópias arquivadas.',true);}
}
function queueBanner(){
 let banner=$('nexo-queue-banner');
 if(!queueFailed&&!queueStorageError){banner?.remove();return;}
 if(!banner){banner=el('div','nexo-queue-banner');banner.id='nexo-queue-banner';banner.setAttribute('role','alert');document.body.append(banner);}
 banner.replaceChildren(el('span','',queueStorageError?'Armazenamento da fila indisponível ou ilegível. Nenhuma nova gravação enviada. Exporte ou confira as pendências.':'Há '+pendingWrites.length+' alteração(ões) ainda não confirmada(s) na planilha. Confira o recibo antes de repetir; se a confirmação permanecer incerta, exporte e reconcilie.'));
 const retry=button('Conferir e sincronizar',()=>{queueFailed=false;if(!refreshPending()){queueLabel();return;}if(pendingWrites.some(op=>op.legacy)){queueLabel();toast('Pendência antiga ou sem data verificável. Exporte e confira o estado antes de reconciliar.',true);return;}queueLabel();if(pendingWrites.length)flushQueue();else load(false);},'btn primary');
 banner.append(retry,button('Baixar cópia das pendências',downloadJournal,'btn'),button('Arquivar após conferência',archiveJournal,'btn'));
}
function queueLabel(){
 if(!state.loaded&&!queueFailed){syncStatus('Conectando',true);}
 else if(queueStorageError){syncStatus('Falha no armazenamento da fila',false);}
 else if(queueFailed){syncStatus('Falha ao sincronizar · '+pendingWrites.length+' pendente(s)',false);}
 else if(pendingWrites.length){syncStatus(pendingWrites.length+' alteração(ões) aguardando sincronização',true);}
 else if(queueRunning||queueReconciling)syncStatus('Conferindo gravações…',true);
 else if(queueRefreshError)syncStatus('Gravado · atualização pendente',false);
 else syncStatus('Sincronizado',false);
 queueBanner();
}
function optimisticPatch(method,payload){
 const patch=(arr,entity)=>{const at=arr.findIndex(x=>String(x.id)===String(entity.id));if(at<0)arr.unshift(entity);else arr[at]={...arr[at],...entity};};
 if(method==='upsertTask'){
  const old=state.tasks.find(x=>String(x.id)===String(payload.id));
  patch(state.tasks,{...(old||{}),...payload,id:payload.id,status:payload.status||'pendente',criado_em:old?.criado_em||new Date().toISOString(),concluido_em:payload.status==='concluida'?old?.concluido_em||new Date().toISOString():''});
 }else if(method==='patchTask'){
  const current=state.tasks.find(x=>String(x.id)===String(payload.id));
  if(current){Object.assign(current,payload.changes);if(payload.changes.status!==undefined)current.concluido_em=payload.changes.status==='concluida'?(current.concluido_em||new Date().toISOString()):'';}
 }else if(method==='upsertStep'){
  const old=state.steps.find(x=>String(x.id)===String(payload.id));
  patch(state.steps,{...(old||{}),...payload,concluida:payload.concluida===true});
 }else if(method==='removeStep'){
  state.steps=state.steps.filter(x=>String(x.id)!==String(payload.id));
 }else if(method==='upsertProject'){
  const old=state.projects.find(x=>String(x.id)===String(payload.id));
  patch(state.projects,{...(old||{}),...payload});
 }else if(method==='setProjectFavorite'){
   const old=state.projects.find(x=>String(x.id)===String(payload.id));
   if(old)old.favorito=Boolean(payload.favorito);
  }else if(method==='saveKanbanBoard'){
  patch(state.kanbanBoards,{id:payload.id,colunas_json:JSON.stringify(payload.columns)});
 }else if(method==='saveKanbanOrder'){
  patch(state.kanbanBoards,{id:payload.id,ordem_tarefas_json:JSON.stringify(payload.taskIds)});
 }else if(method==='saveListaEspecial'){
  patch(state.extras.listas,{...payload});
  extraLoaded=true;
 }else if(method==='setItemMarked'){
  const item=state.extras.itens.find(x=>String(x.id)===String(payload.id));
  if(item)item.marcado=payload.marcado===true;
 }else if(method==='saveItemEspecial'){
  patch(state.extras.itens,{...payload});
  extraLoaded=true;
 }
}
function replayPending(type='main'){
 for(const item of pendingWrites){
  if(item.legacy)continue;
  const extra=['saveListaEspecial','saveItemEspecial','setItemMarked'].includes(item.method);
  if((type==='extra')===extra)optimisticPatch(item.method,item.payload);
 }
}
function enqueueWrite(method,data,{close=true,notify=true}={}){
 if(!state.loaded){toast('Abra seu espaço antes de salvar.',true);return false;}
 if(!OPTIMISTIC_METHODS.has(method))return false;
 if(!refreshPending()||queueFailed){queueLabel();toast('Confira as pendências existentes antes de salvar outra alteração.',true);return false;}
 if(pendingWrites.length>=100){toast('Fila cheia. Sincronize as alterações antes de continuar.',true);return false;}
 const payload={...data};
 if(method==='upsertTask'&&!payload.id)payload.intent_create=true;
 if(['upsertTask','upsertStep','upsertProject','saveListaEspecial','saveItemEspecial'].includes(method)&&!payload.id)payload.id=localId();
 if(method==='upsertStep'&&(!String(payload.titulo||'').trim()||!String(payload.tarefa_id||'').trim())){toast('Informe o nome do item.',true);return false;}
 if(method==='upsertTask'&&!String(payload.titulo||'').trim()){toast('Informe o nome da tarefa.',true);return false;}
 if(method==='saveListaEspecial'&&!String(payload.nome||'').trim()){toast('Informe o nome da lista.',true);return false;}
 if(method==='upsertTask'&&payload.link_referencia&&!/^https:\/\//i.test(String(payload.link_referencia))){toast('O link deve começar com https://.',true);return false;}
 if(method==='saveItemEspecial'){
  if(!String(payload.nome||'').trim()){toast('Informe o nome do item.',true);return false;}
  const qty=Number(payload.quantidade??1),price=Number(payload.preco??0),target=Number(payload.valor_alvo??0),current=Number(payload.valor_atual??0),total=Number(payload.parcelas_total??0),paid=Number(payload.parcelas_pagas??0);
  if((qty<=0&&payload.quantidade!==undefined)||[qty,price,target,current,total,paid].some(x=>!Number.isFinite(x)||x<0)||paid>total||(target>0&&current>target)){toast('Confira quantidades, valores e parcelas antes de salvar.',true);return false;}
 }
 const op={id:localId(),method,payload,createdAt:nexoLastCreated=Math.max(Date.now(),nexoLastCreated+1),attempted:false};
 // Cada ID ocupa uma chave própria: duas abas não sobrescrevem listas inteiras.
 if(!persistOperation(op)){queueLabel();toast('Armazenamento local indisponível. Não foi possível proteger a alteração.',true);return false;}
 pendingWrites.push(op);
 optimisticPatch(method,payload);
 if(close)hideModal(true);
 // Atualiza a interface imediatamente, sem esperar a planilha.
 if(state.loaded)nexoPaintAfterChange();
 queueLabel();
 if(notify)toast('Salvo.');
 flushQueue();
 return true;
}
/* 3.4.1: edições seguintes da mesma tarefa passam a partir da versão que a nossa própria gravação criou. */
function nexoRebase(op,receipt){
 if(typeof receipt?.revision!=='string'||!receipt.revision)return;
 const id=String(op.payload.id),previous=String(receipt.previousRevision||'');
 const task=state.tasks.find(x=>String(x.id)===id);
 if(task&&String(task.atualizado_em||'')===previous)task.atualizado_em=receipt.revision;
 for(const next of pendingWrites){
  if(next.id===op.id||next.attempted||next.method!=='upsertTask'||String(next.payload.id)!==id||next.payload.intent_create)continue;
  if(String(next.payload.expected_atualizado_em||'')!==previous)continue;
  next.payload={...next.payload,expected_atualizado_em:receipt.revision};
  if(!persistOperation(next))throw Error('Armazenamento local indisponível. Nenhuma outra gravação enviada.');
 }
}
/* Recusa sem gravação: guarda cópia da alteração e libera o restante da fila. */
function nexoDiscardRejected(op,message){
 const key=NEXO_ARCHIVE_PREFIX+localId(),raw=JSON.stringify({schema:'nexo-outbox-v2',arquivado_em:new Date().toISOString(),versao:VERSION,motivo:message,registros:{[NEXO_OP_PREFIX+op.id]:JSON.stringify(op)}});
 suanStorage.setItem(key,raw);
 if(suanStorage.getItem(key)!==raw||!removeConfirmedOperation(op))throw Error(message);
 toast('Uma alteração não foi aceita e ficou guardada neste aparelho: '+message,true);
}
async function flushQueue(){
 if(queueRunning||queueReconciling||queueFailed||!state.loaded)return;
 if(!refreshPending()||queueFailed||!pendingWrites.length){queueLabel();return;}
 queueRunning=true;
 let hadExtras=false;
 try{
  while(true){
   if(!refreshPending())throw Error('Não foi possível reler o journal persistente.');
   if(!pendingWrites.length)break;
   const op=pendingWrites[0];
   if(op.legacy)throw Error('Pendência antiga ou sem data verificável. Exporte e confira o estado antes de reconciliar.');
   if(!Number.isSafeInteger(op.createdAt)||Date.now()-op.createdAt>7*86400000)throw Error('Pendência antiga ou sem data verificável. Exporte e confira o estado antes de reconciliar.');
   let receipt=op.attempted?await api('getWriteReceipt',op):{status:'missing'};
   if(receipt?.status==='pending')throw Error('O servidor registrou a intenção, mas a confirmação é incerta. Nenhum reenvio realizado.');
   if(receipt?.status==='missing'){
    // journal durável ANTES de enviar; resposta perdida é resolvida por consulta.
    if(suanStorage.getItem(NEXO_OP_PREFIX+op.id)===null)continue;
    op.attempted=true;
    if(!persistOperation(op))throw Error('Armazenamento local indisponível. Nenhuma gravação enviada.');
    receipt=await api('applyQueuedWrite',op);
   }
   if(receipt?.status==='rejected'){nexoDiscardRejected(op,String(receipt.message||'O servidor recusou a alteração.'));if(!refreshPending())throw Error('Não foi possível reler o journal depois da recusa.');queueLabel();continue;}
   if(receipt?.status!=='confirmed')throw Error('Gravação sem recibo confirmado. Nenhum reenvio automático.');
   if(['saveListaEspecial','saveItemEspecial','setItemMarked'].includes(op.method))hadExtras=true;
   nexoRebase(op,receipt);
   if(!removeConfirmedOperation(op))throw Error('Recibo confirmado, mas não foi possível atualizar a fila local. Confira novamente antes de sincronizar.');
   if(!refreshPending())throw Error('Não foi possível reler o journal depois do recibo.');
   queueLabel();
  }
 }catch(err){
  queueFailed=true;queueLabel();
  const semRede=!navigator.onLine||/failed to fetch|networkerror|load failed/i.test(err?.message||String(err));toast(semRede?'Sem internet. Ficou guardado no celular e será enviado quando a conexão voltar.':'Não foi possível sincronizar. '+(err?.message||String(err)),!semRede);
 }finally{
  queueRunning=false;
  if(!queueFailed&&!pendingWrites.length){
   queueReconciling=true;queueLabel();
   try{
    if(await load(false)===false)throw new Error('Atualização de dados falhou.');
    if(hadExtras||extraLoaded){await loadExtras(true);if(ui.page==='projects'||ui.page==='special'||ui.page.startsWith('special-group:')||ui.page.startsWith('special:'))render();}
    queueRefreshError=false;
   }catch(err){queueRefreshError=true;toast('Gravação confirmada, mas a atualização da tela falhou. Clique no indicador de sincronização para conferir.',true);}
   queueReconciling=false;queueLabel();
   if(pendingWrites.length&&!queueFailed)flushQueue();
  }
 }
}
window.addEventListener('online',()=>{queueFailed=false;refreshPending();if(pendingWrites.length&&!queueFailed)flushQueue();else queueLabel();});
window.addEventListener('storage',event=>{if(queueRunning||queueReconciling)return;let prefix;try{prefix=nexoStoragePrefix();}catch(e){return;}if(event.key!==null&&event.key!==prefix+NEXO_QUEUE_KEY&&!event.key.startsWith(prefix+NEXO_OP_PREFIX))return;const had=pendingWrites.length;refreshPending();queueLabel();if(had&&!pendingWrites.length&&!queueStorageError&&state.loaded&&!ui.loading&&!ui.busy&&!modalDirty)load(false);});
const syncAction=$('nexo-sync-action');
if(syncAction)syncAction.onclick=()=>{
 if(queueRunning||queueReconciling){toast('A sincronização está em andamento.');return;}
 queueFailed=false;refreshPending();if(queueStorageError||queueFailed){queueLabel();return;}
 if(pendingWrites.length){queueLabel();flushQueue();return;}
 if(queueRefreshError){load(false).then(async ok=>{if(ok===true){try{if(extraLoaded||ui.page.startsWith('special')||ui.page==='projects'||ui.page.startsWith('project:')){await loadExtras(true);render();}queueRefreshError=false;queueLabel();toast('Dados atualizados.');}catch(e){queueRefreshError=true;queueLabel();}}});return;}
 if(!state.loaded){load();return;}
 if(ui.loading){toast('Atualização em andamento.');return;}
 load(false).then(ok=>{if(ok)toast('Dados atualizados.');});
};


function api(method,payload){return new Promise((resolve,reject)=>{if(!window.google?.script?.run){reject(new Error('API do Google Apps Script indisponível. Publique como Aplicativo da Web e abra o endereço /exec.'));return;}
 const isWrite=/^(applyQueuedWrite|upsert|save|set|remove|delete|restore|create|marcar|startFocus|stopFocus)/.test(method);
 const timeout=isWrite?65000:30000;
 const timer=setTimeout(()=>reject(new Error(isWrite?'A operação demorou e pode ter sido aplicada. Confira a sincronização antes de repetir.':'O servidor não respondeu. Confira a conexão e as permissões da planilha.')),timeout);
 try { const runner=google.script.run.withSuccessHandler(data=>{clearTimeout(timer);resolve(data);}).withFailureHandler(err=>{clearTimeout(timer);reject(new Error(err?.message||String(err)));}); runner.nexoCall(method,payload===undefined?null:payload,NEXO_WORKSPACE); }
 catch(err){clearTimeout(timer);reject(err);} });}
async function load(showSpinner=true){if(ui.loading)return false;ui.loading=true;if(showSpinner&&!state.loaded&&NEXO_STARTUP_HTML)$('content').innerHTML=NEXO_STARTUP_HTML;
 try{const result=await api('getBootstrap');if(!result||!Array.isArray(result.tasks)||!Array.isArray(result.projects)||!Array.isArray(result.steps))throw new Error('O servidor retornou dados incompletos.');
  state.projects=result.projects.filter(x=>!isTrue(x.arquivado));suanMarkConfirmed(state.projects,'project');if(ui.page.startsWith('project:')&&!state.projects.some(x=>String(x.id)===ui.page.slice(8))){ui.page='projects';toast('Este projeto não está mais disponível.',true);}state.tasks=result.tasks.filter(x=>!x.excluido_em);suanMarkConfirmed(state.tasks);state.steps=result.steps.filter(x=>!x.excluido_em);state.kanbanBoards=Array.isArray(result.kanbanBoards)?result.kanbanBoards:[];if(result.version&&result.version!==VERSION)toast('Servidor '+result.version+' / interface '+VERSION+' — versões divergentes.',true);state.loaded=true;nexoReminderStart();refreshPending();replayPending('main');queueLabel();render();nexoFinishOpening();if(pendingWrites.length&&!queueFailed)flushQueue();
 if(ui.page==='projects'||ui.page.startsWith('project:')||ui.page==='special'||ui.page.startsWith('special-group:')||ui.page.startsWith('special:')||(ui.page==='dashboard'&&dashboardPrefs.widgets.some(w=>['shopping','finance','routines'].includes(w.kind)))){
   loadExtras().then(()=>{if(ui.page==='projects'||ui.page.startsWith('project:')||ui.page==='special'||ui.page.startsWith('special-group:')||ui.page.startsWith('special:')||ui.page==='dashboard')render();}).catch(err=>{extraLoadError=err.message||String(err);if(ui.page==='projects'||ui.page.startsWith('project:')||ui.page==='special'||ui.page.startsWith('special-group:')||ui.page.startsWith('special:')||ui.page==='dashboard')render();});
 }
 if(ui.page==='trash')loadTrash(true).then(()=>{if(ui.page==='trash')render();}).catch(e=>{trashError=e.message||String(e);if(ui.page==='trash')render();});if(ui.page==='diagnostics'&&!diagnosticReport&&!diagnosticRunning)runDiagnostics();
  queueRefreshError=false;return true;
}
 catch(err){if(!state.loaded)showError(err);else toast('Não foi possível atualizar. Os dados exibidos podem estar desatualizados.',true);syncStatus('Falha ao sincronizar');nexoFinishOpening(true);return false;}finally{ui.loading=false;}}
async function action(method,payload,{close=true,notify=true}={}){
 if(OPTIMISTIC_METHODS.has(method))return enqueueWrite(method,payload,{close,notify});
 if(!refreshPending()||pendingWrites.length||queueRunning||queueReconciling){queueLabel();toast('Aguarde a sincronização antes de excluir ou alterar subtarefas.',true);return false;}
 if(ui.busy)return false;ui.busy=true;syncStatus('Salvando alterações…',true);
 let failed=false;const save=$('modal-layer')?.querySelector('.modal-footer .primary');const old=save?.innerHTML;
 if(save){save.disabled=true;save.textContent='Salvando…';}
 try{await api(method,payload);if(close)hideModal(true);if(!await load(false)){failed=true;queueRefreshError=true;queueLabel();toast('Gravação confirmada. Atualização pendente.',true);return true;}if(notify)toast('Alterações salvas.');return true;}
 catch(err){failed=true;toast(err.message||String(err),true);syncStatus('Falha ao sincronizar');return false;}
 finally{ui.busy=false;if(save?.isConnected){save.disabled=false;save.innerHTML=old;}if(!failed)syncStatus('Sincronizado com Planilhas');}
}
function showError(err){const root=$('content');root.replaceChildren();
 if(String(err?.message||err).includes('NEXO_WORKSPACE_REQUIRED')){const box=el('section','error-view');box.append(el('div','eyebrow','SEU ESPAÇO'),el('h2','','Bem-vindo ao Nexo Listas'),el('p','','Crie um espaço pessoal. Uma planilha será criada no seu próprio Google Drive. Nenhum dado de outra conta será copiado.'));const create=button(icon('plus')+' Criar meu espaço',async()=>{create.disabled=true;try{await api('createWorkspace');await load();}catch(e){toast(e.message,true);create.disabled=false;}},'btn primary');box.append(create);root.append(box);return;}const box=el('section','error-view');box.innerHTML=`<div class="eyebrow">FALHA DE CONEXÃO</div><h2>Não conseguimos abrir suas tarefas.</h2><p>Os seus dados não foram apagados. O aplicativo não conseguiu concluir a leitura da planilha.</p><pre>${safe(err?.message||String(err))}</pre>`;
 const buttons=el('div','actions');buttons.append(button(icon('refresh')+' Tentar novamente',()=>load(),'btn primary'),button('Testar planilha',async()=>{try{const r=await api('getHealth');toast('Planilha: '+r.spreadsheet+' · '+r.tabs.map(x=>x.name+': '+(x.exists?'OK':'ausente')).join(' / '));}catch(e){toast(e.message,true);}}));box.append(buttons);root.append(box);}
const suanPageContexts=new Map();
function navigate(page){if(!state.loaded)return;if(page===ui.page&&state.loaded){closeMobileDrawer();return;}if(page==='lists'){loadExtras(true).then(()=>{if(ui.page==='lists')render();}).catch(()=>{});}if(page==='projects'||page.startsWith('project:')||page==='special'||page.startsWith('special-group:')||page.startsWith('special:')){loadExtras(true).then(()=>{if(ui.page==='projects'||ui.page.startsWith('project:')||ui.page==='special'||ui.page.startsWith('special-group:')||ui.page.startsWith('special:'))render();}).catch(err=>{extraLoadError=err.message||String(err);if(ui.page==='projects'||ui.page.startsWith('project:')||ui.page==='special'||ui.page.startsWith('special-group:')||ui.page.startsWith('special:'))render();});}if(page==='trash'){loadTrash(true).then(()=>{if(ui.page==='trash')render();}).catch(err=>{trashError=err.message||String(err);if(ui.page==='trash')render();});}if(page==='diagnostics')runDiagnostics();suanPageContexts.set(ui.page,{search:ui.search,filter:ui.filter,sort:ui.sort});ui.page=page;const context=suanPageContexts.get(page);ui.search=context?.search||'';ui.filter=context?.filter||'all';ui.sort=context?.sort||'recent';ui.mode=page==='board'?'board':(['today','upcoming'].includes(page)?'list':viewFor(page));closeMobileDrawer(false);render(true);window.scrollTo({top:0,behavior:'auto'});}
function navData(){const open=state.tasks.filter(t=>!done(t));return [
 ['today','Hoje','sun',state.tasks.filter(t=>!done(t)&&((iso(t.prazo)&&iso(t.prazo)<=day())||iso(t.meu_dia_data)===day())).length],
 ['upcoming','Próximos','calendar',state.tasks.filter(t=>!done(t)&&iso(t.prazo)>day()).length||''],
 ['all','Tarefas','inbox',open.length],
 ['board','Kanban','board',''],
 ['calendar','Calendário','calendar',''],
 ['dashboard','Resumo','overview',''],
 ['important','Importantes','star',state.tasks.filter(t=>important(t)&&!done(t)).length],
 ['completed','Concluídas','check',''],
 ['trash','Lixeira','trash',''],
 ['diagnostics','Diagnóstico','check','']
];}
let sidebarCollapsed=false;try{sidebarCollapsed=suanStorage.getItem('nexo.sidebar.compact')==='1';}catch(e){}
let nexoProjectFilter='';
let projectGroupClosed=false;try{const saved=suanStorage.getItem('nexo.projects.closed.v2');projectGroupClosed=saved===null?false:saved==='1';}catch(e){}
function applySidebarLayout(){const shell=$('shell'),btn=$('sidebar-compact-toggle');shell.classList.toggle('sidebar-collapsed',sidebarCollapsed);if(btn){btn.textContent=sidebarCollapsed?'›':'‹';btn.setAttribute('aria-expanded',String(!sidebarCollapsed));btn.title=sidebarCollapsed?'Expandir menu lateral':'Recolher menu lateral';btn.setAttribute('aria-label',btn.title);}const list=$('project-nav');if(list)list.hidden=projectGroupClosed;const projectHeading=$('projects-heading-toggle');if(projectHeading)projectHeading.setAttribute('aria-expanded',String(!projectGroupClosed));const group=$('projects-collapse-toggle');if(group){group.textContent=projectGroupClosed?'⌄':'⌃';group.title=projectGroupClosed?'Mostrar projetos':'Ocultar projetos';group.setAttribute('aria-expanded',String(!projectGroupClosed));}}
function buildSidebar(){const primary=$('primary-nav'),secondary=$('secondary-nav');primary.replaceChildren();if(secondary)secondary.replaceChildren();navData().forEach(([id,label,ico,count],index)=>{const item=el('button','nav-item'+(ui.page===id?' active':''));item.type='button';item.id='nexo-nav-'+id;item.dataset.navTarget=id;item.innerHTML=icon(ico,'nav-icon')+`<span>${label}</span>`+(count!==''?`<span class="nav-count">${count}</span>`:'');item.onclick=()=>navigate(id);item.title=label;item.setAttribute('aria-current',ui.page===id?'page':'false');(index<5||!secondary?primary:secondary).append(item);});const more=$('sidebar-more-details');if(more&&secondary){if(secondary.querySelector('.active'))more.open=true;else if(ui.page==='projects'||ui.page.startsWith('project:')||ui.page==='special'||ui.page.startsWith('special-group:')||ui.page.startsWith('special:'))more.open=false;}

 const pn=$('project-nav');pn.replaceChildren();pn.classList.add('nexo-projects-nav');
 const allProjects=state.projects.filter(p=>p&&p.id&&!([true,'true','TRUE'].includes(p.arquivado)));
 const savedLists=extraLoaded?state.extras.listas:[];
 const header=$('projects-heading-toggle');
 if(header){const count=allProjects.length+savedLists.length;header.innerHTML='<span>PROJETOS</span><span class="nexo-projects-total" aria-label="'+count+' projetos e listas">'+count+'</span>';header.title='Abrir página de projetos';header.setAttribute('aria-label','Abrir todos os projetos');}
 const entries=el('div','nexo-project-entries');
 const find=el('input','nexo-project-search');
 find.id='nexo-project-filter';find.type='search';find.value=nexoProjectFilter;
 find.placeholder='Filtrar projetos e listas';
 find.autocomplete='off';find.setAttribute('aria-label','Filtrar projetos e listas');
 pn.append(find,entries);
 function filterEntries(){
  const normalize=text=>String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
  const query=normalize(nexoProjectFilter.trim());
  let matches=0;
  entries.querySelectorAll('.nexo-project-item').forEach(item=>{
   const name=item.querySelector('.nexo-project-name')?.textContent||item.textContent;
   const show=!query||normalize(name).includes(query);
   item.hidden=!show;if(show)matches++;
  });
  entries.querySelectorAll('.nexo-project-section-label').forEach(item=>{item.hidden=Boolean(query);});
  entries.querySelector('.nexo-filter-empty')?.remove();
  if(query&&!matches)entries.append(el('p','nexo-filter-empty','Nenhum projeto ou lista encontrado.'));
 }
 find.addEventListener('input',()=>{nexoProjectFilter=find.value;filterEntries();});

 const bottom=el('div','nexo-project-footer');
 const all=button(icon('folder')+'<span>Ver todos os projetos</span>'+icon('chev'),()=>navigate('projects'),'nav-item nexo-project-all'+(ui.page==='projects'?' active':''));
 all.onclick=()=>navigate('projects');
 all.id='nexo-nav-projects';all.setAttribute('aria-label','Ver todos os projetos');
 const add=button(icon('plus'),()=>projectModal(),'nexo-project-new');
 add.title='Criar projeto';add.setAttribute('aria-label','Criar novo projeto');
 bottom.append(all,add);pn.append(bottom);
 const renderProjects=()=>{
  entries.replaceChildren();
  const ordered=[...allProjects].sort((a,b)=>{
   if(projectFavorite(a)!==projectFavorite(b))return projectFavorite(a)?-1:1;
   return String(a.nome||'').localeCompare(String(b.nome||''),'pt-BR',{sensitivity:'base'});
  });
  let shown=0;
  ordered.forEach((p,i)=>{
   shown++;
   const active=ui.page==='project:'+p.id;
   const count=state.tasks.filter(t=>String(t.projeto_id)===String(p.id)&&!done(t)).length;
   const item=button('',
    ()=>navigate('project:'+p.id),'nav-item project nexo-project-item'+(active?' active':''));
   const color=/^#[0-9a-f]{6}$/i.test(p.cor||'')?p.cor:PALETTE[i%PALETTE.length];
   item.id='nexo-project-'+encodeURIComponent(String(p.id));item.style.setProperty('--sidebar-project-color',color);
   const mark=el('span','nexo-project-mark',String(p.nome||'P').trim().slice(0,1).toUpperCase());
   mark.setAttribute('aria-hidden','true');
   const label=el('span','nexo-project-name',p.nome);
   item.append(mark,label);
   if(projectFavorite(p)){const pin=el('span','nexo-project-pin','★');pin.setAttribute('aria-label','Favorito');item.append(pin);}
   if(count){const badge=el('span','nexo-project-count',count);item.append(badge);}
   item.title=p.nome;item.setAttribute('aria-current',active?'page':'false');
   entries.append(item);
  });
  const categoriesLabel=el('div','nexo-project-section-label','MINHAS LISTAS');entries.append(categoriesLabel);
  SPECIAL_CATEGORIES.forEach(group=>{
   const active=ui.page==='special-group:'+group.kind;
   const item=button('',()=>navigate('special-group:'+group.kind),'nav-item project nexo-project-item nexo-project-category'+(active?' active':''));
   item.id='nexo-category-'+encodeURIComponent(group.kind);const mark=el('span','nexo-project-mark');mark.innerHTML=icon(group.icon);mark.setAttribute('aria-hidden','true');
   const title=el('span','nexo-project-name',group.name);
   item.append(mark,title);
   if(extraLoaded){
    const total=state.extras.listas.filter(list=>list.tipo===group.kind).length;
    item.append(el('span','nexo-project-count',String(total)));
   }
   item.title='Abrir categoria '+group.name;
   item.setAttribute('aria-label',item.title);
   item.setAttribute('aria-current',active?'page':'false');
   entries.append(item);
  });
  if(savedLists.length){
   const sep=el('div','nexo-project-section-label','LISTAS CADASTRADAS');entries.append(sep);
   const icoByType={compras:'list',financas:'chart',rotinas:'clock'};
   [...savedLists].sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR')).forEach(list=>{
    const active=ui.page==='special:'+list.id;
    const row=button('',()=>navigate('special:'+list.id),'nav-item project nexo-project-item nexo-project-special'+(active?' active':''));
    row.id='nexo-list-'+encodeURIComponent(String(list.id));row.style.setProperty('--sidebar-project-color',list.tipo==='financas'?'#6294ce':list.tipo==='rotinas'?'#7a8de4':'#4c9bba');
    const mark=el('span','nexo-project-mark');mark.innerHTML=icon(icoByType[list.tipo]||'folder');
    const title=el('span','nexo-project-name',list.nome);
    const count=state.extras.itens.filter(it=>String(it.lista_id)===String(list.id)).length;
    row.append(mark,title);
    if(count)row.append(el('span','nexo-project-count',count));
    row.title=list.nome;row.setAttribute('aria-current',active?'page':'false');
    entries.append(row);
   });
  }
  if(!shown&&!savedLists.length){entries.append(el('div','nexo-project-empty','Nenhum projeto criado'));}
  filterEntries();
 };
 renderProjects();
 applySidebarLayout();
}
function nexoTodaySummary(){const today=day(),open=state.tasks.filter(t=>!done(t)),late=open.filter(t=>iso(t.prazo)&&iso(t.prazo)<today).length,now=open.filter(t=>iso(t.prazo)===today||(!iso(t.prazo)&&iso(t.meu_dia_data)===today)).length;const date=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'long',day:'numeric',month:'long'}).format(new Date());return [date.charAt(0).toUpperCase()+date.slice(1),now?now+' para hoje':'Nada para hoje',late?late+(late===1?' atrasada':' atrasadas'):''].filter(Boolean).join(' · ');}
function titleInfo(){if(ui.page==='upcoming')return ['Próximos','Amanhã, a semana e o que vem depois.','AGENDA'];if(ui.page==='lists')return ['Listas','Suas listas e projetos.','ORGANIZAÇÃO'];if(ui.page==='more')return ['Mais','Ferramentas, histórico e ajustes.','MENU'];if(ui.page==='reminders')return ['Lembretes','Avisos na tela, no navegador e pelo Google Agenda.','AJUSTES'];if(ui.page==='progress')return ['Progresso','Seu ritmo nas últimas semanas.','RESUMO'];if(ui.page==='appearance')return ['Aparência','Tema e cor de destaque.','AJUSTES'];if(ui.page==='export')return ['Exportar dados','Cópias em CSV para Excel ou Planilhas.','AJUSTES'];if(ui.page==='special')return ['Minhas listas','Compras, metas financeiras e rotinas num só lugar.','ORGANIZAÇÃO'];if(specialGroupKind()){const group=SPECIAL_CATEGORIES.find(x=>x.kind===specialGroupKind());return [group.name,group.description,'MINHAS LISTAS'];}if(ui.page.startsWith('special:')){const x=state.extras.listas.find(x=>x.id===ui.page.slice(8));return [x?.nome||'Lista',x?.descricao||'Uma lista feita para sua necessidade.','MINHAS LISTAS'];}if(ui.page==='dashboard')return ['Resumo','Bem-vindo de volta. O que você vai realizar hoje?','VISÃO GERAL'];if(ui.page==='today')return ['Hoje',nexoTodaySummary(),'SEU DIA'];if(ui.page==='important')return ['Importantes','O que merece atenção especial.','PRIORIDADES'];if(ui.page==='planned')return ['Planejadas','Seus próximos compromissos e entregas.','PLANEJAMENTO'];if(ui.page==='board')return ['Quadro Kanban','Acompanhe cada etapa do seu trabalho.','FLUXO'];if(ui.page==='calendar')return ['Calendário','Organize seus prazos com clareza.','AGENDA'];if(ui.page==='completed')return ['Concluídas','Acompanhe tudo o que já avançou.','HISTÓRICO'];if(ui.page==='trash')return ['Lixeira','Recupere projetos, tarefas e listas removidos.','RECUPERAÇÃO'];if(ui.page==='diagnostics')return ['Diagnóstico','Verifique a integridade e a sincronização do aplicativo conectado.','MANUTENÇÃO'];if(ui.page==='projects')return ['Projetos','Tudo o que você está construindo.','ORGANIZAÇÃO'];if(ui.page.startsWith('project:')){const p=state.projects.find(x=>x.id===ui.page.slice(8));return [p?.nome||'Projeto',p?.descricao||'Tarefas e etapas deste projeto.','PROJETO'];}return ['Todas as tarefas','Seu trabalho, em um só lugar.','TAREFAS'];}
const NEXO_SHARE_URL='https://suaneden.github.io/nexo-app/';
function nexoShareLink(page=ui.page){
 const link=new URL(NEXO_SHARE_URL);
 if(String(page).startsWith('project:')){
  const id=String(page).slice(8);
  if(state.projects.some(p=>String(p.id)===id))link.searchParams.set('project',id);
 }
 return link.toString();
}
async function nexoCopyShareUrl(link,field,status){
 try{
  if(!navigator.clipboard?.writeText)throw new Error('Área de transferência indisponível.');
  await navigator.clipboard.writeText(link);
  status.textContent='Link copiado.';
 }catch(error){
  field.focus();field.select();
  try{
   if(!document.execCommand('copy'))throw new Error('Cópia manual necessária.');
   status.textContent='Link copiado.';
  }catch(e){status.textContent='Selecione e copie o link acima.';}
 }
}
function nexoShareDialog(){
 const projectId=ui.page.startsWith('project:')?ui.page.slice(8):'';
 const project=projectId?state.projects.find(p=>String(p.id)===projectId):null;
 const label=project?'Projeto: '+project.nome:'Nexo Listas';
 const link=nexoShareLink();
 const modal=showModal('Compartilhar');
 modal.classList.add('nexo-share-modal');
 modal.append(el('p','nexo-share-caption',project?'Link direto para este projeto (somente para quem já tem acesso).':'Compartilhe o acesso ao aplicativo.'));
 modal.append(el('div','nexo-share-target',label));
 const row=el('div','nexo-share-link-row');
 const input=el('input','form-input');input.readOnly=true;input.value=link;input.id='nexo-share-url';
 input.setAttribute('aria-label','Endereço para compartilhar');input.addEventListener('focus',()=>input.select());
 row.append(input);modal.append(row);
 const status=el('span','nexo-share-status','');
 status.setAttribute('role','status');
 const figure=el('figure','nexo-share-qr');
 const img=el('img');img.id='nexo-share-qr';img.alt='QR Code para abrir '+label;
 img.width=200;img.height=200;img.loading='eager';img.referrerPolicy='no-referrer';
 const error=el('p','nexo-share-qr-error','');
 const qrError=()=>{img.hidden=true;error.textContent='QR indisponível. Copie o link para compartilhar.';};
 img.onerror=qrError;
 // O código é gerado localmente: nenhum identificador de projeto é enviado a um serviço de QR.
 try{const qr=qrcode(0,'M');qr.addData(link,'Byte');qr.make();img.src=qr.createDataURL(5,20);img.style.imageRendering='pixelated';}catch(e){qrError();}
 figure.append(img,error);
 modal.append(figure);
 const copy=button(icon('copy')+' Copiar link',()=>nexoCopyShareUrl(link,input,status),'btn primary');
 copy.id='nexo-share-copy';
 copy.classList.add('nexo-share-copy');
 modal.append(copy,status,el('p','nexo-share-note','Acesso restrito: entre com uma conta autorizada.'));
}
function heading(app,extra){const [name,sub,eyebrow]=titleInfo(),wrap=el('div','page-heading'+(ui.page==='today'?' nexo-heading-today':'')),left=el('div');left.innerHTML=`<div class="eyebrow">${safe(eyebrow)}</div><h1>${safe(name)}</h1><p>${safe(sub)}</p>`;const acts=el('div','actions');const share=button(icon('share'),nexoShareDialog,'nexo-share-trigger');share.id='nexo-share-trigger';share.title='Compartilhar esta página';share.setAttribute('aria-label','Compartilhar esta página');acts.append(share);if(ui.page==='special')acts.append(button(icon('plus','btn-svg')+' Nova lista',()=>specialListModal(),'btn primary'));else if(specialGroupKind())acts.append(button(icon('plus','btn-svg')+' Nova lista',()=>specialListModal(specialGroupKind()),'btn primary'));else if(ui.page.startsWith('special:'))acts.append(button(icon('plus','btn-svg')+' Novo item',()=>specialItemModal(),'btn primary'));else if(ui.page==='projects')acts.append(button(icon('list')+' Modelos',()=>projectTemplatesModal(),'btn'),button(icon('plus','btn-svg')+' Novo projeto',()=>projectModal(),'btn primary'));else if(ui.page==='diagnostics')acts.append(button(icon('refresh')+' Verificar agora',()=>runDiagnostics(),'btn primary'));else acts.append(button(icon('plus','btn-svg')+' Nova tarefa',()=>quickTaskSheet(),'btn primary nexo-heading-new-task'));if(ui.page.startsWith('project:')){const active=state.projects.find(p=>p.id===ui.page.slice(8));if(active){const fav=button(projectFavorite(active)?'★ Favorito':'☆ Favoritar',()=>projectFavoriteToggle(active),'btn nexo-project-heading-fav');fav.setAttribute('aria-pressed',String(projectFavorite(active)));acts.prepend(fav,button(icon('list')+' Salvar como modelo',()=>projectTemplatesModal(active.id),'btn'),button(icon('list')+' Editar projeto',()=>projectModal(active)));}}if(extra)acts.prepend(extra);wrap.append(left,acts);app.append(wrap);$('breadcrumb').innerHTML=`Meu espaço <span>/</span> ${safe(name)}`;}

/* FLIP leve: anima apenas deslocamentos entre posições existentes. */
function nexoFlip(selector,key,mutate){
 const canAnimate=!NEXO_REDUCE_MOTION()&&typeof Element!=='undefined'&&typeof Element.prototype.animate==='function';
 const before=new Map();
 if(canAnimate)document.querySelectorAll(selector).forEach(node=>{
  const id=node.dataset[key];if(id)before.set(id,node.getBoundingClientRect());
 });
 const result=mutate();
 if(!canAnimate||!before.size)return result;
 const moves=[];
 document.querySelectorAll(selector).forEach(node=>{
  const previous=before.get(node.dataset[key]);if(!previous)return;
  const current=node.getBoundingClientRect(),dx=previous.left-current.left,dy=previous.top-current.top;
  if(Math.abs(dx)<1&&Math.abs(dy)<1)return;
  if(Math.abs(dx)>window.innerWidth*1.5||Math.abs(dy)>window.innerHeight*2)return;
  moves.push({node,dx,dy});
 });
 if(moves.length>180)return result;
 requestAnimationFrame(()=>{
  for(const {node,dx,dy} of moves){
   if(!node.isConnected)continue;
   node.animate([{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'translate(0,0)'}],
    {duration:210,easing:'cubic-bezier(.2,.8,.2,1)'});
  }
 });
 return result;
}
function nexoPaintAfterChange(){
 if(ui.mode==='board'&&ui.page!=='dashboard'&&window.innerWidth>780)
  return nexoFlip('.kanban-flexible .board-card','kanbanTaskId',()=>render());
 if(ui.page==='dashboard')
  return nexoFlip('.nexo-chart-studio-card','widgetId',()=>render());
 return render();
}
function nexoSkeleton(kind='list',rows=5){
 const root=el('div','nexo-skeletons');
 root.setAttribute('role','status');root.setAttribute('aria-label','Carregando conteúdo');
 root.append(el('span','nexo-sr-only','Carregando conteúdo…'));
 for(let i=0;i<rows;i++){
  const item=el('div','nexo-skeleton'+(kind==='chart'?' nexo-skeleton-chart':''));
  item.setAttribute('aria-hidden','true');
  const small=el('span','nexo-skeleton-shape'),wide=el('span','nexo-skeleton-shape');
  small.style.width=(25+(i%3)*8)+'%';wide.style.width=(46+(i%3)*13)+'%';
  item.append(small,wide);root.append(item);
 }
 return root;
}
let suanLastPage='';
const suanSeen=new Map(),suanConfirmedNew=new Map(),suanMetricHistory=new Map();
function suanNew(kind,id){return (suanConfirmedNew.get(kind+':'+String(id))||0)>Date.now();}
function suanMarkNode(node,kind,id){if(suanNew(kind,id))node.classList.add('suan-new-confirmed');}
function suanCounter(node,label,value,scope=''){
 if(!Number.isSafeInteger(value))return;
 const key=ui.page+'|'+label+'|'+scope,previous=suanMetricHistory.get(key);
 suanMetricHistory.set(key,value);
 if(previous===undefined||previous===value||NEXO_REDUCE_MOTION()||document.hidden)return;
 const visual=el('span','suan-counter-visual',previous);
 visual.setAttribute('aria-hidden','true');
 const exact=el('span','nexo-sr-only',value);node.replaceChildren(visual,exact);
 let started=null;
 function frame(now){
  if(!node.isConnected)return;
  if(started===null)started=now;
  const t=Math.min(1,(now-started)/420);
  visual.textContent=String(t===1?value:Math.round(previous+(value-previous)*(1-Math.pow(1-t,3))));
  if(t<1&&!NEXO_REDUCE_MOTION()&&!document.hidden)requestAnimationFrame(frame);
  else node.textContent=String(value);
 }
 requestAnimationFrame(frame);
}
function suanMarkConfirmed(items,kind='task'){
 const ids=new Set(items.map(t=>String(t.id))),previous=suanSeen.get(kind);
 if(previous)for(const id of ids)if(!previous.has(id))suanConfirmedNew.set(kind+':'+id,Date.now()+1100);
 suanSeen.set(kind,ids);
 for(const [key,until] of suanConfirmedNew)if(until<Date.now()||(key.startsWith(kind+':')&&!ids.has(key.slice(kind.length+1))))suanConfirmedNew.delete(key);
}
function suanDecorate(root){
 const entered=suanLastPage!==ui.page;
 if(entered)suanLastPage=ui.page;
 if(entered||NEXO_REDUCE_MOTION()){
  root.querySelectorAll('.page-heading,.metric,.panel,.nexo-hub-card,.nexo-workspace-card,.nexo-special-category-card').forEach((node,i)=>{
   node.classList.add('suan-enter');node.style.setProperty('--suan-delay',Math.min(i,6)*35+'ms');
  });
 }
}
/* 3.4.0 · No celular o nome da tela e o compartilhar ficam na barra superior. */
const nexoPhone=window.matchMedia('(max-width:780px)');
function nexoMobileTopbar(root){document.querySelectorAll('.topbar .nexo-share-trigger').forEach(x=>x.remove());if(!nexoPhone.matches)return;const crumb=$('breadcrumb');if(crumb)crumb.textContent=titleInfo()[0];const share=root.querySelector('.nexo-share-trigger'),account=$('account-button');if(share&&account)account.before(share);}
nexoPhone.addEventListener?.('change',()=>{if(state.loaded)render();});
function render(transition=false){
 if(focusTimerInterval){clearInterval(focusTimerInterval);focusTimerInterval=null;}
 const paint=()=>{buildSidebar();syncMobileNav();$('header-date').textContent=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'long',day:'numeric',month:'long'}).format(new Date());const root=$('content');root.replaceChildren();if(ui.page==='dashboard')dashboard(root);else if(ui.page==='calendar')calendar(root);else if(ui.page==='upcoming')nexoUpcomingPage(root);else if(ui.page==='lists')nexoListsPage(root);else if(ui.page==='more')nexoMorePage(root);else if(ui.page==='reminders')nexoRemindersPage(root);else if(ui.page==='progress')nexoProgressPage(root);else if(ui.page==='appearance')nexoAppearancePage(root);else if(ui.page==='export')nexoExportPage(root);else if(ui.page==='projects')projectsOverview(root);else if(ui.page==='trash')trashPage(root);else if(ui.page==='diagnostics')diagnosticsPage(root);else if(ui.page==='special'||ui.page.startsWith('special-group:')||ui.page.startsWith('special:'))specialPage(root);else taskList(root);suanDecorate(root);nexoMobileTopbar(root);};
 // No celular, a captura de tela da View Transition pode ocultar a barra fixa.
 if(transition&&state.loaded&&!window.matchMedia('(max-width:780px)').matches&&!NEXO_REDUCE_MOTION()&&typeof document.startViewTransition==='function'){
  try{document.startViewTransition(paint);return;}catch(e){/* Fallback para navegadores antigos */ }
 }
 paint();
}
function scoped(skipChip=false){let tasks=[...state.tasks];switch(ui.page){case'today':tasks=tasks.filter(t=>!done(t)&&((iso(t.prazo)&&iso(t.prazo)<=day())||iso(t.meu_dia_data)===day()));break;case'important':tasks=tasks.filter(important);break;case'planned':tasks=tasks.filter(t=>iso(t.prazo));break;case'upcoming':tasks=tasks.filter(t=>!done(t)&&iso(t.prazo)>day()&&(!ui.upDay||iso(t.prazo)===ui.upDay)).sort((a,b)=>iso(a.prazo).localeCompare(iso(b.prazo))||nexoByHour(a,b));break;case'completed':tasks=tasks.filter(done);break;default:if(ui.page.startsWith('project:'))tasks=tasks.filter(t=>String(t.projeto_id)===ui.page.slice(8));}
 if(!skipChip&&ui.chip&&!ui.page.startsWith('project:'))tasks=tasks.filter(t=>ui.chip==='__none'?!t.projeto_id:String(t.projeto_id)===ui.chip);
 if(ui.search){const semAcento=v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR'),q=semAcento(ui.search);tasks=tasks.filter(t=>semAcento([t.titulo,t.descricao,t.etiquetas,project(t)?.nome].join(' ')).includes(q));}
 if(ui.filter==='open')tasks=tasks.filter(t=>!done(t));if(ui.filter==='done')tasks=tasks.filter(done);if(ui.filter==='overdue')tasks=tasks.filter(t=>!done(t)&&iso(t.prazo)&&iso(t.prazo)<day());
 if(ui.sort==='title')tasks.sort((a,b)=>String(a.titulo).localeCompare(String(b.titulo),'pt-BR'));else if(ui.sort==='due')tasks.sort((a,b)=>(iso(a.prazo)||'9999').localeCompare(iso(b.prazo)||'9999'));else if(ui.page==='today')tasks.sort((a,b)=>{const ad=iso(a.prazo),bd=iso(b.prazo);return (ad||'9999').localeCompare(bd||'9999')||asPriority(a)-asPriority(b);});else tasks.sort((a,b)=>String(b.criado_em||'').localeCompare(String(a.criado_em||'')));
 return tasks;}
function metric(label,value,note,color){const e=el('div','metric');e.innerHTML=`<div class="metric-label"><i style="background:${color}"></i>${safe(label)}</div><div class="metric-value">${safe(value)}</div><div class="metric-note">${safe(note)}</div>`;suanCounter(e.querySelector('.metric-value'),label,value,note);return e;}
function panel(title,subtitle,right){const p=el('section','panel'),h=el('div','panel-header'),l=el('div');l.innerHTML=`<h2 class="panel-title">${safe(title)}</h2><div class="panel-subtitle">${safe(subtitle)}</div>`;h.append(l);if(right){const r=el('span','period-pill',right);h.append(r);}p.append(h);return p;}
// Painel livre: os widgets guardam preferências apenas neste navegador.
const DASH_KEY='nexo.tasks.dashboard.v2';
const WIDGETS={trend:'Produtividade',status:'Andamento',projects:'Progresso por projeto',weeklyProjects:'Conclusões por projeto · semana',priorities:'Prioridades',upcoming:'Próximas tarefas',overdue:'Atrasadas',shopping:'Compras por lista',finance:'Metas financeiras',routines:'Rotinas cadastradas',focus:'Foco semanal'};
const DEFAULT_WIDGETS=[{id:'a',kind:'trend',type:'line'},{id:'b',kind:'status',type:'donut'},{id:'c',kind:'projects',type:'bar'},{id:'d',kind:'priorities',type:'bar'},{id:'e',kind:'upcoming',type:'list'},{id:'f',kind:'focus',title:'Foco',type:'bar',width:'wide',days:7}];
let dashboardPrefs={widgets:DEFAULT_WIDGETS.map(w=>({...w})),project:'',days:14};
try {const x=JSON.parse(suanStorage.getItem(DASH_KEY)||'{}'); if(x&&Array.isArray(x.widgets)) dashboardPrefs={widgets:x.widgets.filter(w=>w&&WIDGETS[w.kind]&&typeof w==='object').slice(0,15),project:String(x.project||''),days:[7,14,30,90].includes(+x.days)?+x.days:14};}catch(e){}
function saveDashboard(){try{suanStorage.setItem(DASH_KEY,JSON.stringify(dashboardPrefs));}catch(e){}}
let focusSummary=null,focusLoading=false,focusError='',focusFetchedAt=0,focusTimerInterval=null;
try{
 if(suanStorage.getItem('nexo.tasks.focus-widget.migrated.v1')!=='1'){
  if(!dashboardPrefs.widgets.some(w=>w.kind==='focus')&&dashboardPrefs.widgets.length<15)dashboardPrefs.widgets.push({id:'f',kind:'focus',title:'Foco',type:'bar',width:'wide',days:7});
  suanStorage.setItem('nexo.tasks.focus-widget.migrated.v1','1');saveDashboard();
 }
}catch(e){}
let dashboardOrganizing=false;
function widgetWidth(w){return w.width==='wide'?'wide':'half';}
function widgetsDragReorder(from,to){if(!dashboardOrganizing||from===to||from<0||to<0)return;const rows=dashboardPrefs.widgets;const [moved]=rows.splice(from,1);rows.splice(to,0,moved);saveDashboard();render();}

function dashboardItems(){return dashboardPrefs.project?state.tasks.filter(t=>String(t.projeto_id)===String(dashboardPrefs.project)):state.tasks;}
// Visual Atlas adaptado a Apps Script (JavaScript + SVG + conic-gradient).
// Contagens permanecem inteiras; compras/finanças usam reais com conversão em centavos só para formatar.
const ATLAS_COLORS=['#477ed0','#61a5e9','#2264ad','#84bddb','#7d8ed8','#74a3c6','#4670ba','#9bc9ef'];
const ATLAS_BRL=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const ATLAS_INT=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});
const ATLAS_COMPACT=new Intl.NumberFormat('pt-BR',{notation:'compact',maximumFractionDigits:1});
function suanChartDetail(w,d,unit,denominator){
 const dialog=showModal((w.title||WIDGETS[w.kind]||'Gráfico')+' · '+d.label);
 const records=d.records,fmtValue=v=>unit==='money'?ATLAS_BRL.format(v):String(v);
 const box=el('section','suan-chart-detail');
 const stats=el('div','suan-detail-stats');
 stats.append(metric('Total do recorte',fmtValue(d.value),'Valor do gráfico', 'var(--accent)'));
 if(records){stats.append(metric('Registros',records.length,'Registros que compõem o recorte','var(--accent)'));if(records.length)stats.append(metric('Média',unit==='money'?ATLAS_BRL.format(d.value/records.length):new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(d.value/records.length),'Total / quantidade','var(--accent)'));}
 box.append(stats);
 if(denominator>0&&d.value>=0){const pct=el('p','suan-detail-percentage',(100*d.value/denominator).toLocaleString('pt-BR',{maximumFractionDigits:2})+'% do total de '+fmtValue(denominator));box.append(pct);}
 if(!records){box.append(el('p','help-text','Este indicador é fornecido de forma agregada. Os registros individuais não estão disponíveis neste recorte.'));dialog.append(box);return;}
 const [field,search]=formField('Buscar registros');search.placeholder='Nome do registro';field.classList.add('suan-detail-search');
 const [fromField,from]=formField('De','','date'),[toField,to]=formField('Até','','date');
 const filters=el('div','suan-detail-filter-grid');filters.append(field,fromField,toField);
 const list=el('div','suan-detail-list'),result=el('p','suan-detail-filter-summary');result.setAttribute('role','status');
 const timeline=el('details');timeline.open=true;const summary=el('summary','','Registros em ordem cronológica');timeline.append(summary,list);
 let filtered=records;
 const normalized=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
 function paint(){
  const invalid=Boolean(from.value&&to.value&&from.value>to.value);
  to.setCustomValidity(invalid?'A data final deve ser igual ou posterior à inicial.':'');
  to.setAttribute('aria-invalid',String(invalid));
  filtered=invalid?[]:records.filter(r=>normalized(r.label).includes(normalized(search.value))&&(!from.value||(r.date&&r.date>=from.value))&&(!to.value||(r.date&&r.date<=to.value)));
  filtered=[...filtered].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  list.replaceChildren();for(const r of filtered){const row=el('div','suan-detail-row');row.append(el('strong','',r.label),el('small','',r.date||'Sem data'),el('span','',fmtValue(r.value)));list.append(row);}
  if(!filtered.length)list.append(el('p','help-text',invalid?'Corrija o intervalo de datas.':'Nenhum registro neste recorte.'));
  const total=filtered.reduce((n,r)=>n+Number(r.value),0);result.textContent=filtered.length+' registros filtrados · Total: '+fmtValue(total);
 }
 search.oninput=paint;from.oninput=paint;to.oninput=paint;paint();
 const exportBtn=button(icon('download')+' Exportar recorte',()=>{const csv=v=>{let s=String(v??'');if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};const rows=['Registro;Data;Valor',...filtered.map(r=>[csv(r.label),csv(r.date),csv(r.value)].join(';'))];const url=URL.createObjectURL(new Blob(['\ufeff'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));const link=el('a');link.href=url;link.download='nexo-recorte-'+day()+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),500);},'btn');
 box.append(filters,result,exportBtn,timeline);dialog.append(box);
}
function suanTaskRecords(tasks,dateKey='prazo'){return tasks.map(t=>({label:t.titulo,date:dateKey==='concluido_em'?nexoLocalDateTime(t.concluido_em):iso(t[dateKey]),value:1})).sort((a,b)=>String(b.date).localeCompare(String(a.date)));}
function atlasChart(w,labels,rawValues,unit='count',groups=null){
 const wrap=el('div','atlas-plot');let type=['bar','line','area','pie','donut'].includes(w.type)?w.type:'bar';
 const data=labels.map((label,i)=>({label:String(label??''),value:Number(rawValues[i])||0,records:groups?groups[i]:null})).filter(d=>Number.isFinite(d.value)).slice(0,36);
 const fmtVal=v=>unit==='money'?ATLAS_BRL.format(Math.round(v*100)/100):ATLAS_INT.format(v);
 const nonzero=data.some(d=>d.value!==0);
 if(!data.length||!nonzero){wrap.append(el('p','atlas-no-data','Ainda não há valores para este gráfico.'));return wrap;}
 if((type==='donut'||type==='pie')&&data.some(d=>d.value<0)){type='bar';wrap.append(el('p','atlas-note','Valores com sinais diferentes: distribuição apresentada em barras para preservar os valores.'));}
 const denominator=data.every(d=>d.value>=0)?data.reduce((n,d)=>n+d.value,0):0;
 const inspect=d=>suanChartDetail(w,d,unit,denominator);
 const attach=(node,d)=>{node.setAttribute('role','button');node.setAttribute('tabindex','0');node.setAttribute('aria-label','Detalhar '+d.label+': '+fmtVal(d.value));node.classList.add('suan-chart-target');node.addEventListener('click',()=>inspect(d));node.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();inspect(d);}});};
 const legend=el('div','atlas-legend');
 if(type==='donut'||type==='pie'){
   const slices=data.filter(d=>d.value>0);const total=slices.reduce((n,d)=>n+d.value,0);
   if(!total){wrap.append(el('p','atlas-no-data','Não há valores positivos para este gráfico.'));return wrap;}
   let offset=0;const stops=[];const dist=el('div','atlas-dist');const circle=el('div','atlas-circle');circle.setAttribute('role','img');circle.setAttribute('aria-label',slices.map(d=>d.label+': '+fmtVal(d.value)).join('; '));
   slices.forEach((d,i)=>{const color=ATLAS_COLORS[i%ATLAS_COLORS.length],begin=offset/total*100;offset+=d.value;stops.push(`${color} ${begin.toFixed(4)}% ${(offset/total*100).toFixed(4)}%`);const r=el('div','atlas-legend-item');const dot=el('i');dot.style.background=color;r.append(dot,el('span','',d.label),el('strong','',fmtVal(d.value)));attach(r,d);legend.append(r);});
   circle.addEventListener('click',event=>{const rect=circle.getBoundingClientRect(),dx=event.clientX-rect.left-rect.width/2,dy=event.clientY-rect.top-rect.height/2;if(Math.hypot(dx,dy)>rect.width/2||(type==='donut'&&event.target.closest('.atlas-hole')))return;const angle=(Math.atan2(dx,-dy)*180/Math.PI+360)%360;let sum=0;for(const d of slices){sum+=360*d.value/total;if(angle<sum){inspect(d);break;}}});
   circle.style.background='conic-gradient('+stops.join(',')+')';circle.classList.add('suan-distribution');const ring=el('span','suan-orbit');ring.setAttribute('aria-hidden','true');circle.append(ring);
   if(type==='donut'){const hole=el('div','atlas-hole');hole.append(el('small','','Total'),el('strong','',fmtVal(total)));circle.append(hole);}
   dist.append(circle,legend);wrap.append(dist);
   if(data.some(d=>d.value<0))wrap.append(el('p','atlas-note','Valores negativos não entram na distribuição circular.'));
 }else{
   const W=530,H=258,L=60,R=24,T=24,B=51,pW=W-L-R,pH=H-T-B;
   const low=Math.min(0,...data.map(d=>d.value)),high=Math.max(0,...data.map(d=>d.value));
   const lower=low<0?low*1.12:0,upper=high>0?high*1.12:1;
   const x=i=>L+pW*(i+0.5)/data.length;const y=v=>T+pH-(v-lower)/(upper-lower)*pH;const zero=y(0);
   const width=Math.max(2,Math.min(32,pW/data.length*.68));const ns='http://www.w3.org/2000/svg';
   const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('class','atlas-svg');svg.setAttribute('role','group');svg.setAttribute('aria-label',w.title||'Gráfico: '+(w.kind||''));
   function node(tag,attrs={},txt){const e=document.createElementNS(ns,tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,String(v)));if(txt!==undefined)e.textContent=String(txt);return e;}
   for(let i=0;i<=4;i++){const value=upper-(upper-lower)*i/4,yy=y(value);svg.append(node('line',{x1:L,y1:yy,x2:W-R,y2:yy,class:'atlas-gridline'}),node('text',{x:L-8,y:yy+4,'text-anchor':'end',class:'atlas-axis'},ATLAS_COMPACT.format(value)));}
   if(low<0)svg.append(node('line',{x1:L,y1:zero,x2:W-R,y2:zero,class:'atlas-zero-line'}));
   const coords=data.map((d,i)=>[x(i),y(d.value)]);const path=coords.map(([px,py],i)=>(i?'L':'M')+px.toFixed(2)+' '+py.toFixed(2)).join(' ');
   if(type==='area')svg.append(node('path',{d:path+` L${coords[coords.length-1][0]} ${zero} L${coords[0][0]} ${zero} Z`,class:'atlas-area-fill'}));
   if(type==='line'||type==='area')svg.append(node('path',{d:path,class:'atlas-line'}));
   data.forEach((d,i)=>{const [cx,cy]=coords[i];const tip=d.label+': '+fmtVal(d.value);
    if(type==='bar'){const rect=node('rect',{x:cx-width/2,y:Math.min(cy,zero),width,height:Math.max(.6,Math.abs(cy-zero)),rx:4,class:'atlas-bar'+(d.value<0?' is-negative':'')});rect.append(node('title',{},tip));attach(rect,d);svg.append(rect);}
    else{const dot=node('circle',{cx,cy,r:4,class:'atlas-point'});dot.append(node('title',{},tip));attach(dot,d);svg.append(dot);}
    const labelEvery=Math.max(1,Math.ceil(data.length/Math.min(8,Math.floor(pW/65))));
    if(i%labelEvery===0||i===data.length-1&&data.length%labelEvery>1){const maxChars=data.length>8?8:13,label=d.label.length>maxChars?d.label.slice(0,maxChars-1)+'…':d.label;const labelNode=node('text',{x:cx,y:H-16,'text-anchor':'middle',class:'atlas-axis atlas-xlabel'},label);labelNode.append(node('title',{},d.label));svg.append(labelNode);}
   });
   wrap.append(svg);const key=el('div','atlas-series-key');const dot=el('i');key.append(dot,el('span','',unit==='money'?'Valor (R$)':'Quantidade'));wrap.append(key);
 }
 const details=el('details','atlas-details');const summary=el('summary','','Ver dados detalhados');const table=el('table','atlas-data-table'),thead=el('thead'),tr=el('tr');tr.append(el('th','','Categoria'),el('th','','Valor'));thead.append(tr);const tbody=el('tbody');data.forEach(d=>{const r=el('tr');const cell=el('td');cell.append(button(safe(d.label),()=>inspect(d),'suan-chart-table-link'));const value=el('td');value.append(button(safe(fmtVal(d.value)),()=>inspect(d),'suan-chart-table-link'));r.append(cell,value);tbody.append(r);});table.append(thead,tbody);details.append(summary,table);wrap.append(details);return wrap;
}
function chartTimeline(tasks,w,days){const values=[];for(let i=days-1;i>=0;i--){const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-i);const key=day(d);const records=suanTaskRecords(tasks.filter(t=>done(t)&&nexoLocalDateTime(t.concluido_em)===key),'concluido_em');values.push({key,n:records.length,records});}return atlasChart(w,values.map(x=>fmt(x.key)),values.map(x=>x.n),'count',values.map(x=>x.records));}
function chartSelected(w,labels,values,unit='count',groups=null){return atlasChart(w,labels,values,unit,groups);}
function widgetProjectTasks(w,base){return w.project?state.tasks.filter(t=>String(t.projeto_id)===String(w.project)):base;}

function nexoFocusDuration(seconds,clock=false){
 const total=Math.max(0,Math.floor(Number(seconds)||0)),hours=Math.floor(total/3600),minutes=Math.floor((total%3600)/60),secs=total%60;
 if(clock)return [hours,minutes,secs].map(n=>String(n).padStart(2,'0')).join(':');
 return hours?hours+' h '+String(minutes).padStart(2,'0')+' min':minutes+' min';
}
async function nexoLoadFocusSummary(){
 if(focusLoading)return;
 focusLoading=true;focusError='';
 try{focusSummary=await api('getFocusSummary');focusFetchedAt=Date.now();}
 catch(error){focusError=error?.message||String(error);}
 finally{focusLoading=false;if(ui.page==='dashboard')render();}
}
async function nexoFocusAction(action){
 if(focusLoading)return;
 focusLoading=true;focusError='';
 if(ui.page==='dashboard')render();
 try{
  const result=action==='start'?await api('startFocusSession'):await api('stopFocusSession',{id:focusSummary?.active?.id||''});
  focusSummary=await api('getFocusSummary');focusFetchedAt=Date.now();
  toast(action==='start'?(result?.alreadyActive?'Já havia uma sessão de foco ativa.':'Sessão de foco iniciada.'):result?.alreadyStopped?'A sessão já havia sido finalizada.':'Tempo de foco registrado.');
 }catch(error){focusError=error?.message||String(error);toast(focusError,true);}
 finally{focusLoading=false;if(ui.page==='dashboard')render();}
}
function nexoFocusWidget(){
 if(!focusLoading&&!focusError&&(!focusSummary||Date.now()-focusFetchedAt>30000))nexoLoadFocusSummary();
 const wrap=el('div','nexo-focus-widget');
 const total=el('div','nexo-focus-total');
 total.append(el('span','','Tempo total de foco nesta semana'),el('strong','',focusSummary?nexoFocusDuration(focusSummary.total_seconds):'—'));
 wrap.append(total);
 if(focusLoading&&!focusSummary){wrap.append(el('p','nexo-focus-message','Carregando seu histórico de foco…'));return wrap;}
 if(focusError&&!focusSummary){wrap.append(el('p','nexo-focus-error',focusError),button('Tentar novamente',nexoLoadFocusSummary,'btn'));return wrap;}
 const days=Array.isArray(focusSummary?.days)?focusSummary.days:[];
 const labels=days.map(item=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'short'}).format(new Date(item.date+'T12:00:00-03:00')).replace('.',''));
 const minutes=days.map(item=>Math.round((Number(item.seconds)||0)/60*10)/10);
 if(minutes.some(value=>value>0))wrap.append(atlasChart({type:'bar',title:'Tempo de foco por dia'},labels,minutes));
 else wrap.append(empty('Sem foco nesta semana','Inicie uma sessão para acompanhar seu tempo de concentração.'));
 const controls=el('div','nexo-focus-controls');
 if(focusSummary?.active){
  const active=focusSummary.active,started=Date.parse(active.started_at),base=Number(active.elapsed_seconds)||0;
  const startAt=Number.isFinite(started)?started:Date.now()-base*1000;
  const session=el('div','nexo-focus-session');
  session.append(el('span','nexo-focus-session-label','Sessão em andamento'));
  const timer=el('strong','nexo-focus-timer',nexoFocusDuration(base,true));
  session.append(timer);
  const update=()=>{if(!timer.isConnected){if(focusTimerInterval){clearInterval(focusTimerInterval);focusTimerInterval=null;}return;}timer.textContent=nexoFocusDuration(Math.max(0,Math.floor((Date.now()-startAt)/1000)),true);};
  focusTimerInterval=setInterval(update,1000);
  controls.append(session,button(icon('check')+' Finalizar foco',()=>nexoFocusAction('stop'),'btn primary'));
 }else{
  controls.append(button(icon('clock')+' Iniciar foco',()=>nexoFocusAction('start'),'btn primary'));
 }
 if(focusError)controls.append(el('small','nexo-focus-error',focusError));
 wrap.append(controls);
 return wrap;
}

function widgetContent(w,tasks){if(w.kind==='focus')return nexoFocusWidget();tasks=widgetProjectTasks(w,tasks);const open=tasks.filter(t=>!done(t)),statuses=STATUS.map(([id])=>tasks.filter(t=>t.status===id).length);
 if(['shopping','finance','routines'].includes(w.kind)&&!extraLoaded){const e=el('div','special-placeholder');e.append(el('p','special-muted',extraLoadError?'Não foi possível carregar estes dados: '+extraLoadError:'Carregando indicadores…'));if(!extraLoadError)e.append(nexoSkeleton('chart',2));if(extraLoadError)e.append(button('Tentar novamente',()=>loadExtras().then(render).catch(err=>{extraLoadError=err.message||String(err);render();}),'btn'));return e;}
 if(w.kind==='shopping'){const ls=state.extras.listas.filter(x=>x.tipo==='compras');return ls.length?chartSelected(w,ls.map(x=>x.nome),ls.map(x=>state.extras.itens.filter(i=>i.lista_id===x.id).reduce((n,i)=>n+Number(i.quantidade||0)*Number(i.preco||0),0)),'money',ls.map(x=>state.extras.itens.filter(i=>i.lista_id===x.id).map(i=>({label:i.nome,date:iso(i.data||i.prazo),value:Number(i.quantidade||0)*Number(i.preco||0)})))):empty('Sem listas de compras','Crie uma lista em Minhas listas.');}
 if(w.kind==='finance'){const ls=state.extras.listas.filter(x=>x.tipo==='financas');return ls.length?chartSelected(w,ls.map(x=>x.nome),ls.map(x=>state.extras.itens.filter(i=>i.lista_id===x.id).reduce((n,i)=>n+Number(i.valor_atual||0),0)),'money',ls.map(x=>state.extras.itens.filter(i=>i.lista_id===x.id).map(i=>({label:i.nome,date:iso(i.data||i.prazo),value:Number(i.valor_atual||0)})))):empty('Sem metas','Crie uma lista financeira.');}
 if(w.kind==='routines'){const ls=state.extras.listas.filter(x=>x.tipo==='rotinas');return ls.length?chartSelected(w,ls.map(x=>x.nome),ls.map(x=>state.extras.itens.filter(i=>i.lista_id===x.id).length),'count',ls.map(x=>state.extras.itens.filter(i=>i.lista_id===x.id).map(i=>({label:i.nome,date:iso(i.data||i.prazo),value:1})))):empty('Sem rotinas','Crie uma lista de rotinas.');}
 if(w.kind==='trend')return chartTimeline(tasks,w,[7,14,30,90].includes(+w.days)?+w.days:dashboardPrefs.days);
 if(w.kind==='status')return chartSelected(w,STATUS.map(x=>x[1]),statuses,'count',STATUS.map(([id])=>suanTaskRecords(tasks.filter(t=>t.status===id))));
 if(w.kind==='projects'){const ps=state.projects.filter(p=>!dashboardPrefs.project||String(p.id)===dashboardPrefs.project);return ps.length?chartSelected(w,ps.map(p=>p.nome),ps.map(p=>tasks.filter(t=>t.projeto_id===p.id&&done(t)).length),'count',ps.map(p=>suanTaskRecords(tasks.filter(t=>t.projeto_id===p.id&&done(t)),'concluido_em'))):empty('Sem projetos','Crie um projeto para ver a evolução.');}
 if(w.kind==='weeklyProjects'){const summary=nexoWeeklyProgress(tasks),finished=tasks.filter(t=>done(t)&&t.concluido_em&&nexoLocalDateTime(t.concluido_em)>=summary.from&&nexoLocalDateTime(t.concluido_em)<=summary.until),groups=state.projects.map(p=>({name:p.nome,count:finished.filter(t=>String(t.projeto_id)===String(p.id)).length,records:suanTaskRecords(finished.filter(t=>String(t.projeto_id)===String(p.id)),'concluido_em')})).filter(x=>x.count>0).sort((a,b)=>b.count-a.count);return groups.length?chartSelected(w,groups.map(x=>x.name),groups.map(x=>x.count),'count',groups.map(x=>x.records)):empty('Sem conclusões nesta semana','As tarefas concluídas por projeto aparecerão aqui.');}
 if(w.kind==='priorities')return chartSelected(w,['Urgente','Alta','Média','Baixa'],[1,2,3,4].map(p=>open.filter(t=>asPriority(t)===p).length),'count',[1,2,3,4].map(p=>suanTaskRecords(open.filter(t=>asPriority(t)===p))));
 if(w.kind==='overdue'){const late=open.filter(t=>iso(t.prazo)&&iso(t.prazo)<day());return late.length?chartSelected(w,['Atrasadas','Em dia'],[late.length,open.length-late.length],'count',[suanTaskRecords(late),suanTaskRecords(open.filter(t=>!late.includes(t)))]):empty('Nenhuma tarefa atrasada','Tudo certo com seus prazos.');}
 if(w.kind==='upcoming'){const box=el('div');const upcoming=[...open].sort((a,b)=>(iso(a.prazo)||'9999').localeCompare(iso(b.prazo)||'9999')).slice(0,6);if(!upcoming.length)box.append(empty('Tudo em dia','Adicione tarefas para acompanhar.'));else upcoming.forEach(t=>box.append(recentTask(t)));return box;}
 return el('div');}

/* Painel inspirado no Chart Studio do Atlas: grade de 12 colunas, medidas livres
   e posições persistidas localmente. Nenhum registro do Google Sheets é alterado. */
const NEXO_DASH_COLUMNS=60,NEXO_DASH_ROW=19;
function dashboardWidth(w){const n=Number(w.widthColumns);return 5*(Number.isInteger(n)&&n>=4&&n<=12?n:widgetWidth(w)==='wide'?12:6);}
function dashboardHeight(w){const n=Number(w.heightPx);return Number.isFinite(n)?Math.min(798,Math.max(285,Math.round(n/19)*19)):380;}
function dashboardRect(w){return {id:w.id,x:Number.isInteger(w.gridX)?w.gridX:0,y:Number.isInteger(w.gridY)?w.gridY:0,width:dashboardWidth(w),height:Math.ceil(dashboardHeight(w)/NEXO_DASH_ROW)};}
function dashboardOverlaps(a,b){return a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;}
function dashboardFindSpace(used,id,x,y,width,height){
 x=Math.max(0,Math.min(NEXO_DASH_COLUMNS-width,Math.round(x)));y=Math.max(0,Math.min(1500,Math.round(y)));
 const busy=used.filter(b=>b.id!==id),free=(xx,yy)=>!busy.some(b=>dashboardOverlaps({id,x:xx,y:yy,width,height},b));
 if(free(x,y))return {x,y};
 for(let radius=1;radius<800;radius++){
  for(let dy=0;dy<=radius;dy++){
   const yy=y+dy;if(yy>1500)break;
   for(let xx=0;xx<=NEXO_DASH_COLUMNS-width;xx++){
    const delta=Math.abs(xx-x)+dy;
    if(delta!==radius)continue;
    if(free(xx,yy))return {x:xx,y:yy};
   }
  }
 }
 return {x:0,y:Math.max(0,...busy.map(b=>b.y+b.height))};
}
function dashboardPrepareLayout(){
 const used=[];let changed=false;
 dashboardPrefs.widgets.forEach((w,i)=>{
  const width=dashboardWidth(w),height=Math.ceil(dashboardHeight(w)/NEXO_DASH_ROW);
  const wantedX=Number.isInteger(w.gridX)?w.gridX:(i%2)*30;
  const wantedY=Number.isInteger(w.gridY)?w.gridY:0;
  const spot=dashboardFindSpace(used,w.id,wantedX,wantedY,width,height);
  if(w.gridX!==spot.x||w.gridY!==spot.y){w.gridX=spot.x;w.gridY=spot.y;changed=true;}
  used.push({...spot,id:w.id,width,height});
 });
 if(changed)saveDashboard();
}
function dashboardPosition(id,x,y,widthOverride=null,heightOverride=null){
 const w=dashboardPrefs.widgets.find(item=>item.id===id);if(!w)return;
 const width=widthOverride??dashboardWidth(w),heightPx=heightOverride??dashboardHeight(w),rows=Math.ceil(heightPx/NEXO_DASH_ROW);
 const occupied=dashboardPrefs.widgets.filter(item=>item.id!==id).map(dashboardRect);
 const spot=dashboardFindSpace(occupied,id,x,y,width,rows);
 Object.assign(w,{gridX:spot.x,gridY:spot.y,widthColumns:width/5,heightPx,width:width===60?'wide':'half'});
 saveDashboard();nexoFlip('.nexo-chart-studio-card','widgetId',()=>render());
}
function dashboardResizeGrip(grid,p,w){
 const grip=el('button','nexo-chart-resize');grip.type='button';grip.title='Arraste para ajustar largura e altura';grip.setAttribute('aria-label','Redimensionar gráfico '+(w.title||WIDGETS[w.kind]));
 grip.innerHTML='↘';
 grip.onpointerdown=e=>{
  if(!dashboardOrganizing||e.button!==0||window.innerWidth<=780)return;
  e.preventDefault();e.stopPropagation();
  const original={x:e.clientX,y:e.clientY,width:dashboardWidth(w),height:dashboardHeight(w)};
  const cell=Math.max(1,grid.getBoundingClientRect().width/NEXO_DASH_COLUMNS);
  const preview=el('span','nexo-chart-size-preview',(original.width/5)+'/12 · '+original.height+'px');p.append(preview);
  let proposedWidth=original.width,proposedHeight=original.height;
  const move=event=>{
   proposedWidth=Math.max(20,Math.min(60,Math.round((original.width+(event.clientX-original.x)/cell)/5)*5));
   proposedHeight=Math.max(285,Math.min(798,Math.round((original.height+event.clientY-original.y)/19)*19));
   p.style.gridColumnEnd='span '+proposedWidth;
   p.style.gridRowEnd='span '+Math.ceil(proposedHeight/NEXO_DASH_ROW);
   preview.textContent=(proposedWidth/5)+'/12 · '+proposedHeight+'px';
  };
  const finish=()=>{
   document.removeEventListener('pointermove',move);
   document.removeEventListener('pointerup',finish);
   document.removeEventListener('pointercancel',finish);
   dashboardPosition(w.id,w.gridX||0,w.gridY||0,proposedWidth,proposedHeight);
  };
  document.addEventListener('pointermove',move);
  document.addEventListener('pointerup',finish);
  document.addEventListener('pointercancel',finish);
 };
 return grip;
}

function nexoWeeklyProgress(tasks){
 const base=parseDate(day());
 const from=day(new Date(base.getFullYear(),base.getMonth(),base.getDate()-6));
 const until=day();
 const next=day(new Date(base.getFullYear(),base.getMonth(),base.getDate()+6));
 const finishedRows=tasks.filter(t=>done(t)&&t.concluido_em&&nexoLocalDateTime(t.concluido_em)>=from&&nexoLocalDateTime(t.concluido_em)<=until);
 const finished=finishedRows.length;
 const openDue=tasks.filter(t=>!done(t)&&iso(t.prazo)&&iso(t.prazo)>=from&&iso(t.prazo)<=until).length;
 const upcoming=tasks.filter(t=>!done(t)&&iso(t.prazo)&&iso(t.prazo)>=until&&iso(t.prazo)<=next).length;
 const overdue=tasks.filter(t=>!done(t)&&iso(t.prazo)&&iso(t.prazo)<until).length;
 const denominator=finished+openDue;
 const byDay={};
 finishedRows.forEach(t=>{const date=nexoLocalDateTime(t.concluido_em);byDay[date]=(byDay[date]||0)+1;});
 const mostDate=Object.keys(byDay).sort((a,b)=>byDay[b]-byDay[a]||a.localeCompare(b))[0]||'';
 const mostProductiveDay=mostDate?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'long'}).format(new Date(mostDate+'T12:00:00-03:00')).replace(/^./,x=>x.toLocaleUpperCase('pt-BR')):'—';
 return {finished,upcoming,overdue,from,until,completionRate:denominator?Math.round(finished/denominator*100):null,mostProductiveDay};
}
function nexoWeeklyPanel(tasks){
 const summary=nexoWeeklyProgress(tasks);
 const section=el('section','nexo-weekly-summary');
 section.setAttribute('aria-label','Resumo dos últimos sete dias');
 const top=el('div','nexo-weekly-heading');
 top.append(el('strong','','Seu ritmo nesta semana'),el('small','','Últimos 7 dias · '+fmt(summary.from)+' até '+fmt(summary.until)));
 section.append(top);
 const cards=el('div','nexo-weekly-cards');
 const metrics=[
  metric('Concluídas',summary.finished,'Nos últimos 7 dias','#4f95e7'),
  metric('Próximas',summary.upcoming,'Com prazo nos próximos 7 dias','#6389cf'),
  metric('Atrasadas',summary.overdue,'Pendentes antes de hoje','#d68070'),
  metric('Taxa de conclusão',summary.completionRate===null?'—':summary.completionRate+'%','Concluídas + pendentes com prazo na semana','#5b9b83'),
  metric('Dia mais produtivo',summary.mostProductiveDay,'Maior número de conclusões','#6389cf')
 ];
 metrics.forEach((card,index)=>{card.classList.add('nexo-weekly-metric','nexo-weekly-metric-'+(index+1));cards.append(card);});
 section.append(cards);
 return section;
}
function dashboard(app){
 heading(app);
 const tasks=dashboardItems(),open=tasks.filter(t=>!done(t)),completed=tasks.filter(done),late=open.filter(t=>iso(t.prazo)&&iso(t.prazo)<day());
 const toolbar=el('div','dash-toolbar atlas-studio-toolbar'),intro=el('div');
 intro.append(el('strong','','Estúdio de gráficos'),el('small','',dashboardOrganizing?'Arraste pelo ícone de pontos. Redimensione pelo canto do cartão.':'Personalize gráficos e acompanhe os indicadores do Nexo.'));
 const controls=el('div','dash-controls'),proj=el('select','select-input'),period=el('select','select-input');
 proj.append(new Option('Todos os projetos',''));state.projects.forEach(p=>proj.append(new Option(p.nome,p.id)));proj.value=dashboardPrefs.project;
 proj.setAttribute('aria-label','Filtrar painel por projeto');proj.onchange=()=>{dashboardPrefs.project=proj.value;saveDashboard();render();};
 [7,14,30,90].forEach(n=>period.append(new Option(n+' dias',String(n))));period.value=String(dashboardPrefs.days);
 period.onchange=()=>{dashboardPrefs.days=+period.value;saveDashboard();render();};
 const organize=button(dashboardOrganizing?icon('check')+' Concluir organização':icon('board')+' Organizar gráficos',()=>{dashboardOrganizing=!dashboardOrganizing;render();},dashboardOrganizing?'btn primary':'btn');
 organize.setAttribute('aria-pressed',String(dashboardOrganizing));
 controls.append(proj,period,organize,button(icon('plus')+' Novo gráfico',()=>addDashboardWidget(),'btn primary'));
 toolbar.append(intro,controls);app.append(toolbar);
 const strip=el('div','stats-strip');
 strip.append(metric('Em aberto',open.length,'Tarefas não concluídas','#3a79d9'),metric('Concluídas',completed.length,'No período total','#3679c4'),metric('Vencidas',late.length,'Revisar prazos','#729be1'),metric('Conclusão',tasks.length?Math.round(completed.length/tasks.length*100)+'%':'0%','Percentual concluído','#7fa9ea'));
 app.append(strip,nexoWeeklyPanel(tasks));
 dashboardPrepareLayout();
 const grid=el('div','nexo-chart-studio'+(dashboardOrganizing?' nexo-chart-studio-editing':''));
 grid.setAttribute('aria-label','Painel de gráficos personalizável');
 dashboardPrefs.widgets.forEach((w,i)=>{
  const p=panel(w.title||WIDGETS[w.kind],w.kind==='trend'?'Conclusões diárias':'Indicadores e registros');
  p.classList.add('dashboard-widget','nexo-chart-studio-card');
  p.dataset.widgetId=w.id;
  p.style.gridColumn=(w.gridX+1)+' / span '+dashboardWidth(w);
  p.style.gridRow=(w.gridY+1)+' / span '+Math.ceil(dashboardHeight(w)/NEXO_DASH_ROW);
  const head=p.querySelector('.panel-header');
  if(dashboardOrganizing){
   const ops=el('div','widget-ops nexo-studio-actions');
   const drag=el('button','nexo-chart-drag','⠿');drag.type='button';drag.draggable=true;
   drag.title='Arraste para mover o gráfico';drag.setAttribute('aria-label','Arrastar gráfico '+(w.title||WIDGETS[w.kind]));
   drag.ondragstart=e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-nexo-chart',w.id);p.classList.add('is-dragging');};
   drag.ondragend=()=>p.classList.remove('is-dragging');
   const edit=button(icon('dots'),()=>editDashboardWidget(w),'widget-action');
   edit.title='Configurar gráfico';edit.setAttribute('aria-label','Configurar '+(w.title||WIDGETS[w.kind]));
   const remove=button(icon('x'),()=>{if(!confirm('Excluir este gráfico do painel?'))return;dashboardPrefs.widgets.splice(i,1);saveDashboard();render();},'widget-action danger-widget');
   remove.title='Remover gráfico';remove.setAttribute('aria-label','Remover '+(w.title||WIDGETS[w.kind]));
   const movePrev=button('↑',()=>moveDashboardWidget(i,-1),'widget-action nexo-studio-mobile-move');
   movePrev.title='Mover gráfico para cima';movePrev.setAttribute('aria-label','Mover '+(w.title||WIDGETS[w.kind])+' para cima');movePrev.disabled=i===0;
   const moveNext=button('↓',()=>moveDashboardWidget(i,1),'widget-action nexo-studio-mobile-move');
   moveNext.title='Mover gráfico para baixo';moveNext.setAttribute('aria-label','Mover '+(w.title||WIDGETS[w.kind])+' para baixo');moveNext.disabled=i===dashboardPrefs.widgets.length-1;
   ops.append(drag,movePrev,moveNext,edit,remove);head.append(ops);p.append(dashboardResizeGrip(grid,p,w));
  }
  const body=el('div','nexo-chart-body');body.append(widgetContent(w,tasks));p.append(body);
  grid.append(p);
 });
 if(dashboardOrganizing){
  grid.ondragover=e=>{if(e.dataTransfer?.types.includes('application/x-nexo-chart')){e.preventDefault();e.dataTransfer.dropEffect='move';grid.classList.add('is-dropping');}};
  grid.ondragleave=e=>{if(!grid.contains(e.relatedTarget))grid.classList.remove('is-dropping');};
  grid.ondrop=e=>{
   const id=e.dataTransfer?.getData('application/x-nexo-chart');if(!id)return;
   e.preventDefault();grid.classList.remove('is-dropping');
   const w=dashboardPrefs.widgets.find(item=>item.id===id);if(!w)return;
   if(window.innerWidth<=1050){
    const target=e.target.closest('.nexo-chart-studio-card');
    const to=dashboardPrefs.widgets.findIndex(x=>x.id===target?.dataset.widgetId);
    const from=dashboardPrefs.widgets.findIndex(x=>x.id===id);
    if(from>=0&&to>=0&&to!==from)widgetsDragReorder(from,to);
    return;
   }
   const rect=grid.getBoundingClientRect();
   const unit=Math.max(1,rect.width/NEXO_DASH_COLUMNS);
   const x=Math.round((e.clientX-rect.left)/unit-dashboardWidth(w)/2);
   const y=Math.round((e.clientY-rect.top)/NEXO_DASH_ROW-3);
   dashboardPosition(id,x,y);
  };
 }
 if(!dashboardPrefs.widgets.length)grid.append(empty('Seu painel está vazio','Clique em Novo gráfico para montar o painel.'));
 app.append(grid);
 if(dashboardOrganizing){
  const hint=el('div','nexo-studio-hint','Grade pontilhada · arraste pelos pontos · redimensione pelo canto inferior direito. As posições ficam salvas neste navegador.');
  app.append(hint);
 }
}
function editDashboardWidget(w){const modal=showModal('Configurar gráfico');const box=el('div','dashboard-editor');
 const field=(label,options,value)=>{const row=el('label','form-field');row.append(el('span','',label));const sel=el('select','form-select');options.forEach(([val,text])=>sel.append(new Option(text,val)));sel.value=String(value||'');row.append(sel);box.append(row);return sel;};
 const titleWrap=el('label','form-field');titleWrap.append(el('span','','Título do gráfico'));const titleInput=el('input','form-input');titleInput.maxLength=80;titleInput.value=w.title||WIDGETS[w.kind];titleWrap.append(titleInput);box.append(titleWrap);
 const kind=field('Dados / indicador',Object.entries(WIDGETS).map(([id,name])=>[id,name]),w.kind);
 const type=field('Visualização',[['bar','Barras'],['line','Linha'],['area','Área'],['donut','Rosca'],['pie','Pizza'],['list','Lista']],w.type||'bar');
 const days=field('Período do gráfico',[[7,'7 dias'],[14,'14 dias'],[30,'30 dias'],[90,'90 dias']].map(([v,l])=>[String(v),l]),String(w.days||dashboardPrefs.days));
 const projects=[['','Todos os projetos'],...state.projects.map(p=>[String(p.id),p.nome])];const project=field('Projeto',projects,w.project||'');
 const width=field('Largura',[['4','Compacto (4/12)'],['6','Médio (6/12)'],['8','Amplo (8/12)'],['12','Completo (12/12)']],String(dashboardWidth(w)/5));
 const height=field('Altura',[['285','Compacta · 285 px'],['380','Padrão · 380 px'],['475','Alta · 475 px'],['608','Muito alta · 608 px']],String(dashboardHeight(w)));
 const normalize=()=>{const isList=kind.value==='upcoming';type.disabled=isList;type.value=isList?'list':type.value==='list'?'bar':type.value;days.disabled=!['trend','overdue','status','projects','priorities'].includes(kind.value);};kind.onchange=normalize;normalize();
 modal.append(box);const actions=el('div','modal-footer');actions.append(button('Cancelar',hideModal),button('Salvar gráfico',()=>{w.title=titleInput.value.trim().slice(0,80)||WIDGETS[kind.value];w.kind=kind.value;w.type=kind.value==='upcoming'?'list':type.value;w.days=Number(days.value);w.project=project.value;w.widthColumns=Number(width.value);w.heightPx=Number(height.value);w.width=w.widthColumns===12?'wide':'half';delete w.gridX;delete w.gridY;saveDashboard();hideModal(true);render();if(['shopping','finance','routines'].includes(w.kind)&&!extraLoaded)loadExtras().then(render).catch(e=>{extraLoadError=e.message||String(e);render();});},'btn primary'));modal.append(actions);
}
function moveDashboardWidget(i,d){const j=i+d;if(j<0||j>=dashboardPrefs.widgets.length)return;[dashboardPrefs.widgets[i],dashboardPrefs.widgets[j]]=[dashboardPrefs.widgets[j],dashboardPrefs.widgets[i]];saveDashboard();render();}
function addDashboardWidget(){const modal=showModal('Adicionar gráfico');modal.append(el('p','help-text','Escolha os dados. Depois ajuste visualização, período, projeto e tamanho pelo botão Organizar.'));const options=el('div','widget-palette');Object.entries(WIDGETS).forEach(([kind,name])=>{const b=button(name,()=>{dashboardPrefs.widgets.push({id:String(Date.now())+'-'+Math.random().toString(36).slice(2),kind,title:name,type:kind==='trend'?'line':kind==='upcoming'?'list':'bar',width:kind==='trend'?'wide':'half',days:dashboardPrefs.days,project:''});saveDashboard();hideModal(true);render();if(['shopping','finance','routines'].includes(kind)&&!extraLoaded)loadExtras().then(render).catch(e=>{extraLoadError=e.message||String(e);render();});},'widget-choice');options.append(b);});modal.append(options);}
function progressBar(label,n,total,color){const r=el('div','bar-row'),track=el('div','bar-track'),fill=el('div','bar-fill');fill.style.width=Math.round((n/(total||1))*100)+'%';if(color)fill.style.background=color;track.append(fill);r.append(el('div','bar-label',label),track,el('div','bar-value',total===n&&total>0?'100%':n+'/'+(total||0)));return r;}
function trendSVG(){const wrap=el('div');const n=14, data=[];for(let i=n-1;i>=0;i--){const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-i);const key=day(d);data.push({key,n:state.tasks.filter(t=>done(t)&&nexoLocalDateTime(t.concluido_em)===key).length});}
 const max=Math.max(4,...data.map(x=>x.n)),W=580,H=216,L=28,R=13,T=18,B=32,PW=W-L-R,PH=H-T-B;const pt=data.map((d,i)=>[L+i*PW/(n-1),T+PH-d.n/max*PH]);const path=pt.map(([x,y],i)=>(i?'L':'M')+x.toFixed(1)+','+y.toFixed(1)).join(' ');const shape=path+` L${pt[n-1][0]},${T+PH} L${L},${T+PH} Z`;const lines=[0,1,2,3,4].map(i=>{const y=T+i*PH/4;return `<line class="chart-gridline" x1="${L}" y1="${y}" x2="${W-R}" y2="${y}"/><text class="chart-axis" x="${L-7}" y="${y+3}" text-anchor="end">${Math.round(max*(4-i)/4)}</text>`;}).join('');const labels=data.filter((d,i)=>i%3===0||i===n-1).map(d=>{const i=data.indexOf(d);return `<text class="chart-axis" x="${pt[i][0]}" y="${H-9}" text-anchor="middle">${fmt(d.key)}</text>`;}).join('');const points=pt.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="3" fill="#2563eb"><title>${data[i].n} concluída(s) em ${fmt(data[i].key)}</title></circle>`).join('');
 wrap.innerHTML=`<svg class="chart-svg" role="img" aria-label="Gráfico de tarefas concluídas nos últimos quatorze dias" viewBox="0 0 ${W} ${H}">${lines}<path class="chart-fill" d="${shape}"/><path class="chart-line" d="${path}"/>${points}${labels}</svg><div class="legend"><span><i style="background:#3b82f6"></i>Tarefas concluídas por dia</span></div>`;return wrap;}
function donut(){const wrap=el('div','donut-wrap');const groups=[{name:'A fazer',n:state.tasks.filter(t=>t.status==='pendente').length,color:'#729bdc'},{name:'Em andamento',n:state.tasks.filter(t=>t.status==='em_andamento').length,color:'#3b82f6'},{name:'Concluídas',n:state.tasks.filter(done).length,color:'#174c98'}];const total=Math.max(1,state.tasks.length),radius=56,c=2*Math.PI*radius;let off=0;const circles=groups.map(g=>{const length=(g.n/total)*c;const s=`<circle cx="80" cy="80" r="${radius}" fill="none" stroke="${g.color}" stroke-width="17" stroke-dasharray="${length} ${c-length}" stroke-dashoffset="${-off}" transform="rotate(-90 80 80)"><title>${g.name}: ${g.n}</title></circle>`;off+=length;return s;}).join('');const svg=el('div');svg.innerHTML=`<svg class="donut-svg" viewBox="0 0 160 160" role="img" aria-label="Distribuição das tarefas por status"><circle cx="80" cy="80" r="${radius}" fill="none" stroke="#dfe9f7" stroke-width="17"/>${circles}<text x="80" y="78" font-family="Manrope" font-size="24" font-weight="800" fill="var(--chart-strong)" text-anchor="middle">${state.tasks.length}</text><text x="80" y="96" font-size="9" fill="var(--chart-muted)" text-anchor="middle">tarefas</text></svg>`;const legend=el('div','donut-legend');groups.forEach(g=>{const r=el('div');r.innerHTML=`<span class="legend-name"><i style="width:8px;height:8px;border-radius:2px;background:${g.color};display:inline-block"></i>${g.name}</span><b>${g.n}</b>`;legend.append(r);});wrap.append(svg,legend);return wrap;}
function recentTask(t){const row=el('div','recent-row'),check=el('input','small-check');check.type='checkbox';check.checked=done(t);check.setAttribute('aria-label','Concluir '+t.titulo);check.onchange=()=>toggleTask(t,check.checked);const title=el('span','recent-title',t.titulo),meta=el('span','recent-meta',fmt(t.prazo)||project(t)?.nome||'Sem prazo');row.append(check,title,meta,button(icon('chev'),()=>taskModal(t),'mini-icon'));return row;}
function empty(title,sub){const e=el('div','empty');e.innerHTML=`<div class="empty-illustration">${icon('check')}</div><h3>${safe(title)}</h3><p>${safe(sub)}</p>`;return e;}
function taskList(app){if(ui.page==='today'){ui.mode='list';heading(app,nexoSeg('Vista de hoje','today',[['list','Lista'],['agenda','Agenda']]));const view=el('div');view.id='tasks-container';app.append(view);if(nexoPlanner().today==='agenda')nexoAgenda(view);else drawTaskView();return;}heading(app);if(ui.page==='upcoming'){ui.mode='list';const view=el('div');view.id='tasks-container';app.append(view);drawTaskView();return;}if(ui.page==='today'){app.append(nexoWeeklyPanel(state.tasks));const overdue=state.tasks.filter(t=>!done(t)&&iso(t.prazo)&&iso(t.prazo)<day()).length;if(overdue){const notice=el('div','today-alert');notice.append(el('strong','',overdue+' '+(overdue===1?'tarefa atrasada':'tarefas atrasadas')),el('span','','Revise os prazos antes de planejar o dia.'));app.append(notice);}}const toolbar=el('div','task-tools'),left=el('div','tool-left'),right=el('div','tool-right');const search=el('input','search-input');search.placeholder='Buscar tarefas…';search.value=ui.search;search.setAttribute('aria-label','Buscar tarefas');let searchDelay;search.oninput=()=>{ui.search=search.value;clearTimeout(searchDelay);searchDelay=setTimeout(()=>{if(search.isConnected)drawTaskView();},110);};const filter=el('select','select-input');[['all','Todas'],['open','Em aberto'],['done','Concluídas'],['overdue','Vencidas']].forEach(([value,label])=>filter.append(new Option(label,value)));filter.setAttribute('aria-label','Filtrar tarefas');filter.value=ui.filter;filter.onchange=()=>{ui.filter=filter.value;drawTaskView();};const sort=el('select','select-input');[['recent','Mais recentes'],['due','Por prazo'],['title','Por nome']].forEach(([value,label])=>sort.append(new Option(label,value)));sort.setAttribute('aria-label','Ordenar tarefas');sort.value=ui.sort;sort.onchange=()=>{ui.sort=sort.value;drawTaskView();};
 const segments=el('div','segmented');segments.id='view-segments';left.append(search,filter);right.append(sort,segments,button(icon('download','btn-svg')+' CSV',exportCSV,'btn'));toolbar.append(left,right);app.append(toolbar);
 const composer=el('div','task-composer'),text=el('input');text.id='new-task-input';text.placeholder='Adicionar uma tarefa…';text.maxLength=200;text.setAttribute('aria-label','Nova tarefa');const add=button(icon('plus','btn-svg')+' Adicionar',async()=>{const title=text.value.trim();if(!title){text.focus();toast('Digite o nome da tarefa antes de adicionar.',true);return;}add.disabled=true;const ok=await action('upsertTask',{titulo:title,status:'pendente',prioridade:4,projeto_id:ui.page.startsWith('project:')?ui.page.slice(8):'',meu_dia_data:ui.page==='today'?day():''});if(ok){document.getElementById('new-task-input')?.focus();}else{add.disabled=false;}},'btn primary');text.onkeydown=e=>{if(e.key==='Enter')add.click();};composer.append(el('span','add-symbol','＋'),text,add);app.append(composer);const view=el('div');view.id='tasks-container';app.append(view);drawTaskView();if(ui.page.startsWith('project:')){projectLinkedLists(app);projectWorkspace(app);}}
let taskListRenderToken=0;
function drawTaskView(){taskListRenderToken++;const region=$('tasks-container');if(!region)return;region.replaceChildren();const segments=$('view-segments');if(segments){segments.replaceChildren(button(icon('list')+' Lista',()=>setView('list'),ui.mode==='list'?'active':''),button(icon('board')+' Kanban',()=>setView('board'),ui.mode==='board'?'active':''));[...segments.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(ui.mode===(i?'board':'list'))));}
 nexoProjectChips(region);const data=scoped();if(ui.mode==='board'){renderBoard(region,data);return;}const list=el('div','list-panel'),head=el('div','list-head');head.innerHTML='<span>TAREFA</span><span>PROJETO</span><span>PRAZO</span><span></span>';list.append(head);if(!data.length)list.append(ui.page==='today'?empty('Dia livre','Nada pendente para hoje. Toque em + para criar uma tarefa.'):ui.page==='upcoming'?empty('Nada nos próximos dias','Tarefas com data futura aparecem aqui.'):empty('Nada por aqui','Crie uma tarefa ou ajuste os filtros para começar.'));else if(data.length<=100&&ui.sort!=='title'){
  const groups=ui.page==='upcoming'?[...new Set(data.map(t=>iso(t.prazo)))].map(d=>[d,nexoDayLabel(d)]):NEXO_GROUPS;
  const buckets=new Map(groups.map(([k])=>[k,[]]));data.forEach(t=>buckets.get(ui.page==='upcoming'?iso(t.prazo):nexoTaskGroup(t)).push(t));
  const used=groups.filter(([k])=>buckets.get(k).length);
  used.forEach(([key,label])=>{const items=buckets.get(key).map((t,i)=>[t,i]).sort((a,b)=>nexoByHour(a[0],b[0])||a[1]-b[1]).map(x=>x[0]);
   if(used.length>1||ui.page==='upcoming'){const collapsed=ui.collapsed.has(key);const h=button('',()=>{ui.collapsed.has(key)?ui.collapsed.delete(key):ui.collapsed.add(key);drawTaskView();},'nexo-group-head'+(key==='late'?' is-late':''));h.dataset.group=key;h.setAttribute('aria-expanded',String(!collapsed));h.append(el('span','nexo-group-title',label),el('span','nexo-group-count',String(items.length)));h.insertAdjacentHTML('beforeend',icon('chev','nexo-group-chev'));list.append(h);if(collapsed)return;}
   items.forEach(t=>list.append(taskRow(t)));});
 }else if(data.length<=100)data.forEach(t=>list.append(taskRow(t)));
 else{
  // Renderização progressiva real: evita criar centenas de linhas fora da tela.
  const token=taskListRenderToken;
  const status=el('div','nexo-list-load-more');
  const more=button('Mostrar mais tarefas',()=>appendBatch(),'btn');
  const count=el('small','nexo-list-progress');
  status.append(count,more);
  let cursor=0,observer=null,scheduled=false;
  const appendBatch=()=>{
   if(token!==taskListRenderToken||!list.isConnected)return;
   const chunk=document.createDocumentFragment(),end=Math.min(cursor+60,data.length);
   while(cursor<end)chunk.append(taskRow(data[cursor++]));
   list.append(chunk);
   count.textContent=cursor+' de '+data.length+' tarefas';
   const finished=cursor>=data.length;
   status.hidden=finished;
   if(finished&&observer){observer.disconnect();observer=null;}
  };
  region.append(list,status);
  appendBatch();
  if(cursor<data.length&&typeof IntersectionObserver==='function'){
   observer=new IntersectionObserver(entries=>{
    if(!entries.some(e=>e.isIntersecting)||scheduled||token!==taskListRenderToken)return;
    scheduled=true;
    requestAnimationFrame(()=>{
     scheduled=false;
     appendBatch();
    });
   },{rootMargin:'220px 0px'});
   observer.observe(status);
  }
  return;
 }
 region.append(list);}
function projectLinkedLists(app){
 const projectId=ui.page.slice(8),section=el('section','nexo-hub-section nexo-project-linked-lists');
 const header=el('div','nexo-hub-section-header');
 header.append(el('h2','nexo-hub-section-title','Listas vinculadas'));
 const add=button(icon('plus')+' Criar lista',()=>specialListModal('compras',null,projectId),'btn nexo-hub-new-list');
 header.append(add);section.append(header);
 if(!extraLoaded){
  section.append(el('p','special-muted',extraLoadError||'Carregando listas deste projeto…'));
 }else{
  const items=state.extras.listas.filter(list=>String(list.projeto_id||'')===String(projectId));
  if(!items.length)section.append(el('p','special-muted','Nenhuma lista vinculada. Edite uma lista na página Projetos para associá-la a este projeto.'));
  else{
   const grid=el('div','project-overview nexo-hub-grid');
   items.forEach(list=>grid.append(specialProjectCard(list)));
   section.append(grid);
  }
 }
 app.append(section);
}

async function loadProjectWorkspace(projectId,force=false){
 if(!projectId)return null;
 if(projectWorkspaceLoading[projectId])return projectWorkspaceLoading[projectId];
 if(projectWorkspaceCache[projectId]&&!force)return projectWorkspaceCache[projectId];
 projectWorkspaceLoading[projectId]=api('getProjectWorkspace',projectId).then(data=>{
  projectWorkspaceCache[projectId]=data;return data;
 }).finally(()=>{delete projectWorkspaceLoading[projectId];});
 return projectWorkspaceLoading[projectId];
}
async function refreshProjectWorkspace(projectId){
 try{await loadProjectWorkspace(projectId,true);if(ui.page==='project:'+projectId)render();}
 catch(error){toast(error.message||'Não foi possível atualizar o projeto.',true);}
}
function projectWorkspace(app){
 const projectId=ui.page.slice(8),data=projectWorkspaceCache[projectId];
 const section=el('section','nexo-project-workspace');
 const head=el('div','nexo-workspace-heading');
 head.append(el('h2','','Central do projeto'),el('span','nexo-workspace-caption','Marcos · dependências · referências · atividade'));
 section.append(head);
 if(!data){
  const loading=el('p','nexo-workspace-empty',projectWorkspaceLoading[projectId]?'Carregando recursos do projeto…':'Preparando a central do projeto…');
  section.append(loading);app.append(section);
  loadProjectWorkspace(projectId,true).then(()=>{if(ui.page==='project:'+projectId)render();}).catch(error=>{if(ui.page==='project:'+projectId){section.replaceChildren(el('p','nexo-workspace-error',error.message||'Não foi possível carregar os recursos.'));}});
  return;
 }
 const milestones=el('section','nexo-workspace-card'),milestoneHead=el('div','nexo-workspace-card-head');
 const doneCount=data.milestones.filter(x=>x.status==='concluido').length;
 milestoneHead.append(el('h3','','Marcos do projeto'),el('span','nexo-workspace-count',doneCount+'/'+data.milestones.length+' concluídos'),button('+ Marco',()=>projectMilestoneModal(projectId),'btn primary'));
 milestones.append(milestoneHead);
 if(!data.milestones.length)milestones.append(el('p','nexo-workspace-empty','Adicione marcos para dividir o projeto em entregas maiores.'));
 else data.milestones.forEach(item=>{
  const row=el('div','nexo-workspace-row'),main=el('div','nexo-workspace-row-main'),title=el('strong','',item.titulo);
  const meta=el('small','',([['pendente','Pendente'],['em_andamento','Em andamento'],['concluido','Concluído']].find(x=>x[0]===item.status)?.[1]||'Pendente')+(item.prazo?' · '+fmt(item.prazo):''));
  main.append(title,meta);row.append(main);
  row.append(button(item.status==='concluido'?'✓':'Editar',()=>projectMilestoneModal(projectId,item),'btn'));
  row.append(button(icon('trash'),async()=>{if(!confirm('Remover este marco?'))return;try{await api('deleteProjectMilestone',item.id);await refreshProjectWorkspace(projectId);}catch(e){toast(e.message||'Falha ao remover marco.',true);}},'icon-btn danger'));
  milestones.append(row);
 });
 section.append(milestones);
 const dependencies=el('section','nexo-workspace-card'),depHead=el('div','nexo-workspace-card-head');
 depHead.append(el('h3','','Dependências'),el('span','nexo-workspace-count',data.dependencies.length+' vínculos'));
 dependencies.append(depHead);
 const depForm=el('div','nexo-workspace-form'),taskSelect=el('select','form-select'),dependsSelect=el('select','form-select');
 taskSelect.setAttribute('aria-label','Tarefa que depende');dependsSelect.setAttribute('aria-label','Tarefa necessária primeiro');
 taskSelect.append(new Option('Tarefa que depende de outra',''));dependsSelect.append(new Option('Precisa ser concluída antes',''));
 data.tasks.forEach(t=>{taskSelect.append(new Option(t.titulo,t.id));dependsSelect.append(new Option(t.titulo,t.id));});
 const addDep=button('Adicionar dependência',async()=>{
  if(!taskSelect.value||!dependsSelect.value){toast('Selecione as duas tarefas.',true);return;}
  addDep.disabled=true;
  try{await api('saveTaskDependency',{projeto_id:projectId,tarefa_id:taskSelect.value,depende_de_id:dependsSelect.value});await refreshProjectWorkspace(projectId);}
  catch(e){toast(e.message||'Não foi possível criar a dependência.',true);}
  finally{addDep.disabled=false;}
 },'btn');
 depForm.append(taskSelect,dependsSelect,addDep);dependencies.append(depForm);
 if(!data.dependencies.length)dependencies.append(el('p','nexo-workspace-empty','Nenhuma tarefa depende de outra.'));
 data.dependencies.forEach(edge=>{
  const task=data.tasks.find(x=>x.id===edge.tarefa_id),required=data.tasks.find(x=>x.id===edge.depende_de_id);
  if(!task||!required)return;
  const row=el('div','nexo-workspace-row'),main=el('div','nexo-workspace-row-main');
  main.append(el('strong','',task.titulo),el('small','','Aguarda: '+required.titulo));
  row.append(main,button(icon('x'),async()=>{try{await api('deleteTaskDependency',edge.id);await refreshProjectWorkspace(projectId);}catch(e){toast(e.message||'Falha ao remover dependência.',true);}},'icon-btn'));
  dependencies.append(row);
 });
 section.append(dependencies);
 const references=el('section','nexo-workspace-card'),refHead=el('div','nexo-workspace-card-head');
 refHead.append(el('h3','','Arquivos e referências'),el('span','nexo-workspace-count',data.references.length+' links'),button('+ Link',()=>projectReferenceModal(projectId),'btn primary'));
 references.append(refHead);
 if(!data.references.length)references.append(el('p','nexo-workspace-empty','Guarde links do Drive, GitHub, documentos e materiais de apoio.'));
 data.references.forEach(ref=>{
  const row=el('div','nexo-workspace-row'),main=el('div','nexo-workspace-row-main'),a=el('a','nexo-workspace-link',ref.titulo);
  a.href=ref.url;a.target='_blank';a.rel='noopener noreferrer';
  main.append(a,el('small','',ref.tipo+(ref.descricao?' · '+ref.descricao:'')));
  row.append(main,button(icon('trash'),async()=>{if(!confirm('Remover esta referência?'))return;try{await api('deleteProjectReference',ref.id);await refreshProjectWorkspace(projectId);}catch(e){toast(e.message||'Falha ao remover link.',true);}},'icon-btn danger'));
  references.append(row);
 });
 section.append(references);
 const activity=el('section','nexo-workspace-card'),activityHead=el('div','nexo-workspace-card-head');
 activityHead.append(el('h3','','Atividade recente'),el('span','nexo-workspace-count','Últimos 30 registros'));
 activity.append(activityHead);
 if(!data.activity.length)activity.append(el('p','nexo-workspace-empty','As alterações deste projeto aparecerão aqui conforme você trabalhar.'));
 data.activity.slice(0,12).forEach(event=>{
  const row=el('div','nexo-workspace-activity'),copy=el('div','nexo-workspace-row-main');
  copy.append(el('strong','',event.descricao),el('small','',event.tipo.replaceAll('_',' ')+' · '+new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(event.criado_em))));
  row.append(el('span','nexo-workspace-activity-dot','•'),copy);activity.append(row);
 });
 section.append(activity);app.append(section);
}
function projectMilestoneModal(projectId,item=null){
 const modal=showModal(item?'Editar marco':'Novo marco'),[title,t]=formField('Nome do marco',item?.titulo||''),[description,d]=formField('Descrição',item?.descricao||'','textarea'),[due,date]=formField('Prazo',item?.prazo||'','date'),[statusField,status]=formField('Status',item?.status||'pendente','select');
 [['pendente','Pendente'],['em_andamento','Em andamento'],['concluido','Concluído']].forEach(([v,l])=>status.append(new Option(l,v)));
 const form=el('div','nexo-workspace-modal-form');form.append(title,description,due,statusField);modal.append(form);
 footer(modal,()=>{if(!t.value.trim()){t.focus();return;}return (async()=>{try{await api('saveProjectMilestone',{id:item?.id,projeto_id:projectId,titulo:t.value,descricao:d.value,prazo:date.value,status:status.value});hideModal(true);await refreshProjectWorkspace(projectId);}catch(e){toast(e.message||'Não foi possível salvar o marco.',true);}})();});
 nexoAutoFocus(t,30);
}
function projectReferenceModal(projectId){
 const modal=showModal('Adicionar referência'),[title,t]=formField('Título',''),[url,u]=formField('Link HTTPS',''),[typeField,type]=formField('Tipo','drive','select'),[description,d]=formField('Observação','');
 [['drive','Google Drive'],['github','GitHub'],['documento','Documento'],['outro','Outro']].forEach(([v,l])=>type.append(new Option(l,v)));
 const [taskField,task]=formField('Vincular a uma tarefa (opcional)','','select');task.append(new Option('Projeto inteiro',''));state.tasks.filter(x=>String(x.projeto_id)===projectId).forEach(x=>task.append(new Option(x.titulo,x.id)));
 const form=el('div','nexo-workspace-modal-form');form.append(title,url,typeField,description,taskField);modal.append(form);
 footer(modal,()=>{if(!t.value.trim()||!u.value.trim()){toast('Informe o título e o link.',true);return;}return (async()=>{try{await api('saveProjectReference',{projeto_id:projectId,titulo:t.value,url:u.value,tipo:type.value,descricao:d.value,tarefa_id:task.value});hideModal(true);await refreshProjectWorkspace(projectId);}catch(e){toast(e.message||'Não foi possível salvar a referência.',true);}})();});
 nexoAutoFocus(t,30);
}
function projectTemplatesModal(sourceProjectId=''){
 const modal=showModal('Modelos de projeto'),intro=el('p','nexo-workspace-caption','Salve a estrutura de um projeto e reutilize-a em novas iniciativas.');
 const [templateName,name]=formField('Nome do modelo',''),[projectField,source]=formField('Projeto de origem',sourceProjectId,'select'),[newName,newProjectName]=formField('Nome do novo projeto','');
 source.append(new Option('Selecione um projeto',''));state.projects.forEach(p=>source.append(new Option(p.nome,p.id)));source.value=sourceProjectId||'';
 const [templateField,select]=formField('Modelo salvo','','select');select.append(new Option('Selecione um modelo',''));
 const status=el('p','nexo-workspace-status','Carregando modelos…');
 const actions=el('div','nexo-workspace-form');
 const save=button('Salvar estrutura como modelo',async()=>{
  if(!source.value||!name.value.trim()){toast('Escolha um projeto e dê um nome ao modelo.',true);return;}
  save.disabled=true;try{await api('saveProjectTemplate',{projeto_id:source.value,nome:name.value});await refreshTemplates();status.textContent='Modelo salvo. Ele inclui tarefas em aberto e marcos.';}
  catch(e){status.textContent=e.message||'Não foi possível salvar o modelo.';}finally{save.disabled=false;}
 },'btn primary');
 const create=button('Criar projeto pelo modelo',async()=>{
  if(!select.value||!newProjectName.value.trim()){toast('Escolha um modelo e informe o nome do novo projeto.',true);return;}
  create.disabled=true;try{
   const result=await api('createProjectFromTemplate',{template_id:select.value,nome:newProjectName.value});
   const fresh=await api('getBootstrap');state.projects=fresh.projects;state.tasks=fresh.tasks;state.steps=fresh.steps;state.kanbanBoards=fresh.kanbanBoards||[];
   hideModal(true);projectWorkspaceCache={};navigate('project:'+result.id);
   toast('Projeto criado com '+result.taskCount+' tarefa(s) e '+result.milestoneCount+' marco(s).');
  }catch(e){status.textContent=e.message||'Não foi possível criar o projeto.';}finally{create.disabled=false;}
 },'btn primary');
 const remove=button('Excluir modelo',async()=>{
  if(!select.value||!confirm('Excluir este modelo?'))return;
  try{await api('deleteProjectTemplate',select.value);await refreshTemplates();status.textContent='Modelo excluído.';}catch(e){status.textContent=e.message||'Falha ao excluir modelo.';}
 },'btn');
 actions.append(save,create,remove);
 modal.append(intro,templateName,projectField,templateField,newProjectName,actions,status);
 async function refreshTemplates(){
  try{projectTemplatesCache=await api('getProjectTemplates');select.replaceChildren(new Option('Selecione um modelo',''));projectTemplatesCache.forEach(x=>select.append(new Option(x.nome,x.id)));status.textContent=projectTemplatesCache.length+' modelo(s) disponível(is).';}
  catch(e){status.textContent=e.message||'Não foi possível carregar os modelos.';}
 }
 refreshTemplates();nexoAutoFocus(name,30);
}

/* 3.0: hora e repetição. Regras: diaria, semanal, mensal[:dia], anual[:dia], dias:0..6 (0 = domingo). */
const NEXO_WEEKDAYS=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
function nexoHourOf(t){const m=/^(\d{2}):(\d{2})$/.exec(String(t?.hora||'').replace(/^'/,''));return m?m[0]:'';}
function nexoRepeatBase(rule){const r=String(rule||'');return r.startsWith('dias:')?'dias':r.split(':')[0];}
function nexoRepeatDays(rule){const r=String(rule||'');return r.startsWith('dias:')?r.slice(5).split(',').map(Number).filter(n=>n>=0&&n<=6):[];}
function nexoRepeatLabel(rule){const base=nexoRepeatBase(rule);if(base==='diaria')return 'Todo dia';if(base==='semanal')return 'Toda semana';if(base==='mensal')return 'Todo mês';if(base==='anual')return 'Todo ano';if(base==='dias'){const d=nexoRepeatDays(rule);if(d.join()==='1,2,3,4,5')return 'Seg a sex';if(d.join()==='0,6')return 'Fim de semana';if(d.length===7)return 'Todo dia';return d.map(x=>NEXO_WEEKDAYS[x]).join(', ');}return '';}
function nexoRepeatRule(base,days){if(base==='dias'){const d=[...new Set(days)].sort();return d.length?'dias:'+d.join(','):'';}return ['diaria','semanal','mensal','anual'].includes(base)?base:'';}
function nexoTaskMeta(t){const meta=el('span','nexo-task-meta'),hour=nexoHourOf(t),rule=nexoRepeatLabel(t.repeticao);if(hour){const h=el('span','nexo-meta-hour');h.innerHTML=icon('clock');h.append(document.createTextNode(hour));h.setAttribute('aria-label','Hora '+hour);meta.append(h);}if(rule){const r=el('span','nexo-meta-repeat');r.innerHTML=icon('repeat');r.append(document.createTextNode(rule));r.setAttribute('aria-label','Repete: '+rule);meta.append(r);}const rem=String(t.lembrete??'');if(hour&&rem!==''&&!done(t)){const b=el('span','nexo-meta-reminder');b.innerHTML=icon('bell');b.append(document.createTextNode(nxReminderText(t)));b.setAttribute('aria-label','Lembrete: '+nxReminderText(t));meta.append(b);}const pj=project(t);if(pj&&ui.page!=='project:'+pj.id){const pm=el('span','nexo-meta-project');const dot=el('i','nexo-project-dot');dot.style.background=/^#[0-9a-f]{6}$/i.test(pj.cor||'')?pj.cor:'var(--accent)';pm.append(dot,document.createTextNode(pj.nome));meta.append(pm);}return meta.childElementCount?meta:null;}
/* Grupos da lista: Atrasadas, Hoje, Amanhã, Próximos dias, Sem data, Concluídas. */
function nexoTaskGroup(t){if(done(t))return 'done';const d=iso(t.prazo),today=day();if(!d)return iso(t.meu_dia_data)===today?'today':'nodate';if(d<today)return 'late';if(d===today)return 'today';if(d===nexoAddDays(today,1))return 'tomorrow';return 'later';}
const NEXO_GROUPS=[['late','Atrasadas'],['today','Hoje'],['tomorrow','Amanhã'],['later','Próximos dias'],['nodate','Sem data'],['done','Concluídas']];
function nexoByHour(a,b){const ah=nexoHourOf(a),bh=nexoHourOf(b);if(ah&&bh)return ah.localeCompare(bh);if(ah)return -1;if(bh)return 1;return 0;}
function nexoProjectChips(region){
 if(ui.page.startsWith('project:'))return;
 const base=scoped(true),open=base.filter(t=>!done(t)),counts=new Map();open.forEach(t=>{const k=String(t.projeto_id||'');counts.set(k,(counts.get(k)||0)+1);});
 const ids=[...counts.keys()].filter(Boolean).filter(id=>state.projects.some(p=>String(p.id)===id));
 if(ui.chip&&!ids.includes(ui.chip)&&!(ui.chip==='__none'&&counts.get('')))ui.chip='';
 if(!ids.length)return;
 const bar=el('div','nexo-project-chips');bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Filtrar por projeto');
 const chip=(value,label,count,color)=>{const b=button('',()=>{ui.chip=ui.chip===value&&value?'':value;drawTaskView();},'nexo-project-chip'+(ui.chip===value?' is-on':''));if(color){const dot=el('i','nexo-project-dot');dot.style.background=color;b.append(dot);}b.append(el('span','',label),el('span','nexo-project-count',String(count)));b.setAttribute('aria-pressed',String(ui.chip===value));b.dataset.chip=value||'all';return b;};
 bar.append(chip('','Todas',open.length));
 ids.sort((a,b)=>(counts.get(b)-counts.get(a))||String(project({projeto_id:a})?.nome||'').localeCompare(String(project({projeto_id:b})?.nome||''),'pt-BR')).forEach(id=>{const p=state.projects.find(x=>String(x.id)===id);bar.append(chip(id,p.nome,counts.get(id),/^#[0-9a-f]{6}$/i.test(p.cor||'')?p.cor:'var(--accent)'));});
 if(counts.get(''))bar.append(chip('__none','Pessoal',counts.get('')));
 region.append(bar);
}
/* ===== 3.0 Etapa 1.5 · Uso rápido ===== */
function nexoDayLabel(d){const today=day();if(d===nexoAddDays(today,1))return 'Amanhã · '+fmt(d,true);return fmt(d,true);}
function nexoNextMonday(){const today=day(),wd=new Date(today+'T12:00:00').getDay();return nexoAddDays(today,wd===0?8:(wd===1?7:8-wd));}
function nexoSetDue(t,date,label){const before={prazo:iso(t.prazo),meu_dia_data:iso(t.meu_dia_data)};const changes={prazo:date};if(before.meu_dia_data&&before.meu_dia_data!==date)changes.meu_dia_data='';if(enqueueWrite('patchTask',{id:t.id,changes},{close:false,notify:false}))toast(label,false,()=>enqueueWrite('patchTask',{id:t.id,changes:before},{close:false,notify:false}));}
function nexoPostpone(t){const d=nexoAddDays(day(),1);nexoSetDue(t,d,'Adiada para amanhã.');}
function nexoTaskMenu(t){
 const modal=showModal(t.titulo);modal.classList.add('nexo-action-sheet');$('modal-layer').classList.add('nexo-quick-layer','nexo-action-layer');
 const list=el('div','nexo-action-list');list.setAttribute('role','menu');
 const item=(ic,label,hint,fn,cls='')=>{const b=button(icon(ic)+'<span class="nexo-action-label">'+safe(label)+'</span>'+(hint?'<span class="nexo-action-hint">'+safe(hint)+'</span>':''),()=>{hideModal(true);fn();},'nexo-action-item '+cls);b.setAttribute('role','menuitem');list.append(b);return b;};
 const tomorrow=nexoAddDays(day(),1),monday=nexoNextMonday();
 item('arrow','Amanhã',fmt(tomorrow,true),()=>nexoSetDue(t,tomorrow,'Adiada para amanhã.'));
 item('calendar','Próxima semana',fmt(monday,true),()=>nexoSetDue(t,monday,'Movida para a próxima semana.'));
 const picker=el('input','nexo-quick-date-input');picker.type='date';picker.setAttribute('aria-label','Escolher data');picker.value=iso(t.prazo);
 picker.onchange=()=>{if(picker.value){hideModal(true);nexoSetDue(t,picker.value,'Data alterada para '+fmt(picker.value)+'.');}};
 const pick=button(icon('calendar')+'<span class="nexo-action-label">Escolher data</span>',()=>{try{picker.showPicker?picker.showPicker():picker.click();}catch(e){picker.focus();}},'nexo-action-item');pick.setAttribute('role','menuitem');list.append(pick,picker);
 item('star',important(t)?'Tirar dos importantes':'Marcar como importante','',()=>enqueueWrite('patchTask',{id:t.id,changes:{importante:!important(t)}},{close:false,notify:false}));
 item('dots','Abrir tarefa','',()=>quickTaskSheet({},t));
 item('trash','Excluir','',async()=>{const ok=await action('removeTask',t.id,{notify:false});if(ok)toast('Tarefa excluída.',false,()=>action('restoreTask',t.id,{notify:false}));},'is-danger');
 modal.append(list);queueMicrotask(()=>list.querySelector('button')?.focus({preventScroll:true}));return modal;
}
/* Deslizar (direita conclui, esquerda adia) e segurar (menu) em telas de toque. */
function nexoRowGestures(row,t){
 let sx=0,sy=0,dx=0,mode='',timer=null,under=null,suppress=false;
 const reset=()=>{clearTimeout(timer);timer=null;row.style.transform='';row.classList.remove('is-swiping');under?.remove();under=null;mode='';dx=0;};
 row.addEventListener('touchstart',e=>{if(e.touches.length!==1||e.target.closest('input,select,textarea'))return;sx=e.touches[0].clientX;sy=e.touches[0].clientY;mode='wait';timer=setTimeout(()=>{if(mode==='wait'){mode='menu';suppress=true;try{navigator.vibrate?.(12);}catch(_){}nexoTaskMenu(t);}},480);},{passive:true});
 row.addEventListener('touchmove',e=>{if(!mode||mode==='menu')return;const x=e.touches[0].clientX-sx,y=e.touches[0].clientY-sy;
  if(mode==='wait'){if(Math.abs(x)<10&&Math.abs(y)<10)return;clearTimeout(timer);if(Math.abs(x)>Math.abs(y)*1.4){mode='swipe';row.classList.add('is-swiping');under=el('div','nexo-swipe-under');row.parentNode.insertBefore(under,row);under.style.top=row.offsetTop+'px';under.style.height=row.offsetHeight+'px';}else{mode='';return;}}
  if(mode==='swipe'){e.preventDefault();dx=Math.max(-160,Math.min(160,x));row.style.transform='translateX('+dx+'px)';const right=dx>0,ready=Math.abs(dx)>=88;under.className='nexo-swipe-under '+(right?'is-done':'is-later')+(ready?' is-ready':'');under.innerHTML=right?icon('check')+'<span>Concluir</span>':'<span>Amanhã</span>'+icon('arrow');}
 },{passive:false});
 const end=()=>{const was=mode,d=dx;reset();if(was==='swipe'){suppress=true;setTimeout(()=>{suppress=false;},350);if(d>=88)toggleTask(t,!done(t));else if(d<=-88)nexoPostpone(t);}else if(was==='menu'){setTimeout(()=>{suppress=false;},350);}};
 row.addEventListener('touchend',end);row.addEventListener('touchcancel',reset);
 row.addEventListener('click',e=>{if(suppress){e.stopPropagation();e.preventDefault();suppress=false;}},true);
 row.addEventListener('contextmenu',e=>{if(e.target.closest('input,textarea'))return;e.preventDefault();nexoTaskMenu(t);});
}
function nexoPlanner(){const v=preferences.views&&preferences.views.planner||{};return {today:v.today==='agenda'?'agenda':'list',upcoming:v.upcoming==='month'?'month':'week'};}
function nexoSetPlanner(key,value){preferences.views=preferences.views||{};preferences.views.planner={...nexoPlanner(),[key]:value};savePreferences();render();}
function nexoSeg(label,key,options){const cur=nexoPlanner()[key],g=el('div','nexo-seg');g.setAttribute('role','group');g.setAttribute('aria-label',label);options.forEach(([v,text])=>{const b=button(text,()=>{if(nexoPlanner()[key]!==v)nexoSetPlanner(key,v);},'nexo-seg-btn'+(cur===v?' is-on':''));b.setAttribute('aria-pressed',String(cur===v));b.id='nexo-seg-'+key+'-'+v;g.append(b);});return g;}
function nexoTone(t){if(!done(t)&&iso(t.prazo)&&iso(t.prazo)<day())return 'late';const p=asPriority(t);return p===1?'late':p===2?'warn':p===3?'accent':'plain';}
function nexoMinutes(t){const h=nexoHourOf(t);if(!h)return -1;const [a,b]=h.split(':').map(Number);return a*60+b;}
function nexoPlanCard(t,cls='nexo-plan-card'){const c=el('div',cls);c.dataset.tone=nexoTone(t);suanMarkNode(c,'task',t.id);const check=el('input','small-check');check.type='checkbox';check.checked=done(t);check.dataset.priority=String(asPriority(t));check.setAttribute('aria-label','Concluir '+t.titulo);check.onchange=()=>toggleTask(t,check.checked);
 const body=el('div','nexo-plan-text'),title=el('button','nexo-plan-title',t.titulo);title.type='button';title.onclick=()=>quickTaskSheet({},t);body.append(title);const meta=[];const h=nexoHourOf(t);if(h)meta.push(h);const rep=nexoRepeatLabel(String(t.repeticao||''));if(rep)meta.push(rep);const s=checklistSummary(t);if(s)meta.push(s);const pr=project(t);if(pr)meta.push(pr.nome);if(meta.length)body.append(el('span','nexo-plan-meta',meta.join(' · ')));
 c.append(check,body);c.onclick=e=>{if(!e.target.closest('button,input'))quickTaskSheet({},t);};c.title='Abrir tarefa: '+t.titulo;nexoRowGestures(c,t);return c;}
function nexoAgenda(region){const tasks=scoped(),untimed=tasks.filter(t=>nexoMinutes(t)<0),timed=tasks.filter(t=>nexoMinutes(t)>=0).sort((a,b)=>nexoMinutes(a)-nexoMinutes(b));
 if(!tasks.length){region.append(empty('Dia livre','Nada pendente para hoje. Toque em + para criar uma tarefa.'));return;}
 const wrap=el('div','nexo-agenda');if(untimed.length){const h=el('div','nexo-agenda-sec');h.append(el('span','','Sem hora'),el('span','nexo-group-count',String(untimed.length)));wrap.append(h);const list=el('div','list-panel nexo-agenda-untimed');untimed.forEach(t=>list.append(taskRow(t)));wrap.append(list);}
 const h2=el('div','nexo-agenda-sec');h2.append(el('span','','Por hora'),el('span','nexo-group-count',String(timed.length)));wrap.append(h2);
 const now=new Date(),nowMin=now.getHours()*60+now.getMinutes();const first=Math.min(7,timed.length?Math.floor(nexoMinutes(timed[0])/60):7,Math.floor(nowMin/60)),last=Math.max(20,timed.length?Math.ceil((nexoMinutes(timed[timed.length-1])+45)/60):20,Math.ceil(nowMin/60));
 const HOUR=56,line=el('div','nexo-timeline');line.style.height=((last-first)*HOUR)+'px';line.setAttribute('role','list');line.setAttribute('aria-label','Tarefas por hora');
 for(let h=first;h<last;h++){const r=el('div','nexo-hour');r.style.top=((h-first)*HOUR)+'px';r.append(el('span','nexo-hour-label',String(h).padStart(2,'0')+':00'));line.append(r);}
 const cols=[];timed.forEach(t=>{const start=nexoMinutes(t),end=start+45;let i=cols.findIndex(e=>e<=start);if(i<0){i=cols.length;cols.push(end);}else cols[i]=end;t.__col=i;});const n=Math.max(1,Math.min(3,cols.length));
 timed.forEach(t=>{const c=nexoPlanCard(t,'nexo-plan-card nexo-agenda-event');c.setAttribute('role','listitem');const col=Math.min(t.__col,n-1);delete t.__col;c.style.top=((nexoMinutes(t)-first*60)/60*HOUR+2)+'px';c.style.left='calc(52px + (100% - 52px) * '+col+' / '+n+')';c.style.width='calc((100% - 52px) / '+n+' - 4px)';line.append(c);});
 const mark=el('div','nexo-now');mark.style.top=((nowMin-first*60)/60*HOUR)+'px';mark.setAttribute('aria-hidden','true');line.append(mark);wrap.append(line);region.append(wrap);}
function nexoUpcomingPage(app){const view=nexoPlanner().upcoming;heading(app,nexoSeg('Vista do planejador','upcoming',[['week','Semana'],['month','Mês']]));
 if(view==='month'){nexoMonthPlanner(app);return;}nexoWeekPlanner(app);}
function nexoDayTasks(d){const today=day();return state.tasks.filter(t=>!done(t)&&(iso(t.prazo)===d||(d===today&&((iso(t.prazo)&&iso(t.prazo)<today)||(!iso(t.prazo)&&iso(t.meu_dia_data)===today))))).sort(nexoByHour);}
function nexoWeekPlanner(app){const today=day(),days=[...Array(7)].map((_,i)=>nexoAddDays(today,i));
 const strip=el('div','nexo-week-strip');strip.setAttribute('role','group');strip.setAttribute('aria-label','Próximos 7 dias');const board=el('div','nexo-week-board');board.id='tasks-container';
 days.forEach((d,i)=>{const date=new Date(d+'T12:00:00'),has=nexoDayTasks(d).length>0;const b=button('<span class="nexo-week-dow">'+new Intl.DateTimeFormat('pt-BR',{weekday:'short'}).format(date).replace('.','')+'</span><b>'+date.getDate()+'</b>'+(has?'<i aria-hidden="true"></i>':''),()=>{const col=board.querySelector('[data-day="'+d+'"]');if(col){col.scrollIntoView({behavior:NEXO_REDUCE_MOTION()?'auto':'smooth',block:'nearest',inline:'start'});strip.querySelectorAll('.nexo-week-day').forEach(x=>{x.classList.toggle('is-on',x===b);x.setAttribute('aria-pressed',String(x===b));});}},'nexo-week-day'+(i===0?' is-on':''));b.setAttribute('aria-pressed',String(i===0));b.setAttribute('aria-label',fmt(d,true)+(has?', com tarefas':''));strip.append(b);
  const col=el('section','nexo-week-col'+(i===0?' is-today':''));col.dataset.day=d;const head=el('h2','nexo-week-col-head');head.append(el('span','',i===0?'Hoje':i===1?'Amanhã':new Intl.DateTimeFormat('pt-BR',{weekday:'short'}).format(date).replace('.','')),el('span','nexo-week-col-date',new Intl.DateTimeFormat('pt-BR',{weekday:i<2?'short':undefined,day:'numeric'}).format(date).replace('.','')));col.append(head);col.setAttribute('aria-label',fmt(d,true));
  const items=nexoDayTasks(d);items.forEach(t=>{const c=nexoPlanCard(t);c.draggable=true;c.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/nexo-task',String(t.id));e.dataTransfer.effectAllowed='move';c.classList.add('is-dragging');});c.addEventListener('dragend',()=>c.classList.remove('is-dragging'));col.append(c);});
  if(!items.length)col.append(el('p','nexo-week-empty','Livre'));
  const add=button(icon('plus')+'<span>Adicionar</span>',()=>quickTaskSheet({dueDate:d}),'nexo-week-add');add.setAttribute('aria-label','Adicionar tarefa em '+fmt(d,true));col.append(add);
  col.addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('text/nexo-task')){e.preventDefault();col.classList.add('is-drop');}});col.addEventListener('dragleave',e=>{if(!col.contains(e.relatedTarget))col.classList.remove('is-drop');});
  col.addEventListener('drop',e=>{e.preventDefault();col.classList.remove('is-drop');const id=e.dataTransfer.getData('text/nexo-task'),t=state.tasks.find(x=>String(x.id)===id);if(t&&iso(t.prazo)!==d)nexoSetDue(t,d,'Movida para '+fmt(d,true)+'.');});
  board.append(col);});
 board.addEventListener('scroll',()=>{if(!ui.mobile)return;const x=board.scrollLeft,cols=[...board.children];let best=0;cols.forEach((c,i)=>{if(Math.abs(c.offsetLeft-board.offsetLeft-x)<Math.abs(cols[best].offsetLeft-board.offsetLeft-x))best=i;});strip.querySelectorAll('.nexo-week-day').forEach((b,i)=>{b.classList.toggle('is-on',i===best);b.setAttribute('aria-pressed',String(i===best));});},{passive:true});
 app.append(strip,board);}
function nexoMonthPlanner(app){const today=day();if(!ui.upMonth)ui.upMonth=today.slice(0,7);if(!ui.upSel||ui.upSel.slice(0,7)!==ui.upMonth)ui.upSel=ui.upMonth===today.slice(0,7)?today:ui.upMonth+'-01';
 const [Y,M]=ui.upMonth.split('-').map(Number),first=new Date(Y,M-1,1,12),label=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'}).format(first);
 const shift=n=>{const d=new Date(Y,M-1+n,1,12);ui.upMonth=day(d).slice(0,7);ui.upSel='';render();};
 const nav=el('div','nexo-month-nav');const prev=button(icon('chev'),()=>shift(-1),'nexo-month-arrow is-prev');prev.setAttribute('aria-label','Mês anterior');const next=button(icon('chev'),()=>shift(1),'nexo-month-arrow');next.setAttribute('aria-label','Próximo mês');const cap=el('h2','nexo-month-title',label.charAt(0).toUpperCase()+label.slice(1));nav.append(prev,cap,next);if(ui.upMonth!==today.slice(0,7)){const back=button('Hoje',()=>{ui.upMonth=today.slice(0,7);ui.upSel=today;render();},'nexo-month-today');nav.append(back);}app.append(nav);
 const grid=el('div','nexo-month-grid');grid.setAttribute('role','grid');grid.setAttribute('aria-label','Calendário de '+label);['D','S','T','Q','Q','S','S'].forEach((w,i)=>{const h=el('span','nexo-month-dow',w);h.setAttribute('aria-hidden','true');grid.append(h);});
 const open=state.tasks.filter(t=>!done(t)&&iso(t.prazo)),byDay=new Map();open.forEach(t=>{const d=iso(t.prazo);if(!byDay.has(d))byDay.set(d,[]);byDay.get(d).push(t);});
 const start=new Date(Y,M-1,1-first.getDay(),12);for(let i=0;i<42;i++){const date=new Date(start);date.setDate(start.getDate()+i);const d=day(date),inMonth=date.getMonth()===M-1;if(i>=35&&!inMonth&&date.getDay()===0)break;const list=byDay.get(d)||[];
  const b=button('<span class="nexo-month-num">'+date.getDate()+'</span><span class="nexo-month-dots" aria-hidden="true">'+list.slice(0,3).map(t=>'<i data-tone="'+nexoTone(t)+'"></i>').join('')+'</span>',()=>{ui.upSel=d;if(!inMonth)ui.upMonth=d.slice(0,7);render();},'nexo-month-day'+(inMonth?'':' is-out')+(d===today?' is-today':'')+(d===ui.upSel?' is-sel':''));b.dataset.day=d;b.setAttribute('aria-pressed',String(d===ui.upSel));b.setAttribute('aria-label',fmt(d,true)+(list.length?', '+list.length+(list.length===1?' tarefa':' tarefas'):''));grid.append(b);}
 app.append(grid);const sel=ui.upSel,items=nexoDayTasks(sel);const head=el('div','nexo-agenda-sec nexo-month-sel');head.append(el('span','',new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long'}).format(new Date(sel+'T12:00:00'))),el('span','nexo-group-count',String(items.length)));app.append(head);
 const list=el('div','list-panel nexo-month-list');list.id='tasks-container';items.forEach(t=>list.append(taskRow(t)));if(!items.length)list.append(el('p','nexo-week-empty','Nenhuma tarefa neste dia.'));app.append(list);
 const add=button(icon('plus')+'<span>Adicionar em '+fmt(sel,true)+'</span>',()=>quickTaskSheet({dueDate:sel}),'nexo-week-add nexo-month-add');app.append(add);}
function nexoListsPage(app){
 heading(app);
 const sec=(title,action,label)=>{const h=el('div','nexo-lists-head');h.append(el('h2','',title));if(action){const b=button(icon('plus')+'<span>'+label+'</span>',action,'nexo-lists-add');b.setAttribute('aria-label',label+' '+title.toLowerCase());h.append(b);}app.append(h);};
 const row=(lead,name,count,go,extra)=>{const b=button('',go,'nexo-lists-row');b.append(lead,el('span','nexo-lists-name',name));if(extra)b.append(extra);b.append(el('span','nexo-lists-count',count));b.insertAdjacentHTML('beforeend',icon('chev','nexo-lists-chev'));app.append(b);return b;};
 sec('Minhas listas',()=>specialListModal(),'Nova');
 SPECIAL_CATEGORIES.forEach(c=>{const lists=state.extras.listas.filter(l=>l.tipo===c.kind),ids=new Set(lists.map(l=>String(l.id))),items=state.extras.itens.filter(x=>ids.has(String(x.lista_id)));const pending=items.filter(x=>!(x.marcado===true||String(x.marcado)==='true')).length;
  const ic=el('span','nexo-lists-icon');ic.innerHTML=icon(c.icon);row(ic,c.name,extraLoaded?(c.kind==='compras'?pending+' de '+items.length:lists.length+(lists.length===1?' lista':' listas')):'',()=>navigate('special-group:'+c.kind)).dataset.kind=c.kind;});
 sec('Projetos',()=>projectModal(),'Novo');
 const projects=state.projects.filter(p=>!([true,'true','TRUE'].includes(p.arquivado)));
 projects.map(p=>{const tasks=state.tasks.filter(t=>String(t.projeto_id)===String(p.id)),open=tasks.filter(t=>!done(t)).length;return {p,tasks,open};}).sort((a,b)=>Number(projectFavorite(b.p))-Number(projectFavorite(a.p))||b.open-a.open||String(a.p.nome).localeCompare(String(b.p.nome),'pt-BR')).forEach(({p,tasks,open})=>{
  const dot=el('i','nexo-project-dot');dot.style.background=/^#[0-9a-f]{6}$/i.test(p.cor||'')?p.cor:'var(--accent)';
  const bar=el('span','nexo-lists-bar');bar.setAttribute('aria-hidden','true');const fill=el('i');fill.style.width=(tasks.length?Math.round(100*(tasks.length-open)/tasks.length):0)+'%';bar.append(fill);
  const extra=el('span','nexo-lists-extra');if(projectFavorite(p)){const st=el('span','nexo-lists-star','★');st.setAttribute('aria-label','Favorito');extra.append(st);}extra.append(bar);
  row(dot,p.nome,String(open),()=>navigate('project:'+p.id),extra).setAttribute('aria-label',p.nome+', '+open+(open===1?' tarefa em aberto':' tarefas em aberto'));
 });
 const manage=button('Gerenciar projetos e modelos',()=>navigate('projects'),'nexo-lists-manage');app.append(manage);
}
/* 3.2 · Lembretes: aviso na tela (com o Nexo aberto), notificação do navegador e e-mail (servidor). */
const NEXO_REMINDERS=[['0','Na hora'],['5','5 min'],['15','15 min'],['30','30 min'],['60','1 h antes'],['','Sem lembrete']];
const NEXO_REMINDER_SEEN='nexo.tasks.reminders.seen.v1';
function nxReminders(t){const main=String(t?.lembrete??'');return main===''?[]:[...new Set([main,...String(t.lembretes_extra??'').split('|')])].filter(v=>['0','5','15','30','60'].includes(v)).sort((a,b)=>Number(b)-Number(a));}
function nxReminderText(t){const list=nxReminders(t);if(list.length<2)return nexoReminderShort(list[0]||'');const names=list.map(v=>v==='0'?'na hora':v==='60'?'1 h':v+' min');return names.slice(0,-1).join(', ')+' e '+names.at(-1)+(list.includes('0')?'':' antes');}
function nexoReminderShort(v){return v==='0'?'Na hora':v==='60'?'1 h antes':v?v+' min antes':'';}
function nexoReminderAt(hora,v){const [h,m]=hora.split(':').map(Number),t=h*60+m-Number(v||0),x=((t%1440)+1440)%1440;return String(Math.floor(x/60)).padStart(2,'0')+':'+String(x%60).padStart(2,'0');}
function nexoReminderPrefs(){const r=preferences.reminders||{};return {tela:r.tela!==false,navegador:r.navegador===true,padrao:['0','5','15','30','60',''].includes(String(r.padrao??'15'))?String(r.padrao??'15'):'15'};}
function nexoSaveReminderPrefs(patch){preferences.reminders={...nexoReminderPrefs(),...patch};savePreferences();}
function nexoReminderDue(t){const hora=nexoHourOf(t),v=String(t.lembrete??''),d=iso(t.prazo);if(done(t)||!hora||!d||!['0','5','15','30','60'].includes(v))return null;const start=new Date(d+'T'+hora+':00-03:00');return {at:start.getTime()-Number(v)*60000,start,key:t.id+'|'+d+'T'+hora+'/'+v};}
function nexoReminderSeen(){try{const x=JSON.parse(suanStorage.getItem(NEXO_REMINDER_SEEN)||'{}');return x&&typeof x==='object'?x:{};}catch(e){return {};}}
function nexoReminderMark(key,until=0){const seen=nexoReminderSeen(),now=Date.now();Object.keys(seen).forEach(k=>{if(now-Math.abs(seen[k])>3*86400000)delete seen[k];});seen[key]=until?-until:now;try{suanStorage.setItem(NEXO_REMINDER_SEEN,JSON.stringify(seen));}catch(e){}}
function nexoReminderCheck(now=Date.now()){if(!state.loaded)return;const prefs=nexoReminderPrefs();if(!prefs.tela&&!prefs.navegador)return;const seen=nexoReminderSeen();
 for(const t of state.tasks){const due=nexoReminderDue(t);if(!due)continue;const mark=seen[due.key];
  if(mark>0)continue;
  if(mark<0){if(now<-mark)continue;}else if(due.at>now||now-due.at>10*60000)continue;
  nexoReminderMark(due.key);if(prefs.tela)nexoReminderBanner(t,due);if(prefs.navegador)nexoReminderNotify(t,due);}}
function nexoReminderLead(t,due){const mins=Math.round((due.start.getTime()-Date.now())/60000);return mins>1?'Começa em '+mins+' min':mins>=-1?'Está na hora':'Era às '+nexoHourOf(t);}
function nexoReminderBanner(t,due){let box=$('nexo-reminder-region');if(!box){box=el('div','nexo-reminder-region');box.id='nexo-reminder-region';document.body.append(box);}
 box.querySelector('[data-reminder-task="'+CSS.escape(String(t.id))+'"]')?.remove();
 const card=el('div','nexo-reminder');card.dataset.reminderTask=String(t.id);card.setAttribute('role','alertdialog');card.setAttribute('aria-label','Lembrete: '+t.titulo);
 const head=el('div','nexo-reminder-head'),ic=el('span','nexo-reminder-icon');ic.innerHTML=icon('bell');const txt=el('div','nexo-reminder-text');txt.append(el('strong','',t.titulo),el('span','',[nexoReminderLead(t,due),nexoHourOf(t),project(t)?.nome].filter(Boolean).join(' · ')));head.append(ic,txt);
 const close=()=>{card.remove();if(!box.childElementCount)box.remove();};
 const acts=el('div','nexo-reminder-actions');
 const snooze=button('Adiar 10 min',()=>{nexoReminderMark(due.key,Date.now()+10*60000);close();toast('Aviso adiado por 10 minutos.');},'nexo-reminder-btn');
 const open=button('Abrir',()=>{close();const fresh=state.tasks.find(x=>String(x.id)===String(t.id));if(fresh)quickTaskSheet({},fresh);},'nexo-reminder-btn');
 const finish=button('Concluir',()=>{close();const fresh=state.tasks.find(x=>String(x.id)===String(t.id));if(fresh)toggleTask(fresh,true);},'nexo-reminder-btn is-primary');
 const x=button(icon('x'),close,'nexo-reminder-close');x.setAttribute('aria-label','Fechar lembrete');
 acts.append(snooze,open,finish);card.append(x,head,acts);box.append(card);try{navigator.vibrate?.([60,40,60]);}catch(e){}}
function nexoReminderNotify(t,due){try{if(!('Notification' in window)||Notification.permission!=='granted')return;const n=new Notification('Lembrete: '+t.titulo,{body:[nexoReminderLead(t,due),nexoHourOf(t),project(t)?.nome].filter(Boolean).join(' · '),tag:'nexo-'+t.id});n.onclick=()=>{window.focus();n.close();};}catch(e){}}
let nexoReminderTimer=null;
function nexoReminderStart(){if(nexoReminderTimer)return;nexoReminderTimer=setInterval(()=>nexoReminderCheck(),30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)nexoReminderCheck();});setTimeout(()=>nexoReminderCheck(),1500);}
let nexoReminderServer=null;
function nexoRemindersPage(app){heading(app);const prefs=nexoReminderPrefs(),rows=el('div','nexo-more-rows nexo-reminder-settings');
 const toggle=(id,label,hint,on,fn)=>{const b=el('button','nexo-more-row nexo-switch-row');b.type='button';b.id=id;b.setAttribute('role','switch');b.setAttribute('aria-checked',String(on));b.innerHTML='<span class="nexo-switch-text"><span class="nexo-more-label">'+safe(label)+'</span><span class="nexo-more-hint">'+safe(hint)+'</span></span><span class="nexo-switch" aria-hidden="true"></span>';b.onclick=()=>fn(b.getAttribute('aria-checked')!=='true',b);rows.append(b);return b;};
 toggle('nexo-rem-tela','Aviso na tela','Com o Nexo aberto em qualquer aba',prefs.tela,on=>{nexoSaveReminderPrefs({tela:on});render();});
 const support='Notification' in window,perm=support?Notification.permission:'unsupported';
 toggle('nexo-rem-navegador','Notificação do navegador',!support?'Este navegador não oferece notificações':perm==='denied'?'Bloqueada nas configurações do navegador':prefs.navegador&&perm==='granted'?'Permitida neste aparelho':'Pede permissão ao ligar',prefs.navegador&&perm==='granted',async on=>{if(on&&support){let p=Notification.permission;if(p==='default'){try{p=await Notification.requestPermission();}catch(e){}}if(p!=='granted'){toast('O navegador não permitiu notificações.',true);nexoSaveReminderPrefs({navegador:false});render();return;}}nexoSaveReminderPrefs({navegador:on&&support});render();});
 const mailHint=nexoReminderServer==null?'Carregando…':nexoReminderServer.error?'Não foi possível consultar: '+nexoReminderServer.error:'Para a sua conta Google · pode chegar até 15 min depois';
 const mail=toggle('nexo-rem-email','E-mail no horário',mailHint,Boolean(nexoReminderServer?.email),async(on,b)=>{b.disabled=true;try{nexoReminderServer=await api('setReminderSettings',{email:on});toast(on?'Lembretes por e-mail ligados.':'Lembretes por e-mail desligados.');}catch(e){toast('Não foi possível mudar: '+(e.message||e),true);}render();});
 if(nexoReminderServer==null){mail.disabled=true;api('getReminderSettings').then(x=>{nexoReminderServer=x||{email:false};}).catch(e=>{nexoReminderServer={email:false,error:e.message||String(e)};}).finally(()=>{if(ui.page==='reminders')render();});}
 const padRow=el('label','nexo-more-row nexo-select-row');padRow.innerHTML='<span class="nexo-switch-text"><span class="nexo-more-label">Lembrete padrão</span><span class="nexo-more-hint">Usado em tarefas novas com hora</span></span>';const sel=el('select','nexo-quick-select nexo-rem-padrao');sel.id='nexo-rem-padrao';sel.setAttribute('aria-label','Lembrete padrão');NEXO_REMINDERS.forEach(([v,l])=>sel.append(new Option(v===''?'Nenhum':nexoReminderShort(v),v)));sel.value=prefs.padrao;sel.onchange=()=>{nexoSaveReminderPrefs({padrao:sel.value});toast('Lembrete padrão salvo.');};padRow.append(sel);rows.append(padRow);
 mail.remove();const test=button('<span class="nexo-switch-text"><span class="nexo-more-label">Enviar e-mail de teste</span><span class="nexo-more-hint">Confere se está chegando</span></span>'+icon('mail'),async()=>{test.disabled=true;try{await api('sendReminderTest');toast('E-mail de teste enviado para a sua conta.');}catch(e){toast('Não foi possível enviar: '+(e.message||e),true);}test.disabled=false;},'nexo-more-row nexo-switch-row');test.id='nexo-rem-teste';
 app.append(rows,el('p','nexo-reminder-note','Tarefas com data, hora e lembrete vão para a agenda "Nexo Listas" do Google Agenda, que avisa mesmo com o celular bloqueado.'));}
/* 3.3 · Progresso, aparência e exportação. */
const NEXO_ACCENTS=[['blue','Azul','#60a5fa'],['green','Verde','#34d399'],['violet','Violeta','#a78bfa'],['amber','Âmbar','#fbbf24']];
function nexoApplyAccent(){const a=NEXO_ACCENTS.some(x=>x[0]===preferences.accent)?preferences.accent:'blue';if(a==='blue')delete document.documentElement.dataset.accent;else document.documentElement.dataset.accent=a;}
const nexoSystemDark=window.matchMedia?window.matchMedia('(prefers-color-scheme: dark)'):null;
function nexoApplySystemTheme(){if(preferences.themeSystem)applyTheme(nexoSystemDark&&!nexoSystemDark.matches?'light':'dark');}
nexoSystemDark?.addEventListener?.('change',()=>{if(preferences.themeSystem){nexoApplySystemTheme();if(ui.page==='appearance'||ui.page==='more')render();}});
function nexoDoneDay(t){return t.concluido_em?nexoLocalDateTime(t.concluido_em):'';}
function nexoProgressData(){const today=day(),doneTasks=state.tasks.filter(t=>done(t)&&t.concluido_em),byDay=new Map();doneTasks.forEach(t=>{const d=nexoDoneDay(t);if(d)byDay.set(d,(byDay.get(d)||0)+1);});
 let streak=0,cursor=byDay.get(today)?today:nexoAddDays(today,-1);while(byDay.get(cursor)){streak++;cursor=nexoAddDays(cursor,-1);}
 const week=[...Array(7)].map((_,i)=>{const d=nexoAddDays(today,i-6);return [d,byDay.get(d)||0];});const weekTotal=week.reduce((a,[,n])=>a+n,0);
 const since=nexoAddDays(today,-29),recent=doneTasks.filter(t=>nexoDoneDay(t)>=since&&iso(t.prazo)),onTime=recent.filter(t=>nexoDoneDay(t)<=iso(t.prazo)).length;
 const projects=state.projects.filter(p=>!([true,'true','TRUE'].includes(p.arquivado))).map(p=>{const all=state.tasks.filter(t=>String(t.projeto_id)===String(p.id)),d=all.filter(done).length;return {p,total:all.length,done:d,pct:all.length?Math.round(d/all.length*100):0};}).filter(x=>x.total).sort((a,b)=>b.total-a.total).slice(0,6);
 const heat=[...Array(42)].map((_,i)=>{const d=nexoAddDays(today,i-41);return [d,byDay.get(d)||0];});
 return {streak,week,weekTotal,onTime:recent.length?Math.round(onTime/recent.length*100):null,recentCount:recent.length,projects,heat,doneToday:byDay.get(today)||0};}
function nexoProgressPage(app){heading(app);const data=nexoProgressData(),wrap=el('div','nexo-progress');
 const kpis=el('div','nexo-kpis');const kpi=(value,label,cls='')=>{const k=el('div','nexo-kpi '+cls);k.append(el('b','',value),el('span','',label));kpis.append(k);};
 kpi(data.streak+(data.streak===1?' dia':' dias'),'Sequência','is-streak');kpi(String(data.weekTotal),'Concluídas em 7 dias');kpi(data.onTime==null?'—':data.onTime+'%',data.onTime==null?'No prazo (sem dados)':'No prazo · 30 dias');wrap.append(kpis);
 const card=(title,hint)=>{const c=el('section','nexo-pcard');const h=el('h2','nexo-pcard-head');h.append(el('span','',title));if(hint)h.append(el('span','nexo-pcard-hint',hint));c.append(h);wrap.append(c);return c;};
 const max=Math.max(1,...data.week.map(([,n])=>n));const bars=el('div','nexo-bars');bars.setAttribute('role','img');bars.setAttribute('aria-label','Concluídas por dia: '+data.week.map(([d,n])=>fmt(d,true)+' '+n).join(', '));
 data.week.forEach(([d,n],i)=>{const col=el('div','nexo-bar'+(i===6?' is-today':''));const bar=el('i');bar.style.height=Math.max(n?8:2,Math.round(n/max*96))+'px';col.append(el('b','',String(n)),bar,el('span','',new Intl.DateTimeFormat('pt-BR',{weekday:'short'}).format(new Date(d+'T12:00:00')).replace('.','')));bars.append(col);});
 card('Concluídas por dia',fmt(data.week[0][0])+' a '+fmt(data.week[6][0])).append(bars);
 const pc=card('Por projeto','concluídas / total');if(!data.projects.length)pc.append(el('p','nexo-week-empty','Nenhum projeto com tarefas ainda.'));
 data.projects.forEach(({p,total,done:d,pct})=>{const row=el('div','nexo-prow');const l=el('div','nexo-prow-label');l.append(el('span','',p.nome),el('span','nexo-pcard-hint',d+'/'+total+' · '+pct+'%'));const track=el('div','nexo-track');track.setAttribute('role','progressbar');track.setAttribute('aria-label',p.nome);track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');track.setAttribute('aria-valuenow',String(pct));const fill=el('i');fill.style.width=pct+'%';fill.style.background=/^#[0-9a-f]{6}$/i.test(p.cor||'')?p.cor:'var(--accent)';track.append(fill);row.append(l,track);pc.append(row);});
 const hmax=Math.max(1,...data.heat.map(([,n])=>n)),heat=el('div','nexo-heat');heat.setAttribute('role','img');heat.setAttribute('aria-label','Mapa de conclusões das últimas 6 semanas');data.heat.forEach(([d,n])=>{const c=el('i');c.title=fmt(d,true)+': '+n;if(n)c.style.background='color-mix(in srgb,var(--accent) '+Math.round(25+75*n/hmax)+'%,transparent)';heat.append(c);});
 card('Últimas 6 semanas',data.doneToday?'hoje: '+data.doneToday:'').append(heat);app.append(wrap);}
function nexoAppearancePage(app){heading(app);const wrap=el('div','nexo-appearance');
 wrap.append(el('div','nexo-agenda-sec','Tema'));const seg=el('div','nexo-seg nexo-seg-wide');seg.setAttribute('role','group');seg.setAttribute('aria-label','Tema');const mode=preferences.themeSystem?'system':preferences.theme;
 [['dark','Escuro'],['light','Claro'],['system','Do sistema']].forEach(([v,l])=>{const b=button(l,()=>{if(v==='system'){preferences.themeSystem=true;nexoApplySystemTheme();savePreferences();}else{preferences.themeSystem=false;applyTheme(v);}render();},'nexo-seg-btn'+(mode===v?' is-on':''));b.id='nexo-theme-'+v;b.setAttribute('aria-pressed',String(mode===v));seg.append(b);});wrap.append(seg);
 wrap.append(el('div','nexo-agenda-sec','Cor de destaque'));const sw=el('div','nexo-swatches');sw.setAttribute('role','group');sw.setAttribute('aria-label','Cor de destaque');const cur=NEXO_ACCENTS.some(x=>x[0]===preferences.accent)?preferences.accent:'blue';
 NEXO_ACCENTS.forEach(([v,l,c])=>{const b=button('<i style="background:'+c+'"></i><span>'+l+'</span>',()=>{preferences.accent=v;savePreferences();nexoApplyAccent();render();$('nexo-accent-'+v)?.focus();},'nexo-swatch'+(cur===v?' is-on':''));b.id='nexo-accent-'+v;b.style.setProperty('--swatch',c);b.setAttribute('aria-pressed',String(cur===v));b.setAttribute('aria-label','Cor '+l);sw.append(b);});wrap.append(sw);
 const prev=el('div','nexo-pcard nexo-preview');prev.append(el('div','nexo-agenda-sec','Prévia'));const sample=el('div','nexo-preview-row');sample.innerHTML='<span class="nexo-preview-check"></span><span><b>Reunião com a equipe</b><small><em>09:30</em> · Nexo Listas</small></span>';prev.append(sample,button(icon('plus','btn-svg')+' Nova tarefa',()=>quickTaskSheet(),'btn primary'));wrap.append(prev);
 wrap.append(el('p','nexo-reminder-note','A cor muda botões, seleção e destaques. Vermelho fica reservado para atrasos e erros. As quatro opções passam no contraste mínimo nos dois temas.'));app.append(wrap);}
function nexoCSV(name,columns,rows){const escapeCSV=v=>{let text=String(v??'');if(/^[\s]*[=+@\-]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};const lines=[columns.map(([,l])=>escapeCSV(l)).join(';'),...rows.map(r=>columns.map(([k])=>escapeCSV(typeof k==='function'?k(r):r[k])).join(';'))];const blob=new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}),href=URL.createObjectURL(blob),link=el('a');link.href=href;link.download=name+'-'+day()+'.csv';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),500);window.__nexoLastCSV={name,rows:rows.length,header:lines[0]};return rows.length;}
/* 3.4.0 · Formato do Excel em português: vírgula decimal e data local. */
const nexoCSVNumber=v=>v===''||v==null||!Number.isFinite(Number(v))?String(v??''):String(Number(v)).replace('.',',');
const nexoCSVDateTime=v=>{const d=new Date(v||'');return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(d).replace(',',''):String(v||'');};
const NEXO_TASK_CSV=[['titulo','Título'],['descricao','Descrição'],['status','Situação'],['prazo','Prazo'],[t=>nexoHourOf(t),'Hora'],[t=>nexoRepeatLabel(String(t.repeticao||'')),'Repetição'],[t=>nexoReminderShort(String(t.lembrete??'')),'Lembrete'],[t=>important(t)?'sim':'não','Importante'],[t=>PRIORITIES[asPriority(t)]||'','Prioridade'],[t=>project(t)?.nome||'Pessoal','Projeto'],['etiquetas','Etiquetas'],['responsavel','Responsável'],[t=>nexoCSVDateTime(t.criado_em),'Criada em'],[t=>nexoCSVDateTime(t.concluido_em),'Concluída em']];
function nexoExportTasks(kind,from,to){let rows=state.tasks;if(kind==='open')rows=rows.filter(t=>!done(t));if(kind==='done')rows=rows.filter(t=>done(t)&&(!from||nexoDoneDay(t)>=from)&&(!to||nexoDoneDay(t)<=to));const n=nexoCSV(kind==='open'?'nexo-tarefas-abertas':kind==='done'?'nexo-tarefas-concluidas':'nexo-tarefas',NEXO_TASK_CSV,rows);toast(n?n+(n===1?' tarefa exportada.':' tarefas exportadas.'):'Nada para exportar com esse filtro.');}
async function nexoExportLists(){try{await loadExtras(true);}catch(e){toast('Não foi possível carregar as listas: '+(e.message||e),true);return;}const lists=new Map(state.extras.listas.map(l=>[String(l.id),l]));const rows=state.extras.itens.filter(x=>lists.has(String(x.lista_id)));const n=nexoCSV('nexo-listas',[[x=>lists.get(String(x.lista_id))?.nome||'','Lista'],[x=>({compras:'Compras',financas:'Finanças',rotinas:'Rotinas'})[lists.get(String(x.lista_id))?.tipo]||'','Tipo'],['nome','Item'],[x=>nexoCSVNumber(x.quantidade),'Quantidade'],['unidade','Unidade'],[x=>nexoCSVNumber(x.preco),'Preço'],[x=>(x.marcado===true||String(x.marcado)==='true')?'sim':'não','Marcado'],['vencimento','Vencimento'],['horarios','Horários'],['observacoes','Observações'],[x=>nexoCSVNumber(x.valor_alvo),'Valor da meta'],[x=>nexoCSVNumber(x.valor_atual),'Valor acumulado'],['parcelas_total','Parcelas totais'],['parcelas_pagas','Parcelas pagas'],['frequencia_dias','Repetir a cada (dias)'],['inicio','Início'],['fim','Fim']],rows);toast(n?n+(n===1?' item exportado.':' itens exportados.'):'Nenhum item nas listas.');}
function nexoExportPage(app){heading(app);const rows=el('div','nexo-more-rows');const r=(id,label,hint,fn)=>{const b=button('<span class="nexo-switch-text"><span class="nexo-more-label">'+label+'</span><span class="nexo-more-hint">'+hint+'</span></span>'+icon('download'),fn,'nexo-more-row nexo-switch-row');b.id=id;rows.append(b);return b;};
 r('nexo-export-all','Tarefas (CSV)','Todas as tarefas, com hora, repetição e lembrete',()=>nexoExportTasks('all'));
 r('nexo-export-open','Só abertas','Pendentes e em andamento',()=>nexoExportTasks('open'));
 const range=el('div','nexo-export-range');const from=el('input','form-input');from.type='date';from.setAttribute('aria-label','Concluídas de');from.value=nexoAddDays(day(),-29);const to=el('input','form-input');to.type='date';to.setAttribute('aria-label','Concluídas até');to.value=day();range.append(el('span','','De'),from,el('span','','até'),to);
 const doneRow=r('nexo-export-done','Concluídas no período','Escolha as datas abaixo',()=>{if(from.value&&to.value&&to.value<from.value){toast('A data final deve ser depois da inicial.',true);return;}nexoExportTasks('done',from.value,to.value);});doneRow.after?.(range);rows.append(range);
 r('nexo-export-lists','Listas (CSV)','Itens das suas listas',()=>nexoExportLists());
 app.append(rows,el('p','nexo-reminder-note','O arquivo abre no Excel e no Google Planilhas (separador ponto e vírgula, acentos preservados). Seus dados continuam na planilha do Google; isto é só uma cópia.'));}
const NEXO_LIST_TEMPLATES=[
 {id:'compras',name:'Compras do mês',kind:'compras',hint:'Itens básicos do mercado',items:['Arroz','Feijão','Café','Açúcar','Leite','Óleo','Macarrão','Ovos','Pão','Frutas','Verduras','Carne','Sabão em pó','Papel higiênico']},
 {id:'viagem',name:'Viagem',kind:'compras',hint:'Documentos, roupas e carregadores',items:['Documento com foto','Cartões e dinheiro','Passagens e reservas','Carregador do celular','Fone de ouvido','Remédios','Escova e pasta de dente','Desodorante','Roupas para os dias','Roupa de dormir','Calçado extra','Toalha','Guarda-chuva','Garrafa de água','Lanche','Bíblia ou livro','Caderno e caneta','Chaves de casa']},
 {id:'aniversarios',name:'Aniversários',kind:'compras',hint:'Anote nome e data; para avisar todo ano, crie uma tarefa com Repetir: todo ano',items:[]},
 {id:'vazia',name:'Lista vazia',kind:null,hint:'Começar do zero',items:[]}];
function nexoMorePage(app){
 heading(app);const tiles=el('div','nexo-more-tiles');
 [['all','inbox','Todas as tarefas'],['dashboard','chart','Resumo e gráficos'],['board','board','Kanban'],['calendar','calendar','Calendário'],['important','star','Importantes'],['completed','check','Concluídas']].forEach(([page,ic,label])=>{const b=button(icon(ic)+'<span>'+label+'</span>',()=>navigate(page),'nexo-more-tile');b.id='nexo-more-'+page;tiles.append(b);});
 app.append(tiles);
 const rows=el('div','nexo-more-rows');const r=(ic,label,hint,fn,id)=>{const b=button(icon(ic)+'<span class="nexo-more-label">'+label+'</span>'+(hint?'<span class="nexo-more-hint">'+hint+'</span>':''),fn,'nexo-more-row');if(id)b.id=id;rows.append(b);};
 r('folder','Projetos e modelos','',()=>navigate('projects'),'nexo-more-projects');
 r('chart','Progresso','',()=>navigate('progress'),'nexo-more-progress');
 r('bell','Lembretes','',()=>navigate('reminders'),'nexo-more-reminders');
 r('trash','Lixeira','',()=>navigate('trash'),'nexo-more-trash');
 const dark=document.documentElement.dataset.theme==='dark';
 r('sun','Tema',dark?'Escuro':'Claro',()=>{const after=()=>{render();$('nexo-more-theme')?.focus();};$('theme-toggle').click();if(themeTransition)themeTransition.updateCallbackDone.then(after,after);else after();},'nexo-more-theme');
 r('sun','Cores e aparência','',()=>navigate('appearance'),'nexo-more-appearance');
 r('download','Exportar dados','CSV',()=>navigate('export'),'nexo-more-export');
 r('refresh','Diagnóstico e sincronização','',()=>navigate('diagnostics'),'nexo-more-diagnostics');
 r('dots','Sobre o Nexo Listas','v'+VERSION,()=>$('account-button').click(),'nexo-more-about');
 app.append(rows);
}
function checklistSummary(t){const items=state.steps.filter(s=>String(s.tarefa_id)===String(t.id));return items.length?items.filter(stepDone).length+'/'+items.length:'';}

/* O menu de etapa é renderizado fora das listas e colunas para não ser recortado por overflow. */
let activeStagePopover=null;
function closeStagePopover(){
 if(!activeStagePopover)return;
 const current=activeStagePopover;activeStagePopover=null;
 current.menu.remove();
 current.toggle.setAttribute('aria-expanded','false');
 current.wrap.classList.remove('is-open');
 document.removeEventListener('pointerdown',current.onOutside,true);
 document.removeEventListener('keydown',current.onKey,true);
 window.removeEventListener('resize',current.onGeometry,true);
 window.removeEventListener('scroll',current.onGeometry,true);
}
function makeStageControl(t,cols,key,current,compact=false){
 const wrap=el('div','kanban-status-wrap'+(compact?' task-list-stage':''));
 const glyph=current.status==='concluida'?icon('check'):current.status==='em_andamento'?icon('clock'):icon('circle');
 const menu=el('div','kanban-status-menu');
 const toggle=button(glyph,()=>{
  if(activeStagePopover?.toggle===toggle){closeStagePopover();return;}
  closeStagePopover();
  document.body.append(menu);
  wrap.classList.add('is-open');toggle.setAttribute('aria-expanded','true');
  menu.classList.add('is-floating');
  const position=()=>{
   const rect=toggle.getBoundingClientRect();
   const width=Math.min(224,window.innerWidth-20);
   menu.style.width=width+'px';
   const left=Math.max(10,Math.min(window.innerWidth-width-10,rect.right-width));
   const spaceBelow=window.innerHeight-rect.bottom;
   const menuHeight=menu.offsetHeight;
   const top=spaceBelow>=menuHeight+8||rect.top<menuHeight+8
     ?Math.min(window.innerHeight-menuHeight-8,rect.bottom+7)
     :Math.max(8,rect.top-menuHeight-7);
   menu.style.left=left+'px';menu.style.top=Math.max(8,top)+'px';
  };
  const onOutside=e=>{if(!wrap.contains(e.target)&&!menu.contains(e.target))closeStagePopover();};
  const onKey=e=>{if(e.key==='Escape'){e.preventDefault();closeStagePopover();toggle.focus();}};
  const onGeometry=()=>closeStagePopover();
  activeStagePopover={wrap,menu,toggle,onOutside,onKey,onGeometry};
  position();
  document.addEventListener('pointerdown',onOutside,true);
  document.addEventListener('keydown',onKey,true);
  window.addEventListener('resize',onGeometry,true);
  window.addEventListener('scroll',onGeometry,true);
  menu.querySelector('button')?.focus();
 },'kanban-status-icon');
 wrap.style.setProperty('--task-stage-color',current.color);
 toggle.title='Etapa: '+current.title+' · alterar';
 toggle.setAttribute('aria-label','Alterar etapa de '+t.titulo+'. Atual: '+current.title);
 toggle.setAttribute('aria-haspopup','true');toggle.setAttribute('aria-expanded','false');
 menu.setAttribute('role','group');menu.setAttribute('aria-label','Escolher etapa');
 cols.forEach(option=>{
  const item=button('<span class="kanban-choice-icon" style="--option-color:'+safe(option.color)+'">'+(option.status==='concluida'?icon('check'):option.status==='em_andamento'?icon('clock'):icon('circle'))+'</span><span class="kanban-status-menu-label">'+safe(option.title)+'</span>'+(option.id===current.id?'<span class="kanban-choice-selected" aria-hidden="true">✓</span>':''),()=>{
   closeStagePopover();
   if(option.id!==current.id)kanbanMove(t,option,key);
  },'kanban-status-option'+(option.id===current.id?' selected':''));
  item.querySelector('.kanban-status-menu-dot')?.style.setProperty('--option-color',option.color);
  item.setAttribute('aria-label','Mover para '+option.title);
  menu.append(item);
 });
 wrap.append(toggle);
 return wrap;
}
/* Prioridade visível e editável no modo Lista, independente do status e da estrela. */
function makeListPriorityControl(t){
 const wrap=el('div','task-list-priority');
 const level=asPriority(t);
 const trigger=button(PRIORITY_SYMBOLS[level],()=>{ 
  if(activeStagePopover?.toggle===trigger){closeStagePopover();return;}
  closeStagePopover();
  document.body.append(menu);
  wrap.classList.add('is-open');trigger.setAttribute('aria-expanded','true');
  menu.classList.add('is-floating');
  const rect=trigger.getBoundingClientRect();
  const width=185;menu.style.width=width+'px';
  menu.style.left=Math.max(8,Math.min(window.innerWidth-width-8,rect.right-width))+'px';
  const mh=menu.offsetHeight;
  menu.style.top=Math.max(8,Math.min(window.innerHeight-mh-8,window.innerHeight-rect.bottom>mh+8?rect.bottom+6:rect.top-mh-6))+'px';
  const onOutside=e=>{if(!wrap.contains(e.target)&&!menu.contains(e.target))closeStagePopover();};
  const onKey=e=>{if(e.key==='Escape'){e.preventDefault();closeStagePopover();trigger.focus();}};
  const onGeometry=()=>closeStagePopover();
  activeStagePopover={wrap,menu,toggle:trigger,onOutside,onKey,onGeometry};
  document.addEventListener('pointerdown',onOutside,true);
  document.addEventListener('keydown',onKey,true);
  window.addEventListener('resize',onGeometry,true);
  window.addEventListener('scroll',onGeometry,true);
  menu.querySelector('button')?.focus();
 },'task-priority-icon priority-'+level);
 trigger.title='Prioridade: '+PRIORITIES[level]+' · alterar';
 trigger.setAttribute('aria-label',trigger.title+' de '+t.titulo);
 trigger.setAttribute('aria-expanded','false');
 trigger.setAttribute('aria-haspopup','true');
 const menu=el('div','task-priority-menu kanban-status-menu');
 menu.setAttribute('role','group');
 menu.setAttribute('aria-label','Escolher prioridade de '+t.titulo);
 [1,2,3,4].forEach(n=>{
  const option=button('<span class="kanban-choice-icon task-priority-symbol priority-'+n+'">'+PRIORITY_SYMBOLS[n]+'</span><span class="kanban-status-menu-label">'+safe(PRIORITIES[n])+'</span>'+(n===level?'<span class="kanban-choice-selected" aria-hidden="true">✓</span>':''),()=>{
   closeStagePopover();
   if(n!==level)action('patchTask',{id:t.id,changes:{prioridade:n}},{notify:false});
  },'kanban-status-option'+(n===level?' selected':''));
  option.setAttribute('aria-label','Prioridade '+PRIORITIES[n]);
  menu.append(option);
 });
 wrap.append(trigger);
 return wrap;
}
function taskRow(t){const row=el('div','task-row task-list-stage-line'+(done(t)?' done':'')),label=el('div','task-name'),check=el('input','small-check');check.type='checkbox';check.checked=done(t);check.setAttribute('aria-label','Concluir '+t.titulo);check.onchange=()=>toggleTask(t,check.checked);check.dataset.priority=String(asPriority(t));suanMarkNode(row,'task',t.id);const col=el('div','task-text'),title=el('button','task-title-button',t.titulo),desc=el('small','',[t.responsavel?'Responsável: '+t.responsavel:'',String(t.etiquetas||'').split(',').filter(Boolean).map(x=>'#'+x.trim()).join(' '),t.descricao].filter(Boolean).join(' · '));title.type='button';title.title='Abrir tarefa';title.onclick=()=>quickTaskSheet({},t);col.append(title,desc);const meta=nexoTaskMeta(t);if(meta)col.append(meta);const summary=checklistSummary(t);if(summary)col.append(el('span','nexo-checklist-chip','☑ '+summary));if(iso(t.prazo)&&!(['today','upcoming'].includes(ui.page)&&iso(t.prazo)>=day())){const when=el('span','mobile-due-tag'+(!done(t)&&iso(t.prazo)<day()?' is-late':''),!done(t)&&iso(t.prazo)<day()?'Atrasada · '+fmt(t.prazo):fmt(t.prazo));col.append(when);}label.append(check,col);const p=el('div','row-project'),projectName=project(t)?.nome||'Pessoal';p.append(el('span','tag',projectName));const due=el('div','row-due');if(iso(t.prazo)){const tag=el('span','tag'+(!done(t)&&iso(t.prazo)<day()?' overdue':''),fmt(t.prazo));due.append(tag);}else due.append(el('span','subtle-label','—'));const cols=kanbanColumns(),stage=kanbanColumnFor(t,cols),status=makeStageControl(t,cols,kanbanKey(),stage,true);row.style.setProperty('--task-stage-color',stage.color);const actions=el('div','row-actions'),star=button(important(t)?'★':'☆',()=>action('patchTask',{id:t.id,changes:{importante:!important(t)}}),'mini-icon'+(important(t)?' on':''));star.title='Importante';star.setAttribute('aria-label',(important(t)?'Remover dos importantes: ':'Marcar importante: ')+t.titulo);star.setAttribute('aria-pressed',String(important(t)));const more=button(icon('dots'),()=>nexoTaskMenu(t),'mini-icon');more.title='Mais ações';more.setAttribute('aria-label','Mais ações: '+t.titulo);actions.append(status,makeListPriorityControl(t),star,more);row.append(label,p,due,actions);row.onclick=e=>{if(!e.target.closest('button,input,a,select,textarea'))quickTaskSheet({},t);};row.title='Abrir tarefa: '+t.titulo;nexoRowGestures(row,t);return row;}
function taskPayload(t,change={}){return {...t,...change,importante:change.importante===undefined?important(t):change.importante,prioridade:change.prioridade===undefined?asPriority(t):change.prioridade};}
async function toggleTask(t,checked){const before=t.status,after=checked?'concluida':'pendente';if(before===after)return;
 const ok=await action('patchTask',{id:t.id,changes:{status:after}},{notify:false});
 if(ok)toast(checked?'Tarefa concluída.':'Tarefa reaberta.',false,()=>action('patchTask',{id:t.id,changes:{status:before}},{notify:false}));
}

/* Quadros personalizados persistidos no Sheets: a coluna visual é independente do status legado. */
const KANBAN_DEFAULT=[
 {id:'pendente',title:'A fazer',status:'pendente',color:'#84a5e5'},
 {id:'em_andamento',title:'Em andamento',status:'em_andamento',color:'#487ac9'},
 {id:'concluida',title:'Concluídas',status:'concluida',color:'#2e5aab'}
];
function kanbanKey(){return ui.page.startsWith('project:')?ui.page:'global';}
function kanbanColumns(key=kanbanKey()){
 const item=state.kanbanBoards.find(b=>b.id===key);
 try {
  const raw=typeof item?.colunas_json==='string'?JSON.parse(item.colunas_json):null;
  if(Array.isArray(raw)&&raw.length>=3&&raw.every(x=>x&&typeof x.id==='string'&&typeof x.title==='string'&&STATUS.some(s=>s[0]===x.status)&&/^#[a-fA-F0-9]{6}$/.test(x.color||'')))return raw;
 }catch(e){}
 return KANBAN_DEFAULT;
}
function kanbanAssignments(t){try{const x=JSON.parse(t.kanban_posicoes||'{}');return x&&typeof x==='object'&&!Array.isArray(x)?x:{};}catch(e){return {};}}
function kanbanColumnFor(t,cols,key=kanbanKey()){
 const assigned=kanbanAssignments(t)[key];
 return cols.find(c=>c.id===assigned&&c.status===t.status)||cols.find(c=>c.status===t.status)||cols[0];
}

function kanbanSavedOrder(key=kanbanKey()){
 const board=state.kanbanBoards.find(x=>x.id===key);
 try{const ids=JSON.parse(board?.ordem_tarefas_json||'[]');return Array.isArray(ids)?ids.filter(x=>typeof x==='string'):[];}catch(e){return [];}
}
function kanbanSortTasks(tasks,key=kanbanKey()){
 const ids=kanbanSavedOrder(key),index=new Map(ids.map((id,i)=>[id,i]));
 return [...tasks].sort((a,b)=>(index.has(a.id)?index.get(a.id):Number.MAX_SAFE_INTEGER)-(index.has(b.id)?index.get(b.id):Number.MAX_SAFE_INTEGER));
}
function kanbanReorderCard(dragId,targetId,after=false,visible=[]){
 const key=kanbanKey(),existing=kanbanSavedOrder(key);
 const list=[...new Set([...existing,...visible.map(x=>String(x.id))])];
 if(!list.includes(dragId)||!list.includes(targetId)||dragId===targetId)return;
 if(list.length>500){toast('Este quadro tem muitas tarefas para a ordenação personalizada.',true);return;}
 list.splice(list.indexOf(dragId),1);
 const at=list.indexOf(targetId)+(after?1:0);
 list.splice(at,0,dragId);
 enqueueWrite('saveKanbanOrder',{id:key,taskIds:list},{notify:false});
}

function kanbanMove(t,col,key=kanbanKey()){
 if(ui.busy)return;
 const positions={...kanbanAssignments(t),[key]:col.id};
 action('patchTask',{id:t.id,changes:{status:col.status,kanban_posicoes:JSON.stringify(positions)}});
}
function kanbanEditor(key=kanbanKey()){
 const rows=kanbanColumns(key).map(x=>({...x}));
 const modal=showModal('Personalizar colunas do Kanban');
 modal.append(el('p','kanban-editor-help','Renomeie, escolha a cor, reordene e adicione etapas. A configuração fica sincronizada entre seus dispositivos.'));
 const list=el('div','kanban-editor-list');modal.append(list);
 function paint(){
  list.replaceChildren();
  rows.forEach((col,i)=>{
   const row=el('div','kanban-editor-row');
   row.dataset.columnId=col.id;
   const handle=el('span','kanban-drag-handle','⠿');handle.draggable=true;handle.title='Arrastar para reordenar a coluna';handle.setAttribute('aria-label','Arrastar coluna '+col.title);handle.setAttribute('role','img');
   handle.ondragstart=e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-nexo-kanban-editor',col.id);row.classList.add('is-dragging');};
   handle.ondragend=()=>row.classList.remove('is-dragging');
   row.ondragover=e=>{if(e.dataTransfer?.types.includes('application/x-nexo-kanban-editor')){e.preventDefault();row.classList.add('is-drag-target');}};
   row.ondragleave=()=>row.classList.remove('is-drag-target');
   row.ondrop=e=>{const id=e.dataTransfer?.getData('application/x-nexo-kanban-editor');if(!id)return;e.preventDefault();const from=rows.findIndex(x=>x.id===id),to=rows.findIndex(x=>x.id===col.id);if(from>=0&&to>=0&&from!==to){rows.splice(to,0,rows.splice(from,1)[0]);paint();}};
   const [titleWrap,title]=formField('Nome da coluna',col.title);
   title.maxLength=40;title.required=true;title.oninput=()=>col.title=title.value;
   const [colorWrap,color]=formField('Cor',col.color,'color');color.oninput=()=>col.color=color.value;
   const [statusWrap,status]=formField('Tipo de etapa',col.status,'select');
   [['pendente','Pendente'],['em_andamento','Em andamento'],['concluida','Concluída']].forEach(([v,label])=>status.append(new Option(label,v)));
   status.value=col.status;status.onchange=()=>col.status=status.value;
   const controls=el('div','kanban-editor-controls');
   handle.tabIndex=0;handle.setAttribute('role','button');handle.title='Arraste para ordenar. Pelo teclado, use Alt + seta para cima ou para baixo.';
   handle.onkeydown=e=>{const delta=e.altKey&&e.key==='ArrowUp'?-1:e.altKey&&e.key==='ArrowDown'?1:0;
    if(!delta)return;e.preventDefault();const to=i+delta;if(to<0||to>=rows.length)return;
    [rows[i],rows[to]]=[rows[to],rows[i]];paint();list.querySelectorAll('.kanban-drag-handle')[to]?.focus();
   };
   const del=button('Excluir',()=>{if(rows.length<=3){toast('Mantenha pelo menos três colunas.',true);return;}if(!confirm('Excluir esta coluna? As tarefas voltarão à etapa padrão correspondente.'))return;rows.splice(i,1);paint();},'btn danger');
   for(const [delta,label,glyph] of [[-1,'Subir coluna','↑'],[1,'Descer coluna','↓']]){
    const to=i+delta,move=button(glyph,()=>{if(to<0||to>=rows.length)return;modalDirty=true;[rows[i],rows[to]]=[rows[to],rows[i]];paint();list.querySelectorAll('.kanban-drag-handle')[to]?.focus();},'btn');
    move.disabled=to<0||to>=rows.length;move.setAttribute('aria-label',label+' '+col.title);controls.append(move);
   }
   controls.append(del);row.append(handle,titleWrap,colorWrap,statusWrap,controls);list.append(row);
  });
 }
 paint();
 const add=button('＋ Adicionar coluna',()=>{if(rows.length>=12){toast('Limite de 12 colunas por quadro.',true);return;}rows.push({id:'col_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,6),title:'Nova etapa',color:'#6795de',status:'pendente'});paint();list.lastElementChild?.querySelector('input')?.focus();},'btn kanban-add-column');
 modal.append(add);
 footer(modal,()=>{
  if(rows.some(x=>!x.title.trim())){toast('Dê um nome a todas as colunas.',true);return;}
  if(!STATUS.every(([status])=>rows.some(x=>x.status===status))){toast('O quadro precisa de ao menos uma coluna pendente, em andamento e concluída.',true);return;}
  return action('saveKanbanBoard',{id:key,columns:rows.map(x=>({...x,title:x.title.trim()}))});
 });
}
function renderBoard(region,data){
 const key=kanbanKey(),cols=kanbanColumns(key),wrapper=el('div','kanban-wrap');
 const toolbar=el('div','kanban-toolbar');
 toolbar.append(el('span','kanban-description',key==='global'?'Quadro geral · personalizado':'Quadro deste projeto'));
 toolbar.append(button('⚙ Personalizar colunas',()=>kanbanEditor(key),'btn kanban-customize'));
 wrapper.append(toolbar);
 const board=el('div','board kanban-flexible');board.setAttribute('role','region');board.setAttribute('aria-label','Quadro Kanban de tarefas');
 board.style.setProperty('--kanban-count',String(cols.length));
 cols.forEach(colData=>{
  const col=el('section','board-col kanban-column');
  col.style.setProperty('--kanban-color',colData.color);
  const head=el('div','board-col-head');
  const dot=el('span','project-dot');dot.style.backgroundColor=colData.color;
  const heading=el('span','kanban-column-title',colData.title);
  const tasks=kanbanSortTasks(data.filter(t=>kanbanColumnFor(t,cols,key).id===colData.id),key);
  const count=el('span','board-count',tasks.length);
  const change=button('⋯',()=>kanbanEditor(key),'kanban-column-menu');change.title='Editar colunas';
  const moveHandle=el('span','kanban-board-drag','⠿');moveHandle.draggable=true;moveHandle.title='Arrastar para mudar a ordem das colunas';moveHandle.setAttribute('aria-label','Arrastar coluna '+colData.title);moveHandle.ondragstart=e=>{e.stopPropagation();e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-nexo-kanban-column',colData.id);col.classList.add('is-dragging');};moveHandle.ondragend=()=>col.classList.remove('is-dragging');
  head.append(moveHandle,dot,heading,count,change);col.append(head);
  col.ondragover=e=>{if(e.dataTransfer?.types.includes('text/plain')||e.dataTransfer?.types.includes('application/x-nexo-kanban-column')){e.preventDefault();col.classList.add('drag-over');}};
  col.ondragleave=e=>{if(!col.contains(e.relatedTarget))col.classList.remove('drag-over');};
  col.ondrop=e=>{e.preventDefault();col.classList.remove('drag-over');const columnId=e.dataTransfer?.getData('application/x-nexo-kanban-column');if(columnId){const next=cols.map(x=>({...x})),from=next.findIndex(x=>x.id===columnId),to=next.findIndex(x=>x.id===colData.id);if(from>=0&&to>=0&&from!==to){next.splice(to,0,next.splice(from,1)[0]);enqueueWrite('saveKanbanBoard',{id:key,columns:next});}return;}const t=state.tasks.find(x=>x.id===e.dataTransfer?.getData('text/plain'));if(t)kanbanMove(t,colData,key);};
  for(const t of tasks){
   const card=el('article','board-card kanban-status-line');card.style.setProperty('--task-stage-color',colData.color);card.dataset.kanbanTaskId=String(t.id);card.draggable=true;card.tabIndex=0;
   card.setAttribute('role','button');card.setAttribute('aria-label','Abrir tarefa: '+t.titulo+' · Alt + setas para ordenar');
   let dragging=false;
   card.ondragstart=e=>{dragging=true;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',t.id);card.classList.add('kanban-card-moving');};
   card.ondragend=()=>{card.classList.remove('kanban-card-moving');setTimeout(()=>{dragging=false;},100);};
   card.ondragover=e=>{if(e.dataTransfer?.types.includes('text/plain')){e.preventDefault();e.stopPropagation();card.classList.add('kanban-card-target');}};
   card.ondragleave=()=>card.classList.remove('kanban-card-target');
   card.ondrop=e=>{const source=e.dataTransfer?.getData('text/plain');if(!source)return;e.preventDefault();e.stopPropagation();card.classList.remove('kanban-card-target');card.dataset.justDropped='1';setTimeout(()=>delete card.dataset.justDropped,180);
    if(source===t.id)return;
    const moving=state.tasks.find(x=>String(x.id)===source);if(!moving)return;
    const after=e.clientY>card.getBoundingClientRect().top+card.getBoundingClientRect().height/2;
    if(kanbanColumnFor(moving,cols,key).id!==colData.id)kanbanMove(moving,colData,key);
    kanbanReorderCard(moving.id,t.id,after,data);
   };
   card.onclick=e=>{if(!dragging&&!card.dataset.justDropped&&!e.target.closest('select,button'))taskModal(t);};
   card.onkeydown=e=>{
    if(e.target!==card)return;
    if(e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')){
     e.preventDefault();
     const idx=tasks.findIndex(x=>x.id===t.id),direction=e.key==='ArrowUp'?-1:1,target=tasks[idx+direction];
     if(target){kanbanReorderCard(t.id,target.id,direction>0,data);toast('Ordem da tarefa atualizada.');}
     return;
    }
    if(e.key==='Enter'||e.key===' '){e.preventDefault();taskModal(t);}
   };
   const top=el('div','kanban-card-top');
   const complete=button(done(t)?icon('check'):'',()=>toggleTask(t,!done(t)),'kanban-complete'+(done(t)?' is-complete':''));
   complete.title=done(t)?'Reabrir tarefa':'Marcar tarefa como concluída';
   complete.setAttribute('aria-label',complete.title+': '+t.titulo);
   complete.setAttribute('aria-pressed',String(done(t)));
   const title=el('button','kanban-card-title',t.titulo);title.type='button';title.title='Abrir detalhes da tarefa';title.onclick=()=>taskModal(t);
   const priorityWrap=el('div','kanban-priority-wrap');
   const priority=button(PRIORITY_SYMBOLS[asPriority(t)],()=>{const opened=priorityWrap.classList.toggle('is-open');priority.setAttribute('aria-expanded',String(opened));if(opened)priorityWrap.querySelector('.kanban-priority-menu button')?.focus();},'kanban-priority-icon priority-'+asPriority(t));
   priority.title='Prioridade: '+PRIORITIES[asPriority(t)]+' · alterar prioridade';
   priority.setAttribute('aria-label',priority.title);priority.setAttribute('aria-expanded','false');
   priority.setAttribute('aria-haspopup','true');
   const priorityMenu=el('div','kanban-priority-menu');
   priorityMenu.setAttribute('role','group');priorityMenu.setAttribute('aria-label','Escolher prioridade da tarefa');
   [1,2,3,4].forEach(level=>{const option=button('<span class="kanban-choice-icon task-priority-symbol priority-'+level+'">'+PRIORITY_SYMBOLS[level]+'</span><span class="kanban-status-menu-label">'+safe(PRIORITIES[level])+'</span>'+(asPriority(t)===level?'<span class="kanban-choice-selected" aria-hidden="true">✓</span>':''),()=>action('patchTask',{id:t.id,changes:{prioridade:level}},{notify:false}),'kanban-priority-option priority-'+level+(asPriority(t)===level?' selected':''));option.setAttribute('aria-label','Prioridade '+PRIORITIES[level]);priorityMenu.append(option);});
   priorityWrap.addEventListener('focusout',e=>{if(!priorityWrap.contains(e.relatedTarget)){priorityWrap.classList.remove('is-open');priority.setAttribute('aria-expanded','false');}});
   priorityWrap.append(priority,priorityMenu);
    const importantButton=button(important(t)?'★':'☆',()=>action('patchTask',{id:t.id,changes:{importante:!important(t)}},{notify:false}),'kanban-importance-icon'+(important(t)?' is-important':''));
    importantButton.title=important(t)?'Remover de importantes':'Marcar como importante';
    importantButton.setAttribute('aria-label',importantButton.title+': '+t.titulo);
    importantButton.setAttribute('aria-pressed',String(important(t)));
    const stageWrap=makeStageControl(t,cols,key,colData);
    top.append(complete,title,stageWrap,importantButton,priorityWrap);card.append(top);
   const meta=el('div','kanban-card-meta');
   meta.append(el('span','kanban-project-name',project(t)?.nome||'Pessoal'));
   if(iso(t.prazo)){const overdue=!done(t)&&iso(t.prazo)<day();meta.append(el('span','kanban-due'+(overdue?' is-overdue':''),(overdue?'Atrasada · ':'')+fmt(t.prazo)));}
   card.append(meta);const summary=checklistSummary(t);if(summary)card.append(el('span','nexo-checklist-chip','☑ '+summary));
   const detail=button(icon('dots'),()=>taskModal(t),'kanban-detail-btn');detail.title='Mais detalhes da tarefa';detail.setAttribute('aria-label','Editar '+t.titulo);
   top.append(detail);
   const reorder=el('div','suan-reorder-controls');
   const at=tasks.findIndex(x=>x.id===t.id);
   for(const [delta,label,glyph] of [[-1,'Mover tarefa para cima','↑'],[1,'Mover tarefa para baixo','↓']]){
    const target=tasks[at+delta],move=button(glyph,()=>{if(target)kanbanReorderCard(t.id,target.id,delta>0,data);},'btn');
    move.disabled=!target;move.setAttribute('aria-label',label+': '+t.titulo);reorder.append(move);
   }
   card.append(reorder);if(done(t))card.classList.add('is-done');col.append(card);
  }
  if(!tasks.length)col.append(el('p','kanban-empty-column','Sem tarefas nesta etapa'));
  const addCard=button('＋ Adicionar tarefa',()=>taskModal(null,{status:colData.status,kanbanColumn:colData.id,boardKey:key,projectId:key.startsWith('project:')?key.slice(8):''}),'kanban-inline-create');
  addCard.title='Criar tarefa na coluna '+colData.title;
  col.append(addCard);
  board.append(col);
 });
 wrapper.append(board);region.append(wrapper);
}
/* Projetos e listas especiais compartilham o mesmo hub visual;
   conteúdos especializados continuam nos registros originais, sem conversão destrutiva. */
function projectFavorite(p){return p.favorito===true||String(p.favorito).toLowerCase()==='true';}
function projectFavoriteToggle(p){return action('setProjectFavorite',{id:p.id,favorito:!projectFavorite(p)},{notify:false});}
async function deleteProjectSafe(p){
 const count=state.tasks.filter(t=>String(t.projeto_id)===String(p.id)).length;
 if(count){toast('Este projeto possui '+count+' tarefa(s). Mova essas tarefas antes de excluí-lo.',true);return false;}
 if(!confirm('Mover o projeto "'+p.nome+'" para a Lixeira? Você poderá restaurá-lo.'))return false;
 const ok=await action('removeProject',p.id,{notify:false});
 if(ok){toast('Projeto movido para a Lixeira.');if(ui.page==='project:'+p.id)navigate('projects');}
 return ok;
}
function projectCard(p,index){
 const active=projectFavorite(p);
 const tasks=state.tasks.filter(t=>String(t.projeto_id)===String(p.id));
 const finished=tasks.filter(done).length;
 const card=el('article','project-card nexo-hub-card'+(active?' is-favorite':''));suanMarkNode(card,'project',p.id);
 const color=/^#[a-f0-9]{6}$/i.test(p.cor||'')?p.cor:PALETTE[index%PALETTE.length];
 card.style.setProperty('--project-hue',color);
 const head=el('div','nexo-hub-card-head'),mark=el('span','nexo-project-mark',String(p.nome||'P').trim().charAt(0).toUpperCase());
 mark.setAttribute('aria-hidden','true');
 const actions=el('div','nexo-hub-actions');
 const fav=button(active?'★':'☆',()=>projectFavoriteToggle(p),'nexo-hub-favorite'+(active?' active':''));
 fav.setAttribute('aria-label',(active?'Remover dos favoritos: ':'Favoritar: ')+p.nome);
 fav.setAttribute('aria-pressed',String(active));fav.title=active?'Desfavoritar projeto':'Favoritar projeto';
 const edit=button(icon('list'),()=>projectModal(p),'nexo-hub-icon');
 edit.title='Editar '+p.nome;edit.setAttribute('aria-label',edit.title);
 const remove=button(icon('x'),()=>deleteProjectSafe(p),'nexo-hub-icon nexo-hub-delete');
 remove.title='Excluir '+p.nome;remove.setAttribute('aria-label',remove.title);
 actions.append(fav,edit,remove);head.append(mark,actions);
 const title=button(safe(p.nome),()=>navigate('project:'+p.id),'nexo-hub-title');
 const desc=el('p','nexo-hub-desc',p.descricao||'Organize suas tarefas neste projeto.');
 const progress=el('div','project-progress'),bar=el('span');
 progress.setAttribute('role','progressbar');progress.setAttribute('aria-label','Conclusão do projeto '+p.nome);progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax','100');progress.setAttribute('aria-valuenow',String(tasks.length?Math.round(finished/tasks.length*100):0));progress.setAttribute('aria-valuetext',tasks.length?finished+' de '+tasks.length+' tarefas concluídas':'Sem tarefas');
 bar.style.width=(tasks.length?Math.round(finished/tasks.length*100):0)+'%';
 progress.append(bar);
 const foot=el('div','project-card-foot');
 foot.append(el('span','',finished+' de '+tasks.length+' concluídas'),el('span','',tasks.length?Math.round(finished/tasks.length*100)+'%':'Sem tarefas'));
 const open=button('Abrir projeto '+icon('chev'),()=>navigate('project:'+p.id),'nexo-hub-open');
 card.append(head,title,desc,progress,foot,open);
 return card;
}
const SPECIAL_CATEGORIES=[
 {kind:'compras',name:'Mercado e compras',icon:'list',description:'Compras, quantidades e preços.'},
 {kind:'rotinas',name:'Remédios e rotinas',icon:'clock',description:'Medicamentos, horários e atividades recorrentes.'},
 {kind:'financas',name:'Finanças',icon:'chart',description:'Metas, parcelas e pagamentos.'}
];
function specialGroupKind(page=ui.page){
 const found=/^special-group:(compras|rotinas|financas)$/.exec(String(page));
 return found?found[1]:'';
}
function specialCategoryCard(group){
 const lists=extraLoaded?state.extras.listas.filter(list=>list.tipo===group.kind):[];
 const card=el('article','nexo-special-category-card');
 card.setAttribute('data-category',group.kind);
 const top=el('div','nexo-special-category-head'),symbol=el('span','nexo-special-category-icon');
 symbol.innerHTML=icon(group.icon);symbol.setAttribute('aria-hidden','true');
 const title=button(group.name,()=>navigate('special-group:'+group.kind),'nexo-special-category-title');
 top.append(symbol,title);
 const desc=el('p','nexo-special-category-desc',group.description);
 const count=el('p','nexo-special-category-count',extraLoaded?lists.length+(lists.length===1?' lista cadastrada':' listas cadastradas'):'Carregando listas…');
 const actions=el('div','nexo-special-category-actions');
 const open=button('Ver categoria '+icon('chev'),()=>navigate('special-group:'+group.kind),'nexo-special-category-open');
 const create=button(icon('plus')+' Criar lista',()=>specialListModal(group.kind),'nexo-special-category-create');
 actions.append(open,create);
 card.append(top,desc,count,actions);return card;
}
function specialProjectCard(list){
 const typeInfo={compras:['Compras','list'],financas:['Finanças','chart'],rotinas:['Rotinas','clock']};
 const [type,ico]=typeInfo[list.tipo]||['Lista','folder'];
 const items=state.extras.itens.filter(item=>String(item.lista_id)===String(list.id));
 const card=el('article','project-card nexo-hub-card nexo-special-project-card');
 const head=el('div','nexo-hub-card-head'),mark=el('span','nexo-special-project-mark');
 mark.innerHTML=icon(ico);mark.setAttribute('aria-hidden','true');
 const actions=el('div','nexo-hub-actions');
 const edit=button(icon('list'),()=>specialListModal(list.tipo,list),'nexo-hub-icon');
 edit.title='Editar lista '+list.nome;edit.setAttribute('aria-label',edit.title);
 const remove=button(icon('x'),()=>{
  if(items.length){toast('Remova os itens desta lista antes de excluí-la.',true);return;}
  if(confirm('Excluir a lista "'+list.nome+'"?'))extraAction('deleteListaEspecial',list.id);
 },'nexo-hub-icon nexo-hub-delete');
 remove.title='Excluir lista '+list.nome;remove.setAttribute('aria-label',remove.title);
 actions.append(edit,remove);head.append(mark,actions);
 const title=button(safe(list.nome),()=>navigate('special:'+list.id),'nexo-hub-title');
 const desc=el('p','nexo-hub-desc',list.descricao||type+' · Seus registros permanecem preservados.');
 const meta=el('div','nexo-special-project-meta',type+' · '+items.length+(items.length===1?' item':' itens'));
 const open=button('Abrir conteúdo '+icon('chev'),()=>navigate('special:'+list.id),'nexo-hub-open');
 card.append(head,title,desc,meta,open);
 return card;
}
function projectsOverview(app){
 heading(app);
 const choose=el('div','project-view-toggle');
 choose.append(button(icon('list')+' Projetos',()=>{ui.mode='list';preferences.views.projects='list';savePreferences();render();},ui.mode==='list'?'active':''),
 button(icon('board')+' Kanban',()=>{ui.mode='board';preferences.views.projects='board';savePreferences();render();},ui.mode==='board'?'active':''));
 app.append(choose);
 if(ui.mode==='board'){app.append(el('p','nexo-board-clarification','Kanban geral de tarefas · os projetos aparecem no modo Projetos.'));const region=el('div');renderBoard(region,scoped());app.append(region);}
 else{
 const ordered=[...state.projects].filter(p=>p&&p.id&&!([true,'true','TRUE'].includes(p.arquivado))).sort((a,b)=>{
  if(projectFavorite(a)!==projectFavorite(b))return projectFavorite(a)?-1:1;
  return String(a.nome||'').localeCompare(String(b.nome||''),'pt-BR',{sensitivity:'base'});
 });
 const section=el('section','nexo-hub-section');
 section.append(el('h2','nexo-hub-section-title','Projetos de tarefas'));
 const grid=el('div','project-overview nexo-hub-grid');
 if(!ordered.length)grid.append(empty('Comece com um projeto','Crie seu primeiro projeto.'));
 ordered.forEach((p,i)=>grid.append(projectCard(p,i)));
 section.append(grid);app.append(section);
 }
 const listsSection=el('section','nexo-hub-section');
 const title=el('div','nexo-hub-section-header');
 title.append(el('h2','nexo-hub-section-title','Listas e conteúdos'));
 title.append(button(icon('refresh')+' Atualizar listas',()=>{loadExtras(true).then(render).catch(e=>{extraLoadError=e.message||String(e);render();});},'btn nexo-hub-refresh'));
 title.append(button(icon('plus')+' Nova lista',()=>specialListModal(),'btn nexo-hub-new-list'));
 listsSection.append(title);
 const categories=el('div','nexo-special-category-grid');
 SPECIAL_CATEGORIES.forEach(group=>categories.append(specialCategoryCard(group)));
 listsSection.append(categories);
 const existingTitle=el('h3','nexo-hub-existing-title','Listas cadastradas');
 listsSection.append(existingTitle);
 if(!extraLoaded){
  const holder=el('div','nexo-content-pending');
  holder.append(el('p','special-muted',extraLoadError?'Não foi possível carregar suas listas.':'Carregando listas…'));
  if(extraLoadError)holder.append(button('Tentar novamente',()=>loadExtras(true).then(render).catch(e=>{extraLoadError=e.message||String(e);render();}),'btn'));
  listsSection.append(holder);
 }else{
  const listGrid=el('div','project-overview nexo-hub-grid');
  const lists=[...state.extras.listas].sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR'));
  if(!lists.length)listGrid.append(el('p','special-muted','Você ainda não tem listas. Crie uma lista de compras, finanças ou rotinas.'));
  lists.forEach(list=>listGrid.append(specialProjectCard(list)));
  listsSection.append(listGrid);
 }
 app.append(listsSection);
}

/* Calendário com meses completos e painel de tarefas do dia. */
let calendarSelected=day();
function calendar(app){
 heading(app);
 const selected=calendarSelected||day(),year=ui.month.getFullYear(),month=ui.month.getMonth();
 const head=el('div','calendar-head nexo-calendar-head'),title=el('h2','calendar-month-label',new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric'}).format(ui.month)),arrows=el('div','cal-arrows');
 const prev=button(icon('chev'),()=>{ui.month=new Date(year,month-1,1);calendarSelected=day(ui.month);render();},'cal-nav-btn');
 prev.setAttribute('aria-label','Mês anterior');prev.title='Mês anterior';
 const todayBtn=button(icon('calendar')+' Hoje',()=>{ui.month=new Date();calendarSelected=day();render();},'cal-today-btn');
 const next=button(icon('chev'),()=>{ui.month=new Date(year,month+1,1);calendarSelected=day(ui.month);render();},'cal-nav-btn');
 next.setAttribute('aria-label','Próximo mês');next.title='Próximo mês';
 const picker=el('input','cal-month-picker');picker.type='month';picker.value=day(ui.month).slice(0,7);picker.setAttribute('aria-label','Escolher mês');
 picker.onchange=()=>{if(!/^\d{4}-\d{2}$/.test(picker.value))return;const [y,m]=picker.value.split('-').map(Number);if(y<1900||y>2200||m<1||m>12)return;ui.month=new Date(y,m-1,1);calendarSelected=day(ui.month);render();};
 suanDateControl(picker);
 arrows.append(prev,todayBtn,next,picker);head.append(title,arrows);app.append(head);
 const selectedControl=el('div','suan-calendar-jump');const [selectedField,selectedInput]=formField('Ir para uma data',selected,'date');selectedInput.onchange=()=>{const d=parseDate(selectedInput.value);if(!d)return;ui.month=new Date(d.getFullYear(),d.getMonth(),1);calendarSelected=day(d);render();};selectedControl.append(selectedField);app.append(selectedControl);
 const byDate=new Map();
 state.tasks.forEach(t=>{const d=iso(t.prazo);if(!d)return;if(!byDate.has(d))byDate.set(d,[]);byDate.get(d).push(t);});
 const prefix=day(new Date(year,month,1)).slice(0,7),monthTasks=state.tasks.filter(t=>iso(t.prazo).startsWith(prefix));
 const overview=el('div','calendar-overview');
 overview.append(el('span','',monthTasks.length+' tarefa(s) com prazo neste mês'),el('span','',monthTasks.filter(done).length+' concluída(s)'));app.append(overview);
 const layout=el('div','nexo-calendar-layout'),grid=el('div','calendar-grid nexo-calendar-grid');
 ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].forEach(x=>grid.append(el('div','weekday',x)));
 const offset=new Date(year,month,1).getDay(),total=new Date(year,month+1,0).getDate(),cells=Math.ceil((offset+total)/7)*7;
 for(let i=0;i<cells;i++){
  const val=new Date(year,month,i-offset+1),date=day(val),outside=val.getMonth()!==month;
  const cell=el('div','day-cell'+(outside?' outside':'')+(date===day()?' is-today':'')+(date===selected?' is-selected':''));
  const choose=button(String(val.getDate()),()=>{if(outside)ui.month=new Date(val.getFullYear(),val.getMonth(),1);calendarSelected=date;render();},'calendar-day-button');
  choose.setAttribute('aria-label','Ver tarefas de '+new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'long',year:'numeric'}).format(val));
  choose.setAttribute('aria-pressed',String(date===selected));if(date===day())choose.setAttribute('aria-current','date');choose.dataset.calendarDate=date;cell.append(choose);
  choose.addEventListener('keydown',event=>{const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};if(!(event.key in offsets))return;event.preventDefault();const d=new Date(val.getFullYear(),val.getMonth(),val.getDate()+offsets[event.key]);ui.month=new Date(d.getFullYear(),d.getMonth(),1);calendarSelected=day(d);render();document.querySelector('[data-calendar-date="'+calendarSelected+'"]')?.focus({preventScroll:true});});
  // A célula inteira seleciona o dia. Controles internos preservam suas próprias ações.
  cell.onclick=e=>{
   if(e.target.closest('button,a,input,select,textarea'))return;
   choose.click();
  };
  cell.title='Selecionar '+new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'long',year:'numeric'}).format(val);
  const tasks=[...(byDate.get(date)||[])].sort((a,b)=>Number(done(a))-Number(done(b))||asPriority(a)-asPriority(b));
  tasks.slice(0,2).forEach(t=>{
   const task=button((done(t)?'✓ ':'')+safe(t.titulo),()=>taskModal(t),'day-task'+(done(t)?' calendar-task-done':''));
   task.title=t.titulo;task.setAttribute('aria-label','Editar tarefa '+t.titulo);cell.append(task);
  });
  if(tasks.length>2)cell.append(button('+'+(tasks.length-2)+' tarefas',()=>{calendarSelected=date;render();},'calendar-more-count'));
  if(tasks.length)cell.append(el('span','calendar-day-count',String(tasks.length)));
  grid.append(cell);
 }
 layout.append(grid);
 const agenda=el('section','calendar-agenda'),agendaHead=el('div','calendar-agenda-head');
 agendaHead.append(el('span','calendar-agenda-eyebrow','AGENDA DO DIA'),el('h3','',new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long'}).format(parseDate(selected))));
 agenda.append(agendaHead,button(icon('plus')+' Nova tarefa',()=>taskModal(null,{dueDate:selected}),'btn primary calendar-agenda-add'));
 const list=[...(byDate.get(selected)||[])].sort((a,b)=>Number(done(a))-Number(done(b))||asPriority(a)-asPriority(b));
 if(!list.length)agenda.append(el('p','calendar-agenda-empty','Nenhuma tarefa com prazo nesta data.'));
 list.forEach(t=>{
  const row=el('div','calendar-agenda-item'+(done(t)?' is-done':''));suanMarkNode(row,'task',t.id);
  const check=el('input');check.type='checkbox';check.checked=done(t);check.setAttribute('aria-label','Marcar conclusão de '+t.titulo);check.onchange=()=>toggleTask(t,check.checked);
  const content=el('div','calendar-agenda-item-text'),name=button(safe(t.titulo),()=>taskModal(t),'calendar-agenda-title');
  name.title='Editar tarefa';content.append(name,el('small','',(project(t)?.nome||'Pessoal')+' · '+PRIORITIES[asPriority(t)]));row.append(check,content);
  row.onclick=e=>{if(!e.target.closest('button,input,a,select,textarea'))taskModal(t);};
  row.title='Abrir detalhes de '+t.titulo;
  agenda.append(row);
 });
 layout.append(agenda);app.append(layout);
}
let modalDirty=false, modalInitialFocus=null;
function showModal(title,detail=false){
 nexoCloseHook=null;
 const layer=$('modal-layer');layer.classList.toggle('task-side-panel',Boolean(detail));layer.classList.remove('nexo-quick-layer','nexo-min-layer');layer.style.bottom='';if(layer.classList.contains('hidden'))modalInitialFocus=$('sidebar').classList.contains('open')?$('menu-toggle'):document.activeElement;modalDirty=false;
 closeMobileDrawer(false);if(state.loaded){$('shell').inert=true;$('mobile-bottom-nav').inert=true;}layer.classList.remove('hidden');layer.replaceChildren();const dialog=el('div','modal'),head=el('div','modal-head');
 dialog.tabIndex=-1;dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label',title);
 const close=button(icon('x'),()=>hideModal(),'icon-btn');close.setAttribute('aria-label','Fechar diálogo');head.append(el('h2','',title),close);dialog.append(head);layer.append(dialog);
 dialog.addEventListener('input',e=>{modalDirty=true;if(e.target?.setCustomValidity)e.target.setCustomValidity('');});dialog.addEventListener('change',()=>{modalDirty=true;});
 // O foco permanece dentro do diálogo para navegação por teclado e leitor de tela.
 dialog.addEventListener('keydown',e=>{
  if(e.key!=='Tab')return;
  const focusable=[...dialog.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')]
   .filter(node=>node.getAttribute('aria-hidden')!=='true'&&getComputedStyle(node).visibility!=='hidden'&&node.getClientRects().length);
  if(!focusable.length){e.preventDefault();dialog.focus();return;}
  const first=focusable[0],last=focusable[focusable.length-1];
  if(e.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){e.preventDefault();last.focus();}
  else if(!e.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){e.preventDefault();first.focus();}
 });
 layer.onclick=e=>{if(e.target===layer)hideModal();};
 queueMicrotask(()=>{if(dialog.isConnected&&dialog.contains(document.activeElement)===false)head.querySelector('button')?.focus({preventScroll:true});});
 return dialog;
}
let nexoCloseHook=null;
/* Foco inicial adiado sem roubar o campo que a pessoa já tocou. */
function nexoAutoFocus(target,delay=30){setTimeout(()=>{const a=document.activeElement;if(!target?.isConnected)return;if(a&&a!==target&&a.matches?.('input,textarea,select,[contenteditable="true"]'))return;target.focus();},delay);}
function hideModal(force=false){
 if(!force&&nexoCloseHook){const hook=nexoCloseHook;nexoCloseHook=null;if(modalDirty&&hook())return true;}
 if(force)nexoCloseHook=null;
 if(modalDirty&&!force&&!window.confirm('Descartar alterações que ainda não foram salvas?'))return false;
 closeStagePopover();modalDirty=false;$('modal-layer').classList.add('hidden');$('modal-layer').classList.remove('task-side-panel','nexo-quick-layer','nexo-min-layer');$('modal-layer').style.bottom='';$('modal-layer').replaceChildren();
 if(state.loaded){$('shell').inert=false;$('mobile-bottom-nav').inert=false;}
 if(modalInitialFocus?.isConnected)modalInitialFocus.focus();modalInitialFocus=null;return true;
}
function suanDateControl(input){input.classList.add('suan-date-control');if(input.type==='date'||input.type==='month')input.addEventListener('keydown',event=>{if(event.altKey&&event.key==='ArrowDown'&&typeof input.showPicker==='function'){try{input.showPicker();event.preventDefault();}catch(e){}}});}
function formField(label,value='',type='text'){const wrap=el('label','form-field',label),input=el(type==='textarea'?'textarea':type==='select'?'select':'input',type==='textarea'?'form-textarea':type==='select'?'form-select':'form-input');if(type!=='textarea'&&type!=='select')input.type=type;input.value=value??'';if(['date','month','time','datetime-local'].includes(type)){wrap.classList.add('suan-date-field');suanDateControl(input);}wrap.append(input);return [wrap,input];}
/* Seletor reutilizável com ícones nas OPÇÕES, respeitando o valor original.
   Usado nos formulários; cartões permanecem compactos e menus flutuam fora do modal. */
function nexoEnhanceChoice(field,select,kind){
 if(!field||!select)return;
 const options=kind==='stage'
  ?STATUS.map(([value,label])=>({value,label,symbol:value==='concluida'?icon('check'):value==='em_andamento'?icon('clock'):icon('circle'),tone:value==='concluida'?'#75aaee':value==='em_andamento'?'#4f96e6':'#8fb0e4'}))
  :[1,2,3,4].map(n=>({value:String(n),label:PRIORITIES[n],symbol:PRIORITY_SYMBOLS[n],tone:['','#e46576','#e2a054','#6ea5ed','#91a4be'][n]}));
 const wrapper=el('div','form-field nexo-choice-field');
 const title=el('span','nexo-choice-caption',field.firstChild?.textContent|| (kind==='stage'?'Etapa':'Prioridade'));
 wrapper.append(title);
 const trigger=button('',()=>{if(activeStagePopover?.toggle===trigger){closeStagePopover();return;}closeStagePopover();
  const menu=el('div','kanban-status-menu nexo-choice-menu is-floating');
  menu.setAttribute('role','group');menu.setAttribute('aria-label','Selecionar '+title.textContent);
  options.forEach(item=>{
   const itemButton=button('<span class="kanban-choice-icon nexo-form-choice-icon" style="--option-color:'+item.tone+'">'+item.symbol+'</span><span class="kanban-status-menu-label">'+safe(item.label)+'</span>'+(select.value===item.value?'<span class="kanban-choice-selected" aria-hidden="true">✓</span>':''),()=>{
    select.value=item.value;
    select.dispatchEvent(new Event('change',{bubbles:true}));
    closeStagePopover();sync();trigger.focus();
   },'kanban-status-option'+(select.value===item.value?' selected':''));
   itemButton.setAttribute('aria-label',item.label);menu.append(itemButton);
  });
  document.body.append(menu);
  wrapper.classList.add('is-open');trigger.setAttribute('aria-expanded','true');
  const rect=trigger.getBoundingClientRect(),width=Math.min(224,window.innerWidth-20);
  menu.style.width=width+'px';menu.style.left=Math.max(10,Math.min(window.innerWidth-width-10,rect.left))+'px';
  const mh=menu.offsetHeight;
  menu.style.top=Math.max(8,Math.min(window.innerHeight-mh-8,window.innerHeight-rect.bottom>=mh+8?rect.bottom+7:rect.top-mh-7))+'px';
  const onOutside=e=>{if(!wrapper.contains(e.target)&&!menu.contains(e.target))closeStagePopover();};
  const onKey=e=>{if(e.key==='Escape'){e.preventDefault();closeStagePopover();trigger.focus();}};
  const onGeometry=()=>closeStagePopover();
  activeStagePopover={wrap:wrapper,menu,toggle:trigger,onOutside,onKey,onGeometry};
  document.addEventListener('pointerdown',onOutside,true);
  document.addEventListener('keydown',onKey,true);
  window.addEventListener('resize',onGeometry,true);
  window.addEventListener('scroll',onGeometry,true);
  menu.querySelector('button')?.focus();
 },'nexo-choice-trigger');
 trigger.setAttribute('aria-haspopup','true');trigger.setAttribute('aria-expanded','false');
 trigger.setAttribute('aria-label','Escolher '+title.textContent);
 function sync(){const active=options.find(o=>o.value===select.value)||options[0];trigger.innerHTML='<span>'+safe(active.label)+'</span>'+icon('chev');}
 sync();select.addEventListener('change',sync);
 select.classList.add('nexo-native-choice-sr');select.tabIndex=-1;select.setAttribute('aria-hidden','true');
 wrapper.append(select,trigger);
 field.replaceWith(wrapper);
 return wrapper;
}
function footer(modal,save,remove){
 const foot=el('div','modal-footer');if(remove)foot.append(button(icon('x')+' Excluir',remove,'btn danger'));
 foot.append(button('Cancelar',()=>hideModal()),button(icon('check')+' Salvar',save,'btn primary'));modal.append(foot);
 modal.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='enter'){e.preventDefault();save();}
 });
}
function projectModal(p=null){const modal=showModal(p?'Editar projeto':'Novo projeto'),[name,n]=formField('Nome do projeto',p?.nome||''),[desc,d]=formField('Descrição',p?.descricao||'','textarea'),[color,c]=formField('Cor do projeto',p?.cor||'#3676cf','color');modal.append(name,desc,color);const fav=el('input');fav.type='checkbox';fav.checked=p?projectFavorite(p):false;const favLabel=el('label','nexo-project-favorite-field');favLabel.append(fav,el('span','','Favoritar este projeto'));modal.append(favLabel);footer(modal,()=>{if(!n.value.trim()){n.setCustomValidity('Digite um nome para o projeto.');n.reportValidity();n.focus();return;}const igual=v=>String(v).trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');n.setCustomValidity('');if(state.projects.some(x=>String(x.id)!==String(p?.id)&&igual(x.nome)===igual(n.value))){n.setCustomValidity('Já existe um projeto com esse nome.');n.reportValidity();n.focus();n.addEventListener('input',()=>n.setCustomValidity(''),{once:true});return;}return action('upsertProject',{id:p?.id,nome:n.value.trim(),descricao:d.value,cor:c.value,favorito:fav.checked,arquivado:p?.arquivado,expected_atualizado_em:p?.atualizado_em});},p?()=>deleteProjectSafe(p):null);nexoAutoFocus(n,50);}
// Folha rápida de criação (2.8.0): nome, data rápida, projeto, prioridade e importante; "Mais detalhes" abre o editor completo.
function nexoAddDays(base,n){const d=new Date(base+'T12:00:00');d.setDate(d.getDate()+n);return day(d);}
function quickTaskSheet(defaults={},t=null){if(t)t=state.tasks.find(x=>String(x.id)===String(t.id))||t;
 const today=day(),tomorrow=nexoAddDays(today,1),weekday=new Date(today+'T12:00:00').getDay(),weekend=nexoAddDays(today,weekday===6?7:(6-weekday));
 const modal=showModal(t?'Editar tarefa':'Nova tarefa');modal.classList.add('nexo-quick-sheet');if(t)modal.classList.add('nexo-edit-sheet');$('modal-layer').classList.add('nexo-quick-layer');
 const draft=t?{lembretes_extra:String(t.lembretes_extra??''),lembrete:String(t.lembrete??''),hora:nexoHourOf(t),repeticao:String(t.repeticao||''),prazo:iso(t.prazo),projeto_id:String(t.projeto_id||''),prioridade:asPriority(t),importante:important(t)}:{lembrete:'',hora:'',repeticao:'',prazo:defaults.dueDate??today,projeto_id:defaults.projectId??(ui.page.startsWith('project:')?ui.page.slice(8):''),prioridade:4,importante:ui.page==='important'};
 const title=el('input','form-input nexo-quick-title');title.type='text';title.maxLength=200;title.placeholder='O que você precisa fazer?';title.setAttribute('aria-label','Nome da tarefa');title.autocomplete='off';if(t)title.value=t.titulo||'';
 const note=el('textarea','form-textarea nexo-quick-note');note.rows=1;note.placeholder='Adicionar nota';note.setAttribute('aria-label','Descrição');if(t){note.value=t.descricao||'';queueMicrotask(()=>{note.style.height='auto';note.style.height=Math.min(note.scrollHeight,140)+'px';});}
 note.addEventListener('input',()=>{note.style.height='auto';note.style.height=Math.min(note.scrollHeight,140)+'px';});
 const dates=el('div','nexo-quick-dates');dates.setAttribute('role','group');dates.setAttribute('aria-label','Data de vencimento');
 const other=el('input','nexo-quick-date-input');other.type='date';other.setAttribute('aria-label','Escolher outra data');
 const chips=[['Hoje',today],['Amanhã',tomorrow],['Fim de semana',weekend],['Sem data','']];
 const fmt=v=>v?new Date(v+'T12:00:00').toLocaleDateString('pt-BR',{day:'2-digit',month:'short'}).replace('.',''):'';
 const otherChip=button(icon('calendar')+'<span>Outra data</span>',()=>{try{other.showPicker?other.showPicker():other.click();}catch(e){other.focus();}},'nexo-quick-chip');
 /* 3.4.0: no celular a folha abre embaixo, mínima (nome + ícones), como numa lista de afazeres. */
 const minimal=window.matchMedia('(max-width:780px)').matches;let paintMin=()=>{},dateBtn=null;
 const paintDates=()=>{paintMin();dates.querySelectorAll('[data-date]').forEach(b=>{const on=b.dataset.date===draft.prazo;b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',String(on));});const custom=draft.prazo&&!chips.some(c=>c[1]===draft.prazo);otherChip.classList.toggle('is-on',Boolean(custom));otherChip.setAttribute('aria-pressed',String(Boolean(custom)));otherChip.querySelector('span').textContent=custom?fmt(draft.prazo):'Outra data';};
 chips.forEach(([label,value])=>{const b=button(label,()=>{draft.prazo=value;paintDates();modalDirty=true;},'nexo-quick-chip');b.dataset.date=value;dates.append(b);});
 other.onchange=()=>{if(other.value){draft.prazo=other.value;paintDates();}};dates.append(otherChip,other);
 const tools=el('div','nexo-quick-tools');
 const project=el('select','nexo-quick-select');project.setAttribute('aria-label','Projeto');project.append(new Option('Pessoal',''));state.projects.filter(x=>!x.arquivado).forEach(o=>project.append(new Option(o.nome,o.id)));project.value=draft.projeto_id;if(project.value!==draft.projeto_id)project.value='';
 const projectWrap=el('label','nexo-quick-tool nexo-quick-project');projectWrap.innerHTML=icon('folder');projectWrap.append(project);
 const prio=el('select','nexo-quick-select');prio.setAttribute('aria-label','Prioridade');[1,2,3,4].forEach(v=>prio.append(new Option(PRIORITIES[v],String(v))));prio.value=String(draft.prioridade);
 const prioWrap=el('label','nexo-quick-tool nexo-quick-priority');prioWrap.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>';prioWrap.append(prio);
 const paintPrio=()=>{prioWrap.dataset.priority=prio.value;};prio.onchange=paintPrio;paintPrio();
 const star=button(icon('star'),()=>{draft.importante=!draft.importante;star.classList.toggle('is-on',draft.importante);star.setAttribute('aria-pressed',String(draft.importante));modalDirty=true;},'nexo-quick-tool nexo-quick-star');star.setAttribute('aria-label','Marcar como importante');star.setAttribute('aria-pressed',String(draft.importante));star.classList.toggle('is-on',draft.importante);
 const payload=()=>t?({id:t.id,titulo:title.value.trim(),descricao:note.value,projeto_id:project.value,prazo:draft.prazo,status:t.status||'pendente',prioridade:Number(prio.value),importante:draft.importante,meu_dia_data:draft.prazo===iso(t.prazo)?iso(t.meu_dia_data):'',hora:draft.hora,repeticao:draft.repeticao,lembrete:draft.lembrete,lembretes_extra:draft.lembretes_extra||'',etiquetas:t.etiquetas||'',estimativa_minutos:Number(t.estimativa_minutos)||0,link_referencia:t.link_referencia||'',responsavel:t.responsavel||'',inicio_planejado:t.inicio_planejado||'',ordem:t.ordem||0,kanban_posicoes:t.kanban_posicoes||undefined,expected_atualizado_em:t.atualizado_em}):({titulo:title.value.trim(),descricao:note.value,projeto_id:project.value,prazo:draft.prazo,status:defaults.status||'pendente',prioridade:Number(prio.value),importante:draft.importante,meu_dia_data:(ui.page==='today'||draft.prazo===today)?today:'',hora:draft.hora,repeticao:draft.repeticao,lembrete:draft.lembrete,lembretes_extra:draft.lembretes_extra||'',checklist_novos:checklist.map(({id,titulo})=>({id,titulo}))});
 const more=button(t?'Mais opções':'Mais detalhes',async()=>{if(t){const id=t.id;if(modalDirty&&title.value.trim()){nexoCloseHook=null;await action('upsertTask',payload(),{notify:false});}else hideModal(true);const fresh=state.tasks.find(x=>String(x.id)===String(id));if(fresh)taskModal(fresh);return;}const data=payload();modalDirty=false;taskModal(null,{title:data.titulo,description:data.descricao,projectId:data.projeto_id,dueDate:data.prazo,priority:data.prioridade,important:data.importante,status:data.status,hora:data.hora,repeticao:data.repeticao,lembrete:data.lembrete,lembretes_extra:data.lembretes_extra,checklist:checklist.map(x=>({...x}))});},'nexo-quick-more');
 const save=async()=>{nexoCloseHook=null;if(t&&title.value.trim())addCheck();if(!title.value.trim()){title.setCustomValidity('Digite um nome para a tarefa.');title.reportValidity();title.focus();return;}title.setCustomValidity('');saveBtn.disabled=true;const ok=await action('upsertTask',payload(),{notify:!t});if(ok&&t)toast('Alterações salvas.');if(!ok&&saveBtn.isConnected)saveBtn.disabled=false;};
 const saveBtn=button('<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg><span>Salvar</span>',save,'btn primary nexo-quick-save');saveBtn.setAttribute('aria-label','Salvar');
 const checklist=[],checkSection=el('div','nexo-quick-checklist');checkSection.hidden=true;const checkList=el('div','nexo-quick-check-list'),checkInput=el('input','form-input nexo-quick-check-input');checkInput.type='text';checkInput.maxLength=200;checkInput.placeholder='Adicionar item ao checklist';checkInput.setAttribute('aria-label','Novo item do checklist');
 const drawChecks=()=>{checkList.replaceChildren();if(t){const steps=state.steps.filter(x=>String(x.tarefa_id)===String(t.id)).sort((a,b)=>(Number(a.ordem)||0)-(Number(b.ordem)||0));steps.forEach(x=>{const row=el('label','nexo-quick-check-row nexo-step-row'+(stepDone(x)?' is-done':''));const box=el('input','small-check');box.type='checkbox';box.checked=stepDone(x);box.setAttribute('aria-label','Concluir item: '+x.titulo);box.onchange=()=>{if(enqueueWrite('upsertStep',{...x,concluida:box.checked},{close:false,notify:false}))drawChecks();};row.append(box,el('span','nexo-quick-check-text',x.titulo));if(minimal){const del=button(icon('x'),()=>{if(enqueueWrite('removeStep',{id:x.id},{close:false,notify:false}))drawChecks();},'nexo-quick-check-del');del.setAttribute('aria-label','Remover '+x.titulo);row.append(del);}checkList.append(row);});const done=steps.filter(stepDone).length;checkSection.dataset.summary=steps.length?done+'/'+steps.length:'';}checklist.forEach((x,i)=>{const row=el('div','nexo-quick-check-row');const dot=el('span','nexo-quick-check-dot');dot.setAttribute('aria-hidden','true');const txt=el('span','nexo-quick-check-text',x.titulo);const del=button(icon('x'),()=>{checklist.splice(i,1);drawChecks();checkInput.focus();},'nexo-quick-check-del');del.setAttribute('aria-label','Remover '+x.titulo);row.append(dot,txt,del);checkList.append(row);});checkBtn.classList.toggle('is-on',!checkSection.hidden||checklist.length>0);const c=checkBtn.querySelector('.nexo-quick-count');c.textContent=checklist.length?String(checklist.length):'';};
 const addCheck=()=>{const v=checkInput.value.trim();if(!v)return;if(t){const order=state.steps.filter(x=>String(x.tarefa_id)===String(t.id)).length;if(enqueueWrite('upsertStep',{id:localId(),tarefa_id:t.id,titulo:v,concluida:false,ordem:order},{close:false,notify:false})){checkInput.value='';drawChecks();checkInput.focus();}return;}if(checklist.length>=50){toast('Limite de 50 itens iniciais.',true);return;}checklist.push({id:localId(),titulo:v,concluida:false});checkInput.value='';modalDirty=true;drawChecks();checkInput.focus();};
 checkInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();addCheck();}};
 checkSection.append(checkList,checkInput);
 const checkBtn=button(icon('list')+'<span class="nexo-quick-count" aria-hidden="true"></span>',()=>{checkSection.hidden=!checkSection.hidden;checkBtn.setAttribute('aria-expanded',String(!checkSection.hidden));drawChecks();if(!checkSection.hidden)checkInput.focus();},'nexo-quick-tool nexo-quick-check');checkBtn.setAttribute('aria-label','Checklist');checkBtn.setAttribute('aria-expanded','false');
 /* 3.0: hora e repetição na folha rápida, em painéis que abrem acima do teclado. */
 const panels=[];const panel=(cls,label)=>{const box=el('div','nexo-quick-panel '+cls);box.hidden=true;box.setAttribute('role','group');box.setAttribute('aria-label',label);box.append(el('div','nexo-quick-panel-title',label));panels.push(box);return box;};
 const togglePanel=(box,btn)=>{const open=box.hidden;panels.forEach(x=>{x.hidden=true;});[dateBtn,hourBtn,repeatBtn,reminderBtn,...tools.querySelectorAll('[aria-expanded]')].forEach(b=>b?.setAttribute('aria-expanded','false'));box.hidden=!open;btn.setAttribute('aria-expanded',String(open));};
 const hourSection=panel('nexo-quick-hours','Hora'),hourChips=el('div','nexo-quick-dates'),hourInput=el('input','nexo-quick-date-input');hourInput.type='time';hourInput.setAttribute('aria-label','Escolher outra hora');
 const hourPresets=['08:00','12:00','14:00','18:00','20:00'];
 const hourBtn=button(icon('clock')+'<span class="nexo-quick-tool-label"></span>',()=>togglePanel(hourSection,hourBtn),'nexo-quick-tool nexo-quick-hour');hourBtn.setAttribute('aria-label','Hora');hourBtn.setAttribute('aria-expanded','false');
 const otherHour=button('<span>Outra hora</span>',()=>{try{hourInput.showPicker?hourInput.showPicker():hourInput.click();}catch(e){hourInput.focus();}},'nexo-quick-chip');
 let paintHours=()=>{hourChips.querySelectorAll('[data-hour]').forEach(b=>{const on=b.dataset.hour===draft.hora;b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',String(on));});const custom=draft.hora&&!hourPresets.includes(draft.hora);otherHour.classList.toggle('is-on',Boolean(custom));otherHour.setAttribute('aria-pressed',String(Boolean(custom)));otherHour.querySelector('span').textContent=custom?draft.hora:'Outra hora';hourBtn.classList.toggle('is-on',Boolean(draft.hora));hourBtn.querySelector('.nexo-quick-tool-label').textContent=draft.hora;hourBtn.setAttribute('aria-label',draft.hora?'Hora: '+draft.hora:'Hora');};
 [...hourPresets.map(h=>[h,h]),['Sem hora','']].forEach(([label,value])=>{const b=button(label,()=>{draft.hora=value;paintHours();modalDirty=true;},'nexo-quick-chip');b.dataset.hour=value;hourChips.append(b);});
 hourChips.insertBefore(otherHour,hourChips.lastChild);hourInput.onchange=()=>{if(hourInput.value){draft.hora=hourInput.value.slice(0,5);paintHours();modalDirty=true;}};hourChips.append(hourInput);hourSection.append(hourChips);
 const repeatSection=panel('nexo-quick-repeat','Repetir'),repeatChips=el('div','nexo-quick-dates'),daysRow=el('div','nexo-quick-days');daysRow.setAttribute('role','group');daysRow.setAttribute('aria-label','Dias da semana');
 let repeatBase=nexoRepeatBase(draft.repeticao),repeatDays=nexoRepeatDays(draft.repeticao);const originalRepeat=draft.repeticao;
 const repeatBtn=button(icon('repeat')+'<span class="nexo-quick-tool-label"></span>',()=>togglePanel(repeatSection,repeatBtn),'nexo-quick-tool nexo-quick-repeat-btn');repeatBtn.setAttribute('aria-label','Repetir');repeatBtn.setAttribute('aria-expanded','false');
 const paintRepeat=()=>{draft.repeticao=(repeatBase&&repeatBase!=='dias'&&nexoRepeatBase(originalRepeat)===repeatBase)?originalRepeat:nexoRepeatRule(repeatBase,repeatDays);repeatChips.querySelectorAll('[data-repeat]').forEach(b=>{const on=b.dataset.repeat===repeatBase;b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',String(on));});daysRow.hidden=repeatBase!=='dias';daysRow.querySelectorAll('[data-day]').forEach(b=>{const on=repeatDays.includes(Number(b.dataset.day));b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',String(on));});const label=nexoRepeatLabel(draft.repeticao);repeatBtn.classList.toggle('is-on',Boolean(draft.repeticao));repeatBtn.querySelector('.nexo-quick-tool-label').textContent=label;repeatBtn.setAttribute('aria-label',label?'Repetir: '+label:'Repetir');};
 [['','Não repetir'],['diaria','Todo dia'],['dias','Dias da semana'],['semanal','Toda semana'],['mensal','Todo mês'],['anual','Todo ano']].forEach(([value,label])=>{const b=button(label,()=>{repeatBase=value;if(value==='dias'&&!repeatDays.length){const wd=new Date((draft.prazo||today)+'T12:00:00').getDay();repeatDays=[wd];}paintRepeat();modalDirty=true;},'nexo-quick-chip');b.dataset.repeat=value;repeatChips.append(b);});
 ['D','S','T','Q','Q','S','S'].forEach((letter,i)=>{const b=button(letter,()=>{repeatDays=repeatDays.includes(i)?repeatDays.filter(x=>x!==i):[...repeatDays,i];if(!repeatDays.length)repeatDays=[i];paintRepeat();modalDirty=true;},'nexo-quick-day');b.dataset.day=String(i);b.setAttribute('aria-label',NEXO_WEEKDAYS[i]);daysRow.append(b);});
 repeatSection.append(repeatChips,daysRow,el('p','nexo-quick-hint','Ao concluir, a próxima é criada automaticamente.'));
 /* 3.2: lembrete (minutos antes da hora). Tarefa nova com hora recebe o lembrete padrão. */
 const reminderSection=panel('nexo-quick-reminder','Lembrete'),reminderChips=el('div','nexo-quick-dates'),reminderHint=el('p','nexo-quick-hint');let reminderTouched=Boolean(t);
 const reminderBtn=button(icon('bell')+'<span class="nexo-quick-tool-label"></span>',()=>{const open=reminderSection.hidden;togglePanel(reminderSection,reminderBtn);/* na barra mínima o sino reúne hora e lembrete */if(minimal)hourSection.hidden=!open;},'nexo-quick-tool nexo-quick-reminder-btn');reminderBtn.setAttribute('aria-label','Lembrete');reminderBtn.setAttribute('aria-expanded','false');
 const paintReminder=()=>{if(!reminderTouched){const pad=nexoReminderPrefs().padrao;draft.lembrete=draft.hora&&pad!==''?pad:'';draft.lembretes_extra='';}const chosen=nxReminders(draft);reminderChips.querySelectorAll('[data-reminder]').forEach(b=>{const on=b.dataset.reminder===''?!chosen.length:chosen.includes(b.dataset.reminder);b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',String(on));});const label=!chosen.length?'':chosen.length>1?chosen.length+' avisos':draft.lembrete==='0'?'Na hora':draft.lembrete==='60'?'1 h':draft.lembrete+' min';reminderBtn.classList.toggle('is-on',Boolean(label));reminderBtn.querySelector('.nexo-quick-tool-label').textContent=label;reminderBtn.setAttribute('aria-label',label?'Lembrete: '+nxReminderText(draft):'Lembrete');
  reminderHint.textContent=!draft.hora?'Escolha uma hora para o lembrete funcionar.':draft.lembrete===''?'Sem aviso para esta tarefa.':(chosen.length>1?'Avisos às ':'Aviso às ')+chosen.map(v=>nexoReminderAt(draft.hora,v)).join(' e ')+' pela Google Agenda. Toque em mais de um para somar.';};
 NEXO_REMINDERS.forEach(([value,label])=>{const b=button(label,()=>{reminderTouched=true;let list=nxReminders(draft);list=value===''?[]:list.includes(value)?list.filter(v=>v!==value):[...list,value];list.sort((a,b)=>Number(b)-Number(a));draft.lembrete=list[0]??'';draft.lembretes_extra=list.slice(1).join('|');paintReminder();modalDirty=true;},'nexo-quick-chip');b.dataset.reminder=value;reminderChips.append(b);});
 reminderSection.append(reminderChips,reminderHint);
 const basePaintHours=paintHours;paintHours=()=>{basePaintHours();paintReminder();};
 paintHours();paintRepeat();
 tools.append(projectWrap,prioWrap,star,hourBtn,repeatBtn,reminderBtn,checkBtn);
 const head=modal.querySelector('.modal-head');if(!minimal)head.insertBefore(more,head.lastElementChild);
 const foot=el('div','modal-footer nexo-quick-footer');foot.append(tools,saveBtn);
 title.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();save();}};
 modal.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='enter'){e.preventDefault();save();}});
 if(!minimal){modal.append(title,note,dates,hourSection,repeatSection,reminderSection,checkSection,foot);}
 else nexoMinimalSheet();
 paintDates();
 const vv=window.visualViewport,fit=()=>{if(!modal.isConnected){vv?.removeEventListener('resize',fit);return;}if(vv){modal.style.maxHeight=Math.max(220,Math.floor(vv.height-16))+'px';if(minimal)$('modal-layer').style.bottom=Math.max(0,Math.round(window.innerHeight-vv.height-vv.offsetTop))+'px';}};if(vv){vv.addEventListener('resize',fit);fit();}
 if(t){const hasSteps=state.steps.some(x=>String(x.tarefa_id)===String(t.id));checkSection.hidden=false;checkBtn.setAttribute('aria-expanded','true');drawChecks();modal.classList.toggle('has-steps',hasSteps);nexoCloseHook=()=>{if(!title.value.trim())return false;save();return true;};}
 else queueMicrotask(()=>title.focus({preventScroll:true}));
 return modal;
 function nexoMinimalSheet(){
  modal.classList.add('nexo-min-sheet');if(t)modal.classList.add('nexo-min-edit');$('modal-layer').classList.add('nexo-min-layer');
  const svg=d=>'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>';
  const label=(b,text)=>{b.querySelector('.nexo-quick-tool-label').textContent=text;};
  const extra=(cls,name,path,box)=>{const b=button(svg(path)+'<span class="nexo-quick-tool-label">'+name+'</span>',()=>togglePanel(box,b),'nexo-quick-tool '+cls);b.setAttribute('aria-expanded','false');return b;};
  const whenSection=panel('nexo-quick-when','Data');whenSection.append(dates);
  dateBtn=button(icon('calendar')+'<span class="nexo-quick-tool-label"></span>',()=>togglePanel(whenSection,dateBtn),'nexo-quick-tool nexo-quick-when-btn');dateBtn.setAttribute('aria-expanded','false');
  paintMin=()=>{const known=chips.find(c=>c[1]===draft.prazo),text=draft.prazo?(known?known[0]:fmt(draft.prazo)):'';label(dateBtn,text||'Sem data');dateBtn.classList.toggle('is-on',Boolean(text));dateBtn.setAttribute('aria-label','Data: '+(text||'Sem data'));};
  dates.addEventListener('click',e=>{if(e.target.closest('[data-date]'))togglePanel(whenSection,dateBtn);});
  const paintBell=()=>{label(reminderBtn,draft.hora||'Lembrete');reminderBtn.classList.toggle('is-on',Boolean(draft.hora));reminderBtn.setAttribute('aria-label',draft.hora?'Lembrete: '+draft.hora+(draft.lembrete===''?'':', '+nexoReminderShort(draft.lembrete)):'Lembrete');};
  const paintBase=paintHours;paintHours=()=>{paintBase();paintBell();};reminderChips.addEventListener('click',paintBell);paintBell();
  const paintAgain=()=>label(repeatBtn,nexoRepeatLabel(draft.repeticao)||'Repetir');repeatSection.addEventListener('click',paintAgain);paintAgain();
  const projectName=el('span','nexo-quick-tool-label');projectWrap.append(projectName);
  const paintProject=()=>{projectName.textContent=project.value?project.options[project.selectedIndex].text:'Projeto';projectWrap.classList.toggle('is-on',Boolean(project.value));};project.addEventListener('change',paintProject);paintProject();
  tools.replaceChildren(dateBtn,reminderBtn,repeatBtn,projectWrap);
  if(!t){
   title.placeholder='Adicionar uma tarefa';const line=el('div','nexo-min-line'),circle=el('span','nexo-min-circle');circle.setAttribute('aria-hidden','true');line.append(circle,title,saveBtn);
   dates.addEventListener('click',e=>{if(e.target.closest('[data-date]'))title.focus({preventScroll:true});});
   modal.append(line,tools,whenSection,hourSection,reminderSection,repeatSection);return;
  }
  /* Tarefa existente: concluir no círculo, etapas logo abaixo do nome e salvamento ao fechar. */
  const wasDone=done(t),circle=button(wasDone?icon('check'):'',async()=>{if(!title.value.trim()){title.focus();return;}nexoCloseHook=null;if(modalDirty){if(!await action('upsertTask',payload(),{notify:false}))return;}else hideModal(true);const fresh=state.tasks.find(x=>String(x.id)===String(t.id));if(fresh)toggleTask(fresh,!wasDone);},'nexo-min-circle'+(wasDone?' is-done':''));
  circle.setAttribute('aria-label',wasDone?'Reabrir tarefa':'Concluir tarefa');
  const line=el('div','nexo-min-line');line.append(circle,title,star);
  checkInput.placeholder='Próxima etapa';checkInput.enterKeyHint='done';const addLine=el('div','nexo-min-add'),plus=button('+',()=>{addCheck();checkInput.focus();},'nexo-min-plus');plus.setAttribute('aria-label','Adicionar etapa');plus.addEventListener('pointerdown',e=>e.preventDefault());addLine.append(plus,checkInput);checkSection.append(addLine);
  const noteSection=panel('nexo-quick-notes','Nota');noteSection.append(note);
  const moreSection=panel('nexo-quick-extra','Mais'),prioRow=el('div','nexo-min-prio');prioRow.append(el('span','','Prioridade'),prioWrap);moreSection.append(prioRow,more);
  const noteBtn=extra('nexo-quick-note-btn','Nota','M5 4h14v16H5zM8 9h8M8 13h8M8 17h5',noteSection),moreBtn=extra('nexo-quick-extra-btn','Mais','M5 12h.01M12 12h.01M19 12h.01',moreSection);
  const paintNote=()=>noteBtn.classList.toggle('is-on',Boolean(note.value.trim()));note.addEventListener('input',paintNote);paintNote();
  noteBtn.addEventListener('click',()=>{if(!noteSection.hidden){note.style.height='auto';note.style.height=Math.min(note.scrollHeight,140)+'px';note.focus();}});
  tools.append(noteBtn,moreBtn);
  const bar=el('div','nx-edit-actions');bar.append(button('Cancelar',()=>{nexoCloseHook=null;hideModal(true);},'btn'),button('Salvar',()=>{if(modalDirty||!title.value.trim())save();else{nexoCloseHook=null;hideModal(true);}},'btn primary'));modal.append(line,checkSection,tools,whenSection,hourSection,reminderSection,repeatSection,noteSection,moreSection,bar);
  queueMicrotask(()=>modal.focus({preventScroll:true}));
 }
}
function taskModal(t=null,defaults={}){const modal=showModal(t?'Editar tarefa':'Nova tarefa',Boolean(t)),[name,n]=formField('Nome da tarefa',t?.titulo||defaults.title||''),[desc,d]=formField('Descrição',t?.descricao||defaults.description||'','textarea');modal.classList.add('nexo-task-editor');if(!t)modal.classList.add('nexo-task-creator');
 const intro=el('p','nexo-task-editor-intro',t?'Atualize os detalhes e acompanhe o andamento desta tarefa.':'Registre o que precisa fazer e organize os detalhes no seu ritmo.');modal.append(intro);
 const basics=el('section','nexo-task-editor-section'),basicsHeading=el('h3','nexo-task-editor-section-title','Informações principais');basics.append(basicsHeading,name,desc);modal.append(basics);n.placeholder='Ex.: Revisar o planejamento semanal';d.placeholder='Adicione contexto ou orientações (opcional)';n.maxLength=200;const two=el('div','form-grid');const [projectField,p]=formField('Projeto',t?.projeto_id||defaults.projectId||(ui.page.startsWith('project:')?ui.page.slice(8):''),'select');p.append(new Option('Pessoal · sem projeto',''));state.projects.forEach(o=>p.append(new Option(o.nome,o.id)));p.value=t?.projeto_id||defaults.projectId||(ui.page.startsWith('project:')?ui.page.slice(8):'');
 const [dateField,date]=formField('Data de vencimento',t?iso(t.prazo):(defaults.dueDate??day()),'date');const [statusField,status]=formField('Etapa',t?.status||defaults.status||'pendente','select');STATUS.forEach(([v,label])=>status.append(new Option(label,v)));status.value=t?.status||defaults.status||'pendente';const [prioField,prio]=formField('Prioridade',asPriority(t||{}),'select');[1,2,3,4].forEach(v=>prio.append(new Option(PRIORITIES[v],String(v))));prio.value=String(t?asPriority(t):(defaults.priority||asPriority({})));const [hourField,hourInput]=formField('Hora',t?nexoHourOf(t):(defaults.hora||''),'time');const [repeatField,repeatSel]=formField('Repetir',nexoRepeatBase(t?t.repeticao:defaults.repeticao),'select');const [reminderField,reminderSel]=formField('Lembrete','','select');NEXO_REMINDERS.forEach(([v,l])=>reminderSel.append(new Option(l,v)));reminderSel.value=String(t?(t.lembrete??''):(defaults.lembrete??''));[['','Não repetir'],['diaria','Todo dia'],['dias','Dias da semana'],['semanal','Toda semana'],['mensal','Todo mês'],['anual','Todo ano']].forEach(([v,l])=>repeatSel.append(new Option(l,v)));repeatSel.value=nexoRepeatBase(t?t.repeticao:defaults.repeticao);
 const editorDays=new Set(nexoRepeatDays(t?t.repeticao:defaults.repeticao)),daysPick=el('div','nexo-quick-days nexo-editor-days');daysPick.setAttribute('role','group');daysPick.setAttribute('aria-label','Dias da semana');['D','S','T','Q','Q','S','S'].forEach((letter,i)=>{const b=button(letter,()=>{editorDays.has(i)?editorDays.delete(i):editorDays.add(i);if(!editorDays.size)editorDays.add(i);paintDays();modalDirty=true;},'nexo-quick-day');b.dataset.day=String(i);b.setAttribute('aria-label',NEXO_WEEKDAYS[i]);daysPick.append(b);});
 const paintDays=()=>{daysPick.hidden=repeatSel.value!=='dias';daysPick.querySelectorAll('[data-day]').forEach(b=>{const on=editorDays.has(Number(b.dataset.day));b.classList.toggle('is-on',on);b.setAttribute('aria-pressed',String(on));});};repeatSel.addEventListener('change',()=>{if(repeatSel.value==='dias'&&!editorDays.size)editorDays.add(new Date((date.value||day())+'T12:00:00').getDay());paintDays();});paintDays();repeatField.append(daysPick);
 const editorRepeat=()=>{const base=repeatSel.value,old=String(t?.repeticao||'');if(base&&nexoRepeatBase(old)===base&&base!=='dias')return old;return nexoRepeatRule(base,[...editorDays]);};
 two.append(projectField,dateField,hourField,repeatField,reminderField,statusField,prioField);basics.append(two);nexoEnhanceChoice(statusField,status,'stage');nexoEnhanceChoice(prioField,prio,'priority');
 const [tagField,tags]=formField('Etiquetas · separadas por vírgula',t?.etiquetas||''),[plannedField,planned]=formField('Início planejado',t?.inicio_planejado||'','datetime-local'),[estimateField,estimate]=formField('Estimativa de tempo (minutos)',t?.estimativa_minutos||0,'number'),[urlField,url]=formField('Link de referência (HTTPS)',t?.link_referencia||'','url'),[responsibleField,responsible]=formField('Responsável',t?.responsavel||'');const additional=el('details','nexo-task-advanced'),advancedHeading=el('summary','nexo-task-advanced-summary');advancedHeading.append(el('span','','Mais opções'),el('small','','Etiquetas, planejamento, referência e responsável'));additional.append(advancedHeading);const advancedBody=el('div','nexo-task-advanced-body');const one=el('div','form-grid');one.append(plannedField,estimateField);advancedBody.append(tagField,one,urlField,responsibleField);additional.append(advancedBody);if(t&&[t.etiquetas,t.inicio_planejado,t.estimativa_minutos,t.link_referencia,t.responsavel].some(Boolean))additional.open=true;
 const checks=el('div','checks'),star=el('input'),today=el('input');star.type=today.type='checkbox';star.checked=t?important(t):Boolean(defaults.important);today.checked=t?iso(t.meu_dia_data)===day():ui.page==='today';const a=el('label');a.append(star,el('span','','Marcar como importante'));const b=el('label');b.append(today,el('span','','Adicionar ao Meu Dia'));checks.append(a,b);basics.append(checks);

 /* Modelos pessoais: armazenados no Apps Script, compartilhados entre dispositivos. */
 const modelsBlock=el('section','nexo-task-models');
 const modelsTitle=el('h3','nexo-task-editor-section-title','Modelos de tarefa');
 const modelRow=el('div','nexo-task-model-row');
 const modelSelect=el('select','form-select');modelSelect.id='nexo-task-model-select';
 modelSelect.setAttribute('aria-label','Escolher modelo de tarefa');
 modelSelect.append(new Option('Selecione um modelo salvo',''));
 let models=[];
 const modelStatus=el('small','nexo-task-model-status','Carregando modelos…');
 const applyModel=button('Aplicar',()=>{
  const model=models.find(x=>String(x.id)===modelSelect.value);if(!model)return;
  if((n.value.trim()||d.value.trim())&&!window.confirm('Substituir os campos atuais pelos do modelo selecionado?'))return;
  const fields=[[n,model.titulo],[d,model.descricao],[tags,model.etiquetas],[prio,String(model.prioridade||4)],[estimate,String(model.estimativa_minutos||0)]];
  fields.forEach(([control,value])=>{control.value=value||'';control.dispatchEvent(new Event('change',{bubbles:true}));});
  modalDirty=true;n.focus();modelStatus.textContent='Modelo aplicado. Confira e salve a tarefa.';
 },'btn');
 const showSave=button('Salvar modelo',()=>{
  inputName.hidden=!inputName.hidden;
  saveModel.hidden=inputName.hidden;
  if(!inputName.hidden)inputName.focus();
 },'btn');
 const removeModel=button('Excluir',async()=>{
  const selected=models.find(x=>String(x.id)===modelSelect.value);
  if(!selected||!window.confirm('Excluir o modelo '+selected.nome+'? As tarefas existentes não serão alteradas.'))return;
  removeModel.disabled=true;
  try{await api('deleteTaskTemplate',selected.id);await refreshModels();modelStatus.textContent='Modelo excluído.';}
  catch(error){modelStatus.textContent=error.message||'Não foi possível excluir o modelo.';}
  finally{removeModel.disabled=false;}
 },'btn');
 removeModel.setAttribute('aria-label','Excluir modelo selecionado');
 modelRow.append(modelSelect,applyModel,showSave,removeModel);
 const saveRow=el('div','nexo-task-model-save');
 const inputName=el('input','form-input');inputName.id='nexo-task-model-name';inputName.placeholder='Nome do modelo';
 inputName.setAttribute('aria-label','Nome do modelo');inputName.maxLength=80;inputName.hidden=true;
 const saveModel=button('Confirmar modelo',async()=>{
  const label=inputName.value.trim();
  if(!label||!n.value.trim()){modelStatus.textContent='Informe o nome do modelo e o título da tarefa.';return;}
  saveModel.disabled=true;modelStatus.textContent='Salvando modelo…';
  try{
   await api('saveTaskTemplate',{nome:label,titulo:n.value.trim(),descricao:d.value,etiquetas:tags.value,prioridade:Number(prio.value),estimativa_minutos:Number(estimate.value)||0});
   inputName.hidden=true;saveModel.hidden=true;inputName.value='';
   await refreshModels();modelStatus.textContent='Modelo salvo. Disponível também no computador.';
  }catch(error){modelStatus.textContent=error.message||'Não foi possível salvar o modelo.';}
  finally{saveModel.disabled=false;}
 },'btn primary');
 saveModel.hidden=true;saveRow.append(inputName,saveModel);
 modelsBlock.append(modelsTitle,modelRow,saveRow,modelStatus);
 modal.append(modelsBlock);
 async function refreshModels(){
  try{
   const response=await api('getTaskTemplates');
   if(!Array.isArray(response))throw new Error('Formato inesperado dos modelos.');
   models=response;modelSelect.replaceChildren(new Option('Selecione um modelo salvo',''));
   models.forEach(x=>modelSelect.append(new Option(x.nome,x.id)));
   modelStatus.textContent=models.length?models.length+' modelo(s) disponíveis':'Nenhum modelo salvo. Configure a tarefa e toque em Salvar modelo.';
  }catch(error){modelStatus.textContent='Modelos indisponíveis: '+(error.message||String(error));}
 }
 refreshModels();

 const section=el('section','nexo-checklist'),head=el('div','nexo-checklist-heading'),list=el('div','nexo-checklist-items'),add=el('div','nexo-checklist-add'),count=el('span','nexo-checklist-progress'),input=el('input','form-input');
 input.placeholder='Novo item da lista…';input.maxLength=200;input.setAttribute('aria-label','Novo item da checklist');
 const toggleChecklist=button('☑  Checklist  <span class="nexo-checklist-arrow" aria-hidden="true">⌄</span>',()=>{
  const expanded=toggleChecklist.getAttribute('aria-expanded')==='true';
  toggleChecklist.setAttribute('aria-expanded',String(!expanded));
  body.hidden=expanded;
  section.classList.toggle('is-open',!expanded);
  if(!expanded)input.focus();
 },'nexo-checklist-toggle');
 toggleChecklist.setAttribute('aria-expanded','false');
 toggleChecklist.setAttribute('aria-controls','nexo-checklist-body');
 head.append(toggleChecklist,count);
 const body=el('div','nexo-checklist-body');body.id='nexo-checklist-body';body.hidden=true;
 const draftChecklist=t?[]:(defaults.checklist||[]).map(x=>({...x}));
 const taskSteps=()=>state.steps.filter(x=>String(x.tarefa_id)===String(t?.id)).sort((x,y)=>(Number(x.ordem)||0)-(Number(y.ordem)||0));
 let editing=false;
 function drawChecklist(){
  const saved=t?taskSteps():[],items=[...saved,...draftChecklist];list.replaceChildren();
  count.textContent=items.length?saved.filter(stepDone).length+' de '+items.length+' concluídos':'Nenhum item';
  if(!items.length)list.append(el('p','nexo-checklist-empty','Adicione itens para acompanhar esta tarefa.'));
  for(const x of items){
   const row=el('div','nexo-checklist-item'),label=el('label','nexo-checklist-label'),check=el('input'),title=el('span','',x.titulo);
   check.type='checkbox';check.checked=stepDone(x);check.disabled=!t;check.setAttribute('aria-label','Concluir '+x.titulo);
   if(check.checked)row.classList.add('is-checked');
   check.onchange=()=>{
    if(editing)return;
    if(enqueueWrite('upsertStep',{...x,concluida:check.checked},{close:false,notify:false}))drawChecklist();
    else check.checked=!check.checked;
   };
   label.append(check,title);
   const del=button('×',()=>{
    if(editing)return;
    if(!t){const i=draftChecklist.findIndex(q=>q.id===x.id);if(i>=0)draftChecklist.splice(i,1);drawChecklist();return;}
    if(enqueueWrite('removeStep',{id:x.id},{close:false,notify:false}))drawChecklist();
   },'nexo-checklist-remove');
   del.title='Remover item';del.setAttribute('aria-label','Remover '+x.titulo);row.append(label,del);list.append(row);
  }
 }
 const addBtn=button('＋ Adicionar',async()=>{const title=input.value.trim();if(!title||editing)return;
  if(!t){if(draftChecklist.length>=50){toast('Limite de 50 itens iniciais.',true);return;}draftChecklist.push({id:localId(),titulo:title,concluida:false});input.value='';drawChecklist();input.focus();return;}
  const item={id:localId(),tarefa_id:t.id,titulo:title,concluida:false,ordem:taskSteps().length};
  if(enqueueWrite('upsertStep',item,{close:false,notify:false})){input.value='';drawChecklist();input.focus();}
 },'btn nexo-checklist-add-button');
 input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();addBtn.click();}};
 add.append(input,addBtn);body.append(list,add);section.append(head,body);modal.append(section,additional);drawChecklist();if(!t&&draftChecklist.length){body.hidden=false;toggleChecklist.setAttribute('aria-expanded','true');}
 footer(modal,()=>{if(!n.value.trim()){n.setCustomValidity('Digite um nome para a tarefa.');n.reportValidity();n.focus();return;}n.setCustomValidity('');return action('upsertTask',{id:t?.id,titulo:n.value.trim(),descricao:d.value,projeto_id:p.value,prazo:date.value,status:status.value,prioridade:Number(prio.value),etiquetas:tags.value,estimativa_minutos:Number(estimate.value)||0,link_referencia:url.value,responsavel:responsible.value,importante:star.checked,meu_dia_data:today.checked?day():'',inicio_planejado:planned.value,hora:hourInput.value.slice(0,5),repeticao:editorRepeat(),lembrete:reminderSel.value,lembretes_extra:t?undefined:defaults.lembretes_extra,ordem:t?.ordem||0,kanban_posicoes:t?.kanban_posicoes||(defaults.kanbanColumn?JSON.stringify({[defaults.boardKey||kanbanKey()]:defaults.kanbanColumn}):undefined),expected_atualizado_em:t?.atualizado_em,checklist_novos:t?undefined:draftChecklist.map(({id,titulo})=>({id,titulo}))});},t?()=>{if(confirm('Mover esta tarefa para a Lixeira? As subtarefas serão preservadas.'))action('removeTask',t.id);}:null);nexoAutoFocus(n,50);}
function exportCSV(){const columns=['titulo','descricao','status','prazo','importante','prioridade','responsavel','etiquetas','projeto_id','criado_em','concluido_em'];const escapeCSV=v=>{let text=String(v??'');if(/^[\s]*[=+@\-]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};const rows=[columns.join(';'),...state.tasks.map(t=>columns.map(k=>escapeCSV(t[k])).join(';'))];const blob=new Blob(['\ufeff'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}),href=URL.createObjectURL(blob),link=el('a');link.href=href;link.download='nexo-tasks-'+day()+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(href),500);}
function syncMobileNav(){document.querySelectorAll('#mobile-bottom-nav [data-go]').forEach(b=>{
  const destination=b.dataset.go;
  const page=ui.page,active=destination===page||(destination==='upcoming'&&['planned','calendar'].includes(page))||(destination==='lists'&&(page==='projects'||page.startsWith('project:')||page.startsWith('special:')||page.startsWith('special-group:')||page==='special'))||(destination==='more'&&['all','dashboard','board','important','completed','trash','diagnostics','reminders','progress','appearance','export'].includes(page));
  b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false');
 });}
document.querySelectorAll('#mobile-bottom-nav [data-go]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.go)));
$('mobile-create-task').onclick=()=>quickTaskSheet();
const sidebarQuick=$('sidebar-new-task');if(sidebarQuick)sidebarQuick.onclick=()=>quickTaskSheet();
window.matchMedia('(max-width:780px)').addEventListener('change',()=>closeMobileDrawer(false));
$('sidebar-compact-toggle').onclick=()=>{sidebarCollapsed=!sidebarCollapsed;try{suanStorage.setItem('nexo.sidebar.compact',sidebarCollapsed?'1':'0');}catch(e){}applySidebarLayout();};
$('projects-heading-toggle').onclick=()=>{if(projectGroupClosed){projectGroupClosed=false;try{suanStorage.setItem('nexo.projects.closed.v2','0');}catch(e){}applySidebarLayout();}navigate('projects');};
$('projects-collapse-toggle').onclick=()=>{projectGroupClosed=!projectGroupClosed;try{suanStorage.setItem('nexo.projects.closed.v2',projectGroupClosed?'1':'0');}catch(e){}applySidebarLayout();};
applySidebarLayout();
function closeMobileDrawer(restoreFocus=true){const side=$('sidebar'),scrim=$('sidebar-scrim'),trigger=$('menu-toggle');const wasOpen=side.classList.contains('open');side.classList.remove('open');scrim.classList.remove('open');trigger.setAttribute('aria-expanded','false');if(wasOpen){document.querySelector('.main-shell').inert=false;if(state.loaded&&$('modal-layer').classList.contains('hidden'))$('mobile-bottom-nav').inert=false;if(restoreFocus)trigger.focus({preventScroll:true});}}
function openMobileDrawer(focusId='mobile-close-menu'){
 if(!state.loaded||!$('modal-layer').classList.contains('hidden'))return;
 const side=$('sidebar');side.classList.add('open');$('sidebar-scrim').classList.add('open');$('menu-toggle').setAttribute('aria-expanded','true');document.querySelector('.main-shell').inert=true;$('mobile-bottom-nav').inert=true;$(focusId)?.focus({preventScroll:true});
}
$('menu-toggle').onclick=()=>openMobileDrawer();$('sidebar-scrim').onclick=()=>closeMobileDrawer();$('mobile-close-menu').onclick=()=>closeMobileDrawer();$('mobile-search-action').onclick=()=>{closeMobileDrawer(false);navigate('all');setTimeout(()=>document.querySelector('.search-input')?.focus(),0);};
$('sidebar').addEventListener('keydown',event=>{if(event.key!=='Tab'||!$('sidebar').classList.contains('open')||!matchMedia('(max-width:780px)').matches)return;const items=[...$('sidebar').querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),summary')].filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');if(!items.length)return;const first=items[0],last=items[items.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}});
function updateVisualViewport(){const vv=window.visualViewport,root=document.documentElement;if(!vv||Math.abs(vv.scale-1)>.02){root.style.removeProperty('--suan-visual-height');root.style.removeProperty('--suan-visual-top');return;}root.style.setProperty('--suan-visual-height',Math.round(vv.height)+'px');root.style.setProperty('--suan-visual-top',Math.max(0,Math.round(vv.offsetTop))+'px');}
window.visualViewport?.addEventListener('resize',updateVisualViewport);window.visualViewport?.addEventListener('scroll',updateVisualViewport);updateVisualViewport();$('create-project-sidebar').onclick=()=>projectModal();$('quick-search').onclick=()=>{navigate('all');setTimeout(()=>document.querySelector('.search-input')?.focus(),0);};
function suanCommandCenter(){if(!state.loaded)return;const dialog=showModal('Central de comandos');const box=el('div','suan-command-center');const [field,search]=formField('Buscar ação');const list=el('div','suan-command-list');const commands=[['Nova tarefa',()=>quickTaskSheet()],['Novo projeto',()=>projectModal()],['Todos os projetos',()=>navigate('projects')],...navData().map(([id,label])=>[label,()=>navigate(id)])];function paint(){list.replaceChildren();commands.filter(([label])=>label.toLocaleLowerCase('pt-BR').includes(search.value.toLocaleLowerCase('pt-BR'))).forEach(([label,run])=>list.append(button(safe(label),()=>{hideModal(true);run();},'btn')));}search.oninput=paint;paint();box.append(field,list);dialog.append(box);queueMicrotask(()=>search.focus());}
$('suan-command-button').onclick=suanCommandCenter;document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.shiftKey&&event.key.toLowerCase()==='p'){event.preventDefault();if($('modal-layer').classList.contains('hidden'))suanCommandCenter();}});function nexoReloadFeedback(message,error=false){const status=$('nexo-update-status');if(!status){toast(message,error);return;}status.hidden=false;status.classList.toggle('is-error',error);status.textContent=message;}
function nexoSafeReload(){
 refreshPending();
 if(queueStorageError||!state.loaded||ui.busy||ui.loading||queueRunning||queueReconciling||pendingWrites.length||queueFailed||queueRefreshError||modalDirty){nexoReloadFeedback('Atualização bloqueada: conclua ou confira as alterações pendentes antes de recarregar.',true);return false;}
 try{
  if(Object.keys(journalSnapshot()).length)throw Error('Há pendências persistidas neste navegador.');
  if(!NEXO_WORKSPACE)throw Error('Sessão não identificada.');
  const route=NEXO_SAFE_ROUTE.test(ui.page)?ui.page:'today';
  sessionStorage.setItem(NEXO_RELOAD_CONTEXT,JSON.stringify({page:route,filter:ui.filter,sort:ui.sort,at:Date.now()}));
 }catch(error){nexoReloadFeedback('Não foi possível confirmar a segurança da recarga. '+(error?.message||String(error)),true);return false;}
 hideModal(true);window.location.reload();return true;
}
$('account-button').onclick=()=>{const dialog=showModal('Sobre o Nexo Listas');const body=el('div','suan-about');const status=el('p','suan-update-status');status.id='nexo-update-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.hidden=true;body.append(el('strong','suan-version-value','v'+VERSION),el('p','','Versão da interface em execução'),el('p','','App no celular · Google Planilhas'),button(icon('share')+' Compartilhar esta tela',()=>{hideModal(true);nexoShareDialog();},'btn primary'),el('p','',localStorage.getItem('nexo.pwa.agenda.conta')?'Lembretes na Google Agenda da conta '+localStorage.getItem('nexo.pwa.agenda.conta'):'Conta dos lembretes: aparece depois que um lembrete for gravado.'),button('Ver diagnóstico',()=>{hideModal(true);navigate('diagnostics');},'btn'),button(icon('refresh')+' Atualizar aplicativo',nexoSafeReload,'btn primary'),status,button('Baixar pendências arquivadas',downloadArchives,'btn'),el('p','help-text','A recarga preserva o contexto compatível e é bloqueada quando há alterações pendentes.'));dialog.append(body);};document.addEventListener('keydown',e=>{
 if(e.defaultPrevented)return;
 if(!$('modal-layer').classList.contains('hidden')){
  if(e.key==='Escape'){e.preventDefault();hideModal();}
  return;
 }
 if(!state.loaded)return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
  e.preventDefault();
  if(sidebarCollapsed){sidebarCollapsed=false;applySidebarLayout();}
  if(projectGroupClosed){projectGroupClosed=false;applySidebarLayout();}
  if(window.matchMedia('(max-width:780px)').matches)openMobileDrawer('nexo-project-filter');
  else $('nexo-project-filter')?.focus();
  return;
 }
 if(e.key==='Escape'){if(!$('modal-layer')?.classList.contains('hidden'))hideModal();else{closeMobileDrawer();document.querySelectorAll('.kanban-priority-wrap.is-open').forEach(x=>x.classList.remove('is-open'));}}if(e.ctrlKey||e.metaKey||e.altKey||e.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;if(e.key.toLowerCase()==='n'){e.preventDefault();taskModal();}if(e.key==='/'){e.preventDefault();navigate('all');document.querySelector('.search-input')?.focus();}});
// Publica utilitários usados apenas em testes locais, sem alterar a API de produção.
window.NexoTest={csvNumber:nexoCSVNumber,csvDateTime:nexoCSVDateTime,state,ui,load,render,navigate,reminderCheck:nexoReminderCheck,exportCSV,taskModal,projectModal,action,day,nexoWeeklyProgress,nexoRoutineStreak,nexoShareLink,nexoShareDialog};
let themeTransition=null;
$('theme-toggle').addEventListener('click',()=>{
 if(preferences.themeSystem){preferences.themeSystem=false;}
 if(themeTransition)return;
 const next=preferences.theme==='dark'?'light':'dark',root=document.documentElement;
 if(NEXO_REDUCE_MOTION()||typeof document.startViewTransition!=='function'){applyTheme(next);return;}
 const r=$('theme-toggle').getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
 root.style.setProperty('--theme-x',x+'px');root.style.setProperty('--theme-y',y+'px');
 root.style.setProperty('--theme-radius',Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y))+'px');
 root.dataset.themeTransition='true';
 const clear=()=>{delete root.dataset.themeTransition;for(const k of ['--theme-x','--theme-y','--theme-radius'])root.style.removeProperty(k);themeTransition=null;};
 try{themeTransition=document.startViewTransition(()=>applyTheme(next));themeTransition.finished.then(clear,clear);}
 catch(e){clear();applyTheme(next);}
});

// Modelos de organização 1.3: compras, planejamento financeiro e rotinas.
let extraLoaded=false,extraLoadError='',extraPending=null,extraLoadedAt=0;
async function loadExtras(force=false){
 if(extraLoaded&&!force&&Date.now()-extraLoadedAt<45000)return;
 if(extraPending)return extraPending;
 extraLoadError='';
 extraPending=(async()=>{const payload=await api('getOrganizador');if(!payload||!Array.isArray(payload.listas)||!Array.isArray(payload.itens)||!Array.isArray(payload.registros))throw new Error('Dados de listas incompletos.');suanMarkConfirmed(payload.listas,'list');suanMarkConfirmed(payload.itens,'item');state.extras=payload;extraLoaded=true;extraLoadedAt=Date.now();replayPending('extra');})().finally(()=>{extraPending=null;});
 return extraPending;
}
async function extraAction(method,payload){if(OPTIMISTIC_METHODS.has(method))return enqueueWrite(method,payload);if(!refreshPending()||pendingWrites.length||queueRunning||queueReconciling){queueLabel();toast('Sincronize as pendências antes de excluir.',true);return false;}if(ui.busy)return false;ui.busy=true;syncStatus('Salvando alterações…',true);
 const save=$('modal-layer')?.querySelector('.modal-footer .primary');const label=save?.innerHTML;
 if(save){save.disabled=true;save.textContent='Salvando…';}
 let ok=false;
 try{await api(method,payload);hideModal(true);try{await loadExtras(true);}catch(e){queueRefreshError=true;queueLabel();toast('Gravação confirmada. Atualização pendente.',true);return true;}render();toast('Salvo na planilha.');ok=true;return true;}
 catch(e){toast(e.message||String(e),true);syncStatus('Falha ao sincronizar');return false;}
 finally{ui.busy=false;if(save?.isConnected){save.disabled=false;save.innerHTML=label;}if(ok)syncStatus('Sincronizado com Planilhas');}
}
let trashLoaded=false,trashError='',trashPending=null;
async function loadTrash(force=false){
 if(trashLoaded&&!force)return;
 if(trashPending)return trashPending;
 trashError='';
 trashPending=(async()=>{
  const data=await api('getTrash');
  if(!data||!['projects','tasks','steps','lists','items'].every(x=>Array.isArray(data[x])))throw new Error('Resposta incompleta da lixeira.');
  state.trash=data;trashLoaded=true;
 })().finally(()=>{trashPending=null;});
 return trashPending;
}
async function restoreFromTrash(kind,id){
 const methods={projects:'restoreProject',tasks:'restoreTask',steps:'restoreStep',lists:'restoreListaEspecial',items:'restoreItemEspecial'};
 if(!methods[kind])return;
 const ok=await action(methods[kind],id,{notify:false});
 if(ok){
  trashLoaded=false;
  try{await loadTrash(true);if(extraLoaded)await loadExtras(true);render();toast('Registro restaurado com sucesso.');}
  catch(err){trashError=err.message||String(err);render();toast('Restaurado. Atualize para conferir os dados.',true);}
 }
}
function trashPage(root){
 heading(root);
 const refresh=button(icon('refresh')+' Atualizar lixeira',()=>loadTrash(true).then(render).catch(err=>{trashError=err.message||String(err);render();}),'btn');
 root.append(refresh);
 if(!trashLoaded){
  root.append(el('p','special-muted',trashError||'Carregando registros recuperáveis…'));return;
 }
 const groups=[['projects','Projetos',x=>x.nome],['tasks','Tarefas',x=>x.titulo],['steps','Subtarefas',x=>x.titulo],['lists','Listas',x=>x.nome],['items','Itens de listas',x=>x.nome]];
 let total=0;
 groups.forEach(([key,title,nameOf])=>{
  const items=state.trash[key]||[];
  if(!items.length)return;
  total+=items.length;
  const section=el('section','panel nexo-trash-section');
  section.append(el('h2','panel-title',title+' ('+items.length+')'));
  items.forEach(item=>{
   const row=el('div','nexo-trash-row'),label=el('span','',nameOf(item)||'Sem título');
   const saved=button(icon('refresh')+' Restaurar',()=>restoreFromTrash(key,item.id),'btn nexo-trash-restore');
   saved.setAttribute('aria-label','Restaurar '+title.toLowerCase()+': '+nameOf(item));
   row.append(label,saved);section.append(row);
  });root.append(section);
 });
 if(!total)root.append(empty('Lixeira vazia','Nenhum registro excluído precisa ser restaurado.'));
}

/* Homologação autenticada e exclusivamente de leitura, executada pelo próprio usuário no /exec. */
let diagnosticRunning=false,diagnosticReport=null,diagnosticError='';
async function runDiagnostics(){
 if(diagnosticRunning)return;
 diagnosticRunning=true;diagnosticError='';
 if(ui.page==='diagnostics')render();
 const started=Date.now();
 try{
  const [health,bootstrap,organizer,trash]=await Promise.all([
   api('getHealth'),api('getBootstrap'),api('getOrganizador'),api('getTrash')
  ]);
  if(!health||!Array.isArray(health.tabs)||!bootstrap||!Array.isArray(bootstrap.tasks)||!Array.isArray(bootstrap.projects)
    ||!organizer||!Array.isArray(organizer.listas)||!Array.isArray(organizer.itens)
    ||!trash||!['projects','tasks','steps','lists','items'].every(k=>Array.isArray(trash[k])))
   throw new Error('O servidor retornou dados incompletos para a verificação.');
  const sameVersion=String(health.version||'')===VERSION&&String(bootstrap.version||'')===VERSION;
  const integrityOk=health.ok===true;
  const totalLists=organizer.listas.length+trash.lists.length;
  const totalProjects=bootstrap.projects.length+trash.projects.length;
  const inventories=health.integrity;
  const countsAgree=!!inventories&&inventories.lists===totalLists&&inventories.projects===totalProjects;
  const connected=!!health.spreadsheet;
  const pending=pendingWrites.length>0||queueRunning||queueReconciling||queueFailed||queueRefreshError||Boolean(queueStorageError);
  const checks=[
   {name:'Comunicação com o Apps Script',ok:connected,detail:connected?'Servidor respondeu à verificação de leitura':'Não foi possível identificar a planilha conectada'},
   {name:'Versões do aplicativo e servidor',ok:sameVersion,detail:'Interface '+VERSION+' · backend '+String(health.version||'desconhecido')},
   {name:'Estrutura e integridade do banco',ok:integrityOk,detail:integrityOk?'Cabeçalhos e referências verificados':'Há inconsistências no diagnóstico de integridade'},
   {name:'Inventário de projetos e listas',ok:countsAgree,detail:totalProjects+' projeto(s) · '+totalLists+' lista(s) cadastrados (inclui a Lixeira)'},
   {name:'Fila de sincronização local',ok:!pending,detail:pending?'Há alterações locais pendentes ou uma atualização a conferir':'Nenhuma alteração local pendente'}
  ];
  diagnosticReport={
   checkedAt:new Date().toISOString(),elapsed:Date.now()-started,
   checks,health,
   visible:{projects:bootstrap.projects.length,tasks:bootstrap.tasks.length,steps:bootstrap.steps?.length||0,
    lists:organizer.listas.length,items:organizer.itens.length,routineLogs:organizer.registros?.length||0},
   trash:{projects:trash.projects.length,tasks:trash.tasks.length,steps:trash.steps.length,
    lists:trash.lists.length,items:trash.items.length}
  };
 }catch(err){diagnosticReport=null;diagnosticError=err.message||String(err);}
 finally{diagnosticRunning=false;if(ui.page==='diagnostics')render();}
}
function diagnosticsPage(root){
 heading(root);
 const note=el('p','nexo-diagnostic-intro','Esta verificação usa a sua entrada com o Google. Consulta a planilha, projetos, listas e Lixeira sem criar, editar ou excluir registros.');
 root.append(note);
 if(diagnosticRunning){root.append(el('div','nexo-diagnostic-state','Verificando servidor e registros em modo somente leitura…'));return;}
 if(diagnosticError){
  const error=el('section','panel nexo-diagnostic-error');
  error.append(el('h2','panel-title','Não foi possível concluir o diagnóstico'),el('p','',diagnosticError));
  error.append(button('Tentar novamente',()=>runDiagnostics(),'btn primary'));root.append(error);return;
 }
 if(!diagnosticReport){
  root.append(el('div','nexo-diagnostic-state','Use “Verificar agora” para iniciar a verificação autenticada.'));return;
 }
 const report=diagnosticReport,failed=report.checks.filter(c=>!c.ok);
 const summary=el('section','panel nexo-diagnostic-summary');
 summary.append(el('h2','panel-title',failed.length?'Verificação concluída com alertas':'Verificação concluída sem alertas'));
 summary.append(el('p','',new Date(report.checkedAt).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})+' · '+report.elapsed+' ms · '+failed.length+' alerta(s)'));
 root.append(summary);
 const checks=el('section','panel nexo-diagnostic-checks');
 checks.append(el('h2','panel-title','Conferências realizadas'));
 report.checks.forEach(item=>{
  const line=el('div','nexo-diagnostic-line'),indicator=el('span','nexo-diagnostic-indicator'+(item.ok?' ok':' warn'),item.ok?'✓':'!');
  const details=el('div','nexo-diagnostic-detail');
  details.append(el('strong','',item.name),el('small','',item.detail));
  indicator.setAttribute('aria-label',item.ok?'Aprovado':'Atenção');
  line.append(indicator,details);checks.append(line);
 });
 root.append(checks);
 const inventory=el('section','panel nexo-diagnostic-inventory');
 inventory.append(el('h2','panel-title','Inventário confirmado pelo servidor'));
 const labels=[['projects','Projetos ativos'],['tasks','Tarefas ativas'],['steps','Subtarefas ativas'],['lists','Listas ativas'],['items','Itens de listas'],['routineLogs','Registros de rotina']];
 const grid=el('div','nexo-diagnostic-metrics');
 labels.forEach(([key,label])=>{
  const cell=el('div','nexo-diagnostic-metric');cell.append(el('strong','',String(report.visible[key])),el('small','',label));grid.append(cell);
 });
 inventory.append(grid);
 inventory.append(el('p','special-muted','Na Lixeira: '+Object.entries(report.trash).map(([k,v])=>k+': '+v).join(' · ')));
 root.append(inventory);
 if(report.health.integrity){
  const z=report.health.integrity,details=el('section','panel nexo-diagnostic-integrity');
  details.append(el('h2','panel-title','Integridade referencial'));
  details.append(el('p','',z.orphanTasks+' tarefa(s) órfã(s) · '+z.orphanSteps+' subtarefa(s) órfã(s) · '+z.orphanItems+' item(ns) órfão(s)'));
  if(z.duplicateIds?.length)details.append(el('p','nexo-diagnostic-warning','IDs duplicados nas abas: '+z.duplicateIds.join(', ')));
  root.append(details);
 }
 const note2=el('p','nexo-diagnostic-note','Este diagnóstico confirma o estado atual acessível ao servidor. Ele não recupera listas históricas ausentes nem substitui uma inspeção manual das telas.');
 root.append(note2);
}

function money(n){return Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});}
function currentSpecial(){return state.extras.listas.find(x=>x.id===ui.page.slice(8));}
function isTrue(x){return x===true||String(x).toLowerCase()==='true';}
function specialPage(root){heading(root);if(!extraLoaded){const h=el('div','nexo-content-pending');h.append(el('h3','',extraLoadError?'Falha ao carregar listas':'Preparando suas listas…'));if(!extraLoadError)h.append(nexoSkeleton('list',4));if(extraLoadError)h.append(el('p','special-muted',extraLoadError));if(extraLoadError)h.append(button('Tentar novamente',()=>loadExtras().then(render).catch(e=>{extraLoadError=e.message||String(e);render();}),'btn'));root.append(h);return;}
 if(ui.page==='special'||specialGroupKind()){const grid=el('div','special-grid');const selected=specialGroupKind();const groups=SPECIAL_CATEGORIES.filter(group=>!selected||group.kind===selected);groups.forEach(({kind,name:label})=>{const section=panel(label,'Listas personalizadas');const items=state.extras.listas.filter(x=>x.tipo===kind);items.forEach(x=>{const row=el('button','special-list-row');suanMarkNode(row,'list',x.id);row.type='button';row.append(el('strong','',x.nome),el('small','',(n=>n+(n===1?' item':' itens'))(state.extras.itens.filter(i=>i.lista_id===x.id).length)));row.onclick=()=>navigate('special:'+x.id);section.append(row);});if(!items.length)section.append(el('p','special-muted','Nenhuma lista neste grupo.'));section.append(button(icon('plus')+' Criar lista',()=>specialListModal(kind),'btn'));grid.append(section);});root.append(grid);return;}
 const list=currentSpecial();if(!list){root.append(empty('Lista não encontrada','Volte à organização.'));return;}
 const items=state.extras.itens.filter(x=>x.lista_id===list.id),section=panel(list.tipo==='compras'?'Lista de compras':list.tipo==='financas'?'Planejamento financeiro':'Agenda de rotinas',list.descricao||'');
 const controls=el('div','special-actions');controls.append(button(icon('list')+' Editar lista',()=>specialListModal(list.tipo,list)));controls.append(button(icon('x')+' Excluir lista',()=>{if(confirm('Mover esta lista vazia para a Lixeira? É possível restaurá-la depois.'))extraAction('deleteListaEspecial',list.id);},'btn danger'));section.append(controls);
 if(list.tipo==='compras'){const total=items.reduce((n,x)=>n+Number(x.quantidade||0)*Number(x.preco||0),0),doneTotal=items.filter(x=>isTrue(x.marcado)).reduce((n,x)=>n+Number(x.quantidade||0)*Number(x.preco||0),0);const totals=el('div','special-total');totals.append(el('strong','',money(total)),el('span','','Total estimado · Comprado: '+money(doneTotal)));section.append(totals);}
 if(list.tipo==='financas'){const sum=items.reduce((n,x)=>n+Number(x.valor_alvo||0),0),current=items.reduce((n,x)=>n+Number(x.valor_atual||0),0);const totals=el('div','special-total');totals.append(el('strong','',money(sum)),el('span','','Metas totais · Acumulado: '+money(current)));section.append(totals);}
 if(!items.length)section.append(empty('Lista vazia','Crie o primeiro item para começar.'));
 items.forEach(x=>{const row=el('div','special-item'),main=el('div','special-item-main');suanMarkNode(row,'item',x.id);main.append(el('strong','',x.nome));let info='';
 if(list.tipo==='compras'){const q=Number(x.quantidade||1);info=q+' '+(x.unidade||'un.')+' · '+money(x.preco)+' cada · '+money(q*Number(x.preco||0));const ck=el('input');ck.type='checkbox';ck.checked=isTrue(x.marcado);ck.setAttribute('aria-label','Comprado: '+x.nome);ck.onchange=()=>extraAction('setItemMarked',{id:x.id,marcado:ck.checked});row.append(ck);}
 if(list.tipo==='financas')info='Meta: '+money(x.valor_alvo)+' · Atual: '+money(x.valor_atual)+' · Faltam: '+money(Math.max(0,Number(x.valor_alvo||0)-Number(x.valor_atual||0)))+(Number(x.parcelas_total)>0?' · Parcelas: '+x.parcelas_pagas+'/'+x.parcelas_total:'')+(x.vencimento?' · '+fmt(x.vencimento):'');
 if(list.tipo==='rotinas'){const when=routineSchedule(x),streak=nexoRoutineStreak(x,state.extras.registros);info=(x.horarios||'Sem horário')+' · A cada '+Number(x.frequencia_dias||1)+' dia(s)'+(when.due?' · Hoje':' · Próxima data: '+(when.next||'—'))+' · '+streak+' '+(streak===1?'dia cumprido':'dias cumpridos')+' em sequência';}
 main.append(el('small','',info));row.append(main);
 if(list.tipo==='rotinas'&&routineSchedule(x).due){const slots=String(x.horarios||'').split(',').filter(Boolean);slots.forEach(hour=>{const marked=state.extras.registros.some(r=>r.item_id===x.id&&r.data===day()&&r.horario===hour);row.append(button((marked?'✓ ':'○ ')+hour,()=>extraAction('marcarRotina',{item_id:x.id,data:day(),horario:hour,marcado:!marked}),'btn'+(marked?' is-marked':'')));});}
 row.append(button(icon('list')+' Editar',()=>specialItemModal(x)));row.append(button(icon('x'),()=>{if(confirm('Excluir '+x.nome+'?'))extraAction('deleteItemEspecial',x.id);},'btn danger'));section.append(row);});root.append(section);
 if(list.tipo==='rotinas'){const history=panel('Histórico','Registros de horários confirmados');const ids=new Set(items.map(x=>x.id));const records=state.extras.registros.filter(r=>ids.has(r.item_id)).sort((a,b)=>String(b.data+b.horario).localeCompare(String(a.data+a.horario))).slice(0,30);records.forEach(r=>history.append(el('div','special-history',`${items.find(x=>x.id===r.item_id)?.nome||'Rotina'} · ${r.data} às ${r.horario}`)));if(!records.length)history.append(el('p','special-muted','Ainda não há registros.'));root.append(history);}
}
/* Sequência verificada pelos registros: uma data só conta quando todos os horários foram marcados. */
function nexoRoutineStreak(item,records,reference=day()){
 const frequency=Math.max(1,Math.floor(Number(item.frequencia_dias)||1));
 const start=iso(item.inicio)||iso(item.criado_em)||reference;
 const startDate=parseDate(start),refDate=parseDate(reference);
 if(!startDate||!refDate||startDate>refDate)return 0;
 const hours=String(item.horarios||'').split(',').map(x=>x.trim()).filter(Boolean);
 if(!hours.length)return 0;
 const confirmed=new Set(records.filter(r=>String(r.item_id)===String(item.id)).map(r=>String(r.data)+'|'+String(r.horario)));
 const startUTC=Date.UTC(startDate.getFullYear(),startDate.getMonth(),startDate.getDate());
 const refUTC=Date.UTC(refDate.getFullYear(),refDate.getMonth(),refDate.getDate());
 const elapsed=Math.floor((refUTC-startUTC)/86400000);
 const index=Math.floor(elapsed/frequency);
 let streak=0;
 for(let n=index;n>=0&&streak<365;n--){
  const date=new Date(startUTC+n*frequency*86400000).toISOString().slice(0,10);
  if(item.fim&&date>iso(item.fim))continue;
  const complete=hours.every(h=>confirmed.has(date+'|'+h));
  // Hoje ainda pode estar em andamento, sem interromper sequência passada.
  if(date===reference&&!complete)continue;
  if(!complete)break;
  streak++;
 }
 return streak;
}
function routineSchedule(item){const start=iso(item.inicio)||day(),end=iso(item.fim),freq=Math.max(1,Number(item.frequencia_dias||1));const today=day();if(!isTrue(item.ativo)&&String(item.ativo)!=='')return {due:false,next:''};const a=parseDate(start),b=parseDate(today);if(!a||!b)return{due:false,next:''};const n=Math.round((Date.UTC(b.getFullYear(),b.getMonth(),b.getDate())-Date.UTC(a.getFullYear(),a.getMonth(),a.getDate()))/86400000);let next;if(n<0)next=start;else next=day(new Date(b.getFullYear(),b.getMonth(),b.getDate()+(freq-(n%freq))%freq));return {due:n>=0&&n%freq===0&&(!end||today<=end),next:end&&next>end?'':next};}
function editableItem(item,changes){return {...item,...changes,marcado:changes.marcado===undefined?isTrue(item.marcado):changes.marcado,ativo:changes.ativo===undefined?isTrue(item.ativo):changes.ativo};}
function specialListModal(kind='compras',item=null,defaultProjectId=''){
 const m=showModal(item?'Editar lista':'Criar lista');
 const [nf,name]=formField('Nome da lista',item?.nome||''),[df,desc]=formField('Descrição',item?.descricao||'','textarea');
 m.append(nf);
 if(!item){
  const [tf,t]=formField('Tipo de lista',kind,'select');
  [['compras','Compras'],['financas','Finanças'],['rotinas','Rotinas e medicamentos']].forEach(([v,l])=>t.append(new Option(l,v)));
  t.value=kind;m.append(tf);kind=t;
 }
 m.append(df);
 let template=null;
 if(!item){const box=el('div','nexo-templates');box.setAttribute('role','group');box.setAttribute('aria-label','Começar de um modelo');box.append(el('div','nexo-agenda-sec','Começar de um modelo'));
  NEXO_LIST_TEMPLATES.forEach(tp=>{const b=button('<span class="nexo-template-icon">'+icon('list')+'</span><span class="nexo-switch-text"><span class="nexo-more-label">'+safe(tp.name)+'</span><span class="nexo-more-hint">'+safe(tp.items.length?tp.items.length+' itens · '+tp.hint:tp.hint)+'</span></span>',()=>{const prevName=template?.name;template=tp.id==='vazia'?null:tp;if(!name.value.trim()||name.value===prevName)name.value=template?template.name:'';if(template&&typeof kind!=='string')kind.value=template.kind;box.querySelectorAll('.nexo-template').forEach(x=>{const on=x===b;x.classList.toggle('is-on',on);x.setAttribute('aria-pressed',String(on));});modalDirty=true;},'nexo-template'+(tp.id==='vazia'?' is-on':''));b.dataset.template=tp.id;b.setAttribute('aria-pressed',String(tp.id==='vazia'));box.append(b);});
  m.insertBefore(box,nf);
  /* 3.4.0: itens do modelo só valem no tipo do modelo (rotinas exigem horário). */
  kind.addEventListener('change',()=>{if(!template||kind.value===template.kind)return;template=null;box.querySelectorAll('.nexo-template').forEach(x=>{const on=x.dataset.template==='vazia';x.classList.toggle('is-on',on);x.setAttribute('aria-pressed',String(on));});toast('Modelo desmarcado: ele só vale para listas de Compras.');});}
 const [pf,proj]=formField('Vincular a um projeto',item?.projeto_id||defaultProjectId||'','select');
 proj.append(new Option('Sem projeto · mostrar apenas em Projetos',''));
 state.projects.forEach(p=>proj.append(new Option(p.nome,p.id)));
 proj.value=item?.projeto_id||defaultProjectId||'';
 m.append(pf);
 footer(m,()=>{const id=item?.id||(template?.items.length?localId():undefined);const ok=extraAction('saveListaEspecial',{
  id,nome:name.value,descricao:desc.value||(template&&!item?template.hint:''),
  tipo:typeof kind==='string'?kind:kind.value,
  projeto_id:proj.value
 });if(!item&&template?.items.length&&ok){Promise.resolve(ok).then(saved=>{if(!saved)return;template.items.forEach((nome,i)=>enqueueWrite('saveItemEspecial',{id:localId(),lista_id:id,nome,quantidade:1,unidade:'',marcado:false,ativo:true},{close:false,notify:false}));toast(template.items.length+' itens adicionados a partir do modelo.');});}return ok;});
}
function specialItemModal(item=null){const list=currentSpecial();if(!list)return;const m=showModal(item?'Editar item':'Adicionar item'),[nf,name]=formField('Nome',item?.nome||'');m.append(nf);const fields={};const add=(key,label,value='',type='text')=>{const [f,i]=formField(label,value,type);fields[key]=i;m.append(f);};
 if(list.tipo==='compras'){add('quantidade','Quantidade',item?.quantidade??1,'number');add('unidade','Unidade (un., kg, L...)',item?.unidade||'un.');add('preco','Preço por unidade (R$)',item?.preco??0,'number');}
 if(list.tipo==='financas'){add('valor_alvo','Valor da meta (R$)',item?.valor_alvo??0,'number');add('valor_atual','Valor acumulado ou pago (R$)',item?.valor_atual??0,'number');add('parcelas_total','Quantidade de parcelas',item?.parcelas_total??0,'number');add('parcelas_pagas','Parcelas pagas',item?.parcelas_pagas??0,'number');add('vencimento','Vencimento',iso(item?.vencimento),'date');}
 if(list.tipo==='rotinas'){add('horarios','Horários (08:00, 20:00)',item?.horarios||'08:00');add('frequencia_dias','Repetir a cada quantos dias?',item?.frequencia_dias??1,'number');add('inicio','Início',iso(item?.inicio)||day(),'date');add('fim','Fim (opcional)',iso(item?.fim),'date');}
 add('observacoes','Observações',item?.observacoes||'','textarea');footer(m,()=>{const payload={...(item||{}),id:item?.id,lista_id:list.id,nome:name.value,observacoes:fields.observacoes.value,marcado:isTrue(item?.marcado),ativo:item?isTrue(item.ativo):true};Object.entries(fields).forEach(([k,input])=>{if(k!=='observacoes')payload[k]=input.value;});return extraAction('saveItemEspecial',payload);});}

applyTheme(preferences.theme);nexoApplySystemTheme();nexoApplyAccent();ui.mode=ui.page==='board'?'board':viewFor(ui.page);
// Iluminação compartilhada, limitada ao ponteiro fino e sem alterações geométricas.
let lastLight=0;
document.addEventListener('pointermove',event=>{
 if(event.pointerType!=='mouse'||!matchMedia('(hover:hover) and (pointer:fine)').matches||NEXO_REDUCE_MOTION()||performance.now()-lastLight<32)return;
 const card=event.target instanceof Element&&event.target.closest('.nexo-hub-card,.nexo-workspace-card,.nexo-special-category-card');
 if(!card)return;
 lastLight=performance.now();const r=card.getBoundingClientRect();
 card.style.setProperty('--mx',(event.clientX-r.left)+'px');card.style.setProperty('--my',(event.clientY-r.top)+'px');
},{passive:true});
load();
})();