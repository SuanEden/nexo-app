/**
 * Nexo Tasks — Rebuild 1.0
 * Backend independente, compatível com a planilha legada do Nexo Tasks.
 * Aplicativo web: execute como usuário que acessa, somente contas Google autenticadas.
 * A planilha legada permanece privada; demais contas usam planilhas próprias.
 */
const NEXO = Object.freeze({
  version: '3.4.2',
  spreadsheetId: 'planilha',
  names: { projects: 'Projetos', tasks: 'Tarefas', steps: 'Subtarefas' },
  schema: {
    Projetos: ['id','nome','descricao','url_externa','cor','arquivado','criado_em','atualizado_em','favorito'],
    Tarefas: ['id','projeto_id','titulo','descricao','status','importante','meu_dia_data','prazo','ordem','criado_em','atualizado_em','concluido_em','prioridade','etiquetas','estimativa_minutos','inicio_planejado','link_referencia','kanban_posicoes','responsavel','excluido_em','hora','repeticao','repeticao_proxima_id','lembrete','lembrete_enviado','lembretes_extra'],
    Subtarefas: ['id','tarefa_id','titulo','concluida','ordem','criado_em','atualizado_em','excluido_em']
  }
});

/* Colunas da 3.0 criadas na primeira gravação (nexoHeaders_); ausência não é falha de estrutura. */
const NEXO_LAZY_TASK_COLUMNS=['hora','repeticao','repeticao_proxima_id','lembrete','lembrete_enviado','lembretes_extra'];
const NEXO_LEGACY_OWNER='owner@local';
const NEXO_WORKSPACE_BOOK='nexo.workspace.book.v1';
const NEXO_WORKSPACE_READY='nexo.workspace.ready.v1';
const NEXO_WORKSPACE_KEY='nexo.workspace.client-key.v1';
function nexoSession_(){
 const email=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
 const effective=String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase();
 if(!email||!effective||email!==effective)throw new Error('NEXO_AUTH_REQUIRED: Entre com sua conta Google e autorize o aplicativo. A execução deve ocorrer como o usuário que acessa.');
 return {owner:email===NEXO_LEGACY_OWNER,props:PropertiesService.getUserProperties()};
}
function nexoWorkspaceKey_(session){
 if(session.owner)return 'owner-v1';
 let key=session.props.getProperty(NEXO_WORKSPACE_KEY);if(key)return key;
 const lock=LockService.getUserLock();lock.waitLock(10000);
 try{key=session.props.getProperty(NEXO_WORKSPACE_KEY);if(!key){key='user-'+Utilities.getUuid();session.props.setProperty(NEXO_WORKSPACE_KEY,key);}return key;}
 finally{lock.releaseLock();}
}
function createWorkspace(){
 const session=nexoSession_();
 if(session.owner){nexoBook_();return {ok:true,existing:true};}
 return nexoLock_(()=>{
  let id=session.props.getProperty(NEXO_WORKSPACE_BOOK);
  if(id&&session.props.getProperty(NEXO_WORKSPACE_READY)==='1'){nexoBook_();return {ok:true,existing:true};}
  let book;
  if(id){if(id===NEXO.spreadsheetId)throw new Error('Espaço inválido.');book=SpreadsheetApp.openById(id);}
  else{book=SpreadsheetApp.create('Nexo Tasks — Meu espaço');id=book.getId();session.props.setProperty(NEXO_WORKSPACE_BOOK,id);}
  for(const [name,columns] of Object.entries({...NEXO.schema,...NEXO_EXTRA_SCHEMAS})){
   let sheet=book.getSheetByName(name);if(!sheet)sheet=book.insertSheet(name);
   if(sheet.getLastRow()===0){sheet.getRange(1,1,1,columns.length).setValues([columns]);sheet.setFrozenRows(1);}
   else{const actual=sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(String);if(columns.some(x=>!actual.includes(x)))throw new Error('A estrutura do seu espaço precisa de revisão: '+name);}
  }
  SpreadsheetApp.flush();
  session.props.setProperty(NEXO_WORKSPACE_READY,'1');
  return {ok:true,existing:false};
 });
}

/* REF-021: a receipt belongs to the authenticated user's workspace.
 * Write the intent before touching Sheets; a crash between Sheets and the receipt
 * leaves an uncertain intent, never an invitation to repeat a mutation.
 * UserProperties is not transactional with Sheets: reconcile uncertain receipts
 * manually, do not claim exactly-once atomicity across the two services.
 */
const NEXO_RECEIPT_PREFIX='nexo.write.receipt.v1.';
const NEXO_RECEIPT_TTL=30*86400000;
const NEXO_RETRY_TTL=7*86400000;
const NEXO_RECEIPT_LIMIT=700;
const NEXO_QUEUED_METHODS=new Set(['setItemMarked','patchTask','upsertTask','upsertStep','removeStep','upsertProject','setProjectFavorite','saveKanbanBoard','saveKanbanOrder','saveListaEspecial','saveItemEspecial']);
function nexoCanonicalJson_(value){
 if(value===null||typeof value!=='object')return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(x=>nexoCanonicalJson_(x)??'null').join(',')+']';
 return '{'+Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>JSON.stringify(k)+':'+nexoCanonicalJson_(value[k])).join(',')+'}';
}
function nexoReceiptInput_(op){
 if(!op||typeof op!=='object'||!/^[-a-zA-Z0-9_]{10,100}$/.test(String(op.id||''))||!NEXO_QUEUED_METHODS.has(op.method)||!op.payload||typeof op.payload!=='object'||Array.isArray(op.payload))throw Error('Operação de sincronização inválida.');
 const created=Number(op.createdAt),now=Date.now();
 if(!Number.isSafeInteger(created)||created>now+300000||created<now-NEXO_RETRY_TTL)throw Error('Operação antiga ou sem data verificável. Exporte as pendências e confira o estado na planilha antes de reconciliar.');
 const digest=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,nexoCanonicalJson_([op.method,op.payload,created])));
 return {key:NEXO_RECEIPT_PREFIX+op.id,digest,created,now};
}
function nexoReadReceipt_(props,info){
 const raw=props.getProperty(info.key);
 if(!raw)return {status:'missing'};
 let receipt;try{receipt=JSON.parse(raw);}catch(e){throw Error('Recibo ilegível. Reconciliação necessária.');}
 if(receipt.digest!==info.digest)throw Error('ID de operação reutilizado com conteúdo diferente.');
 if(receipt.status!=='confirmed'&&receipt.status!=='pending')throw Error('Recibo inválido. Reconciliação necessária.');
 return {status:receipt.status};
}
function getWriteReceipt(op){
 const session=nexoSession_();nexoBook_();
 return nexoReadReceipt_(session.props,nexoReceiptInput_(op));
}
/* Recusa decidida ANTES de qualquer gravação: pode ser devolvida ao app sem deixar recibo incerto. */
function nexoReject_(message){const error=new Error(message);error.nexoRejected=true;return error;}
function nexoTaskRevision_(op){
 if(op.method!=='upsertTask'&&op.method!=='patchTask')return null;
 const row=nexoRead_(NEXO.names.tasks).find(t=>String(t.id)===String(op.payload.id));
 return row?String(row.atualizado_em||''):'';
}
function applyQueuedWrite(op){
 const session=nexoSession_();nexoBook_();const info=nexoReceiptInput_(op);
 const lock=LockService.getUserLock();lock.waitLock(12000);
 try{
  const previous=nexoReadReceipt_(session.props,info);
  if(previous.status==='confirmed')return {ok:true,status:'confirmed',alreadyApplied:true};
  if(previous.status==='pending')return {ok:false,status:'pending'};
  let count=0;
  for(const [key,raw] of Object.entries(session.props.getProperties())){
   if(!key.startsWith(NEXO_RECEIPT_PREFIX))continue;
   let receipt;try{receipt=JSON.parse(raw);}catch(e){count++;continue;}
   if(receipt.status==='confirmed'&&Number(receipt.at)<info.now-NEXO_RECEIPT_TTL)session.props.deleteProperty(key);
   else count++;
  }
  if(count>=NEXO_RECEIPT_LIMIT)throw Error('Limite seguro de recibos atingido. Nenhuma nova gravação enviada; confira as pendências.');
  session.props.setProperty(info.key,JSON.stringify({digest:info.digest,status:'pending',at:info.now}));
  const methods={setItemMarked,patchTask,upsertTask,upsertStep,removeStep,upsertProject,setProjectFavorite,saveKanbanBoard,saveKanbanOrder,saveListaEspecial,saveItemEspecial};
  const previousRevision=nexoTaskRevision_(op);
  let result;
  try{result=methods[op.method](op.payload);}
  catch(err){
   if(!err?.nexoRejected)throw err;
   session.props.deleteProperty(info.key);
   return {ok:false,status:'rejected',message:err.message};
  }
  if(result?.ok===false)throw Error('Operação não confirmada. Reconciliação necessária.');
  session.props.setProperty(info.key,JSON.stringify({digest:info.digest,status:'confirmed',at:Date.now()}));
  if(previousRevision===null)return {ok:true,status:'confirmed'};
  return {ok:true,status:'confirmed',previousRevision,revision:nexoTaskRevision_(op)};
 }finally{lock.releaseLock();}
}

function nexoCall(method,payload,key){
 const session=nexoSession_();
 if(key!==nexoWorkspaceKey_(session))throw new Error('A conta Google mudou. Reabra o aplicativo antes de continuar.');
 const methods={getReminderSettings,setReminderSettings,sendReminderTest,getWriteReceipt,applyQueuedWrite,createWorkspace,getBootstrap,getHealth,getTrash,getOrganizador,upsertProject,setProjectFavorite,removeProject,restoreProject,upsertTask,patchTask,removeTask,restoreTask,upsertStep,removeStep,restoreStep,saveKanbanBoard,saveKanbanOrder,saveListaEspecial,deleteListaEspecial,restoreListaEspecial,saveItemEspecial,setItemMarked,deleteItemEspecial,restoreItemEspecial,marcarRotina,getTaskTemplates,saveTaskTemplate,deleteTaskTemplate,getProjectWorkspace,saveProjectMilestone,deleteProjectMilestone,saveTaskDependency,deleteTaskDependency,saveProjectReference,deleteProjectReference,getProjectTemplates,saveProjectTemplate,deleteProjectTemplate,createProjectFromTemplate,getFocusSummary,startFocusSession,stopFocusSession};
 if(!Object.prototype.hasOwnProperty.call(methods,method))throw new Error('Operação não permitida.');
 if(!session.owner&&method!=='createWorkspace'&&session.props.getProperty(NEXO_WORKSPACE_READY)!=='1')throw new Error('NEXO_WORKSPACE_REQUIRED: Crie seu espaço pessoal para começar.');
 return methods[method](payload);
}
function doGet(e) {
  const session=nexoSession_();
  // O identificador do projeto é resolvido apenas dentro do espaço autenticado.
  const requested=String(e?.parameter?.project||'');
  const template=HtmlService.createTemplateFromFile('Index');
  template.nexoInitialProject=/^[A-Za-z0-9_-]{1,100}$/.test(requested)?requested:'';
  template.nexoWorkspaceKey=nexoWorkspaceKey_(session);
  return template.evaluate()
    .setTitle('Nexo Tasks — seu espaço de foco')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
function include(filename) {
  if (!['Styles','Qr','Client'].includes(filename)) throw new Error('Arquivo não permitido.');
  return HtmlService.createTemplateFromFile(filename).getRawContent();
}
function nexoBook_(){
 const session=nexoSession_();
 if(session.owner)return SpreadsheetApp.openById(NEXO.spreadsheetId);
 const id=session.props.getProperty(NEXO_WORKSPACE_BOOK);
 if(!id||session.props.getProperty(NEXO_WORKSPACE_READY)!=='1')throw new Error('NEXO_WORKSPACE_REQUIRED: Crie seu espaço pessoal para começar.');
 if(id===NEXO.spreadsheetId)throw new Error('Espaço inválido.');
 return SpreadsheetApp.openById(id);
}
function nexoSheet_(name) {
  const sheet = nexoBook_().getSheetByName(name);
  if (!sheet) throw new Error('A aba "'+name+'" não existe na planilha.');
  return sheet;
}
// Evita fórmula executável em células introduzidas pelo usuário.
function nexoSafe_(value, max) {
  const s = String(value == null ? '' : value).trim().slice(0,max);
  return /^[=+@\-\t\r]/.test(s) ? "'" + s : s;
}
function nexoDate_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, 'America/Sao_Paulo','yyyy-MM-dd');
  const s=String(value==null?'':value).trim();
  if(!s)return '';
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if(!m)throw new Error('Data inválida: use AAAA-MM-DD.');
  const y=Number(m[1]),mon=Number(m[2]),d=Number(m[3]);
  const days=[31,((y%4===0&&y%100!==0)||y%400===0)?29:28,31,30,31,30,31,31,30,31,30,31];
  if(y<100||mon<1||mon>12||d<1||d>days[mon-1])throw new Error('Data inexistente no calendário.');
  return s;
}
/* 3.0: hora opcional (HH:MM, 24 h) e repetição. Colunas novas ficam no fim da aba Tarefas. */
function nexoHour_(value){
 const s=String(value==null?'':value).trim().replace(/^'/,'');
 if(!s)return '';
 const m=/^(\d{1,2}):(\d{2})$/.exec(s);
 if(!m||Number(m[1])>23||Number(m[2])>59)throw new Error('Hora inválida: use HH:MM.');
 return String(m[1]).padStart(2,'0')+':'+m[2];
}
function nexoRepeat_(value){
 const s=String(value==null?'':value).trim().toLowerCase();
 if(!s)return '';
 if(['diaria','semanal','mensal','anual'].includes(s))return s;
 const anchored=/^(mensal|anual):([1-9]|[12]\d|3[01])$/.exec(s);
 if(anchored)return anchored[1]+':'+Number(anchored[2]);
 const m=/^dias:([0-6](?:,[0-6]){0,6})$/.exec(s);
 if(m){const days=[...new Set(m[1].split(',').map(Number))].sort();return 'dias:'+days.join(',');}
 throw new Error('Repetição inválida.');
}
/* 3.2: lembrete em minutos antes da hora ('' = sem lembrete). */
const NEXO_REMINDER_OPTIONS=['0','5','15','30','60'];
function nexoExtras_(value,main){const first=String(main??'');return first===''?'':[...new Set(String(value??'').split('|'))].filter(v=>v!==first&&NEXO_REMINDER_OPTIONS.includes(v)).join('|');}
function nexoReminder_(value){
 const s=String(value==null?'':value).trim();
 if(!s)return '';
 if(!NEXO_REMINDER_OPTIONS.includes(s))throw new Error('Lembrete inválido.');
 return s;
}
function nexoAddDaysIso_(isoDate,n){const d=new Date(isoDate+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function nexoAddMonthsIso_(isoDate,n,anchorDay){
 const [y,m]=isoDate.split('-').map(Number),total=(y*12+(m-1))+n,ny=Math.floor(total/12),nm=total%12;
 const last=new Date(Date.UTC(ny,nm+1,0)).getUTCDate();
 return ny+'-'+String(nm+1).padStart(2,'0')+'-'+String(Math.min(anchorDay,last)).padStart(2,'0');
}
function nexoRepeatNextDate_(rule,base,today){
 // mensal:31 guarda o dia original para que fevereiro (28) não encurte os meses seguintes.
 const anchorDay=Number(rule.split(':')[1])||Number(base.slice(8,10));rule=rule.startsWith('dias:')?rule:rule.split(':')[0];
 const step=date=>{
  if(rule==='diaria')return nexoAddDaysIso_(date,1);
  if(rule==='semanal')return nexoAddDaysIso_(date,7);
  if(rule==='mensal')return nexoAddMonthsIso_(date,1,anchorDay);
  if(rule==='anual')return nexoAddMonthsIso_(date,12,anchorDay);
  const days=rule.slice(5).split(',').map(Number);
  for(let i=1;i<=7;i++){const next=nexoAddDaysIso_(date,i);if(days.includes(new Date(next+'T12:00:00Z').getUTCDay()))return next;}
  return nexoAddDaysIso_(date,7);
 };
 let next=step(base),guard=0;
 // Tarefa concluída com atraso: a próxima ocorrência não nasce no passado.
 while(next<today&&guard++<20000)next=step(next);
 return next;
}
/* Cria a próxima ocorrência ao concluir uma tarefa repetida. Idempotente por repeticao_proxima_id. */
function nexoRepeatSpawn_(record,now){
 const rule=nexoRepeat_(record.repeticao);if(!rule)return null;
 const tasks=nexoRead_(NEXO.names.tasks);
 if(record.repeticao_proxima_id&&tasks.some(t=>String(t.id)===String(record.repeticao_proxima_id)&&nexoActive_(t)))return null;
 const today=Utilities.formatDate(new Date(),'America/Sao_Paulo','yyyy-MM-dd');
 const base=nexoDate_(record.prazo)||today;
 const id=Utilities.getUuid();
 nexoWrite_(NEXO.names.tasks,{
  id,projeto_id:record.projeto_id||'',titulo:record.titulo,descricao:record.descricao||'',status:'pendente',
  importante:nexoTrue_(record.importante),meu_dia_data:'',prazo:nexoRepeatNextDate_(rule,base,today),ordem:Number(record.ordem)||0,
  criado_em:now,atualizado_em:now,concluido_em:'',prioridade:nexoPriority_(record.prioridade),etiquetas:record.etiquetas||'',
  estimativa_minutos:Number(record.estimativa_minutos)||0,inicio_planejado:'',link_referencia:record.link_referencia||'',
  kanban_posicoes:'',responsavel:record.responsavel||'',excluido_em:'',hora:nexoHour_(record.hora),
  repeticao:/^(mensal|anual)$/.test(rule)?rule+':'+Number(base.slice(8,10)):rule,repeticao_proxima_id:'',
  lembrete:nexoReminder_(record.lembrete),lembrete_enviado:'',lembretes_extra:nexoExtras_(record.lembretes_extra,record.lembrete)
 });
 const steps=nexoRead_(NEXO.names.steps).filter(s=>String(s.tarefa_id)===String(record.id)&&nexoActive_(s)).sort((a,b)=>(Number(a.ordem)||0)-(Number(b.ordem)||0));
 if(steps.length){
  const sheet=nexoSheet_(NEXO.names.steps),headers=nexoHeaders_(sheet,NEXO.names.steps);
  const lines=steps.map((s,i)=>{const row={id:Utilities.getUuid(),tarefa_id:id,titulo:s.titulo,concluida:false,ordem:i,criado_em:now,atualizado_em:now,excluido_em:''};return headers.map(k=>row[k]??'');});
  sheet.getRange(sheet.getLastRow()+1,1,lines.length,headers.length).setValues(lines);
 }
 return id;
}
function nexoTime_(value) { return value instanceof Date ? value.toISOString() : value; }
function nexoRevision_(previous){const t=Date.parse(previous||'');return new Date(Math.max(Date.now(),Number.isFinite(t)?t+1:0)).toISOString();}
function nexoCell_(field,value){
 if(field==='hora'){if(value instanceof Date)return Utilities.formatDate(value,Session.getScriptTimeZone(),'HH:mm');return String(value??'').replace(/^'/,'');}
 if(value instanceof Date&&['prazo','meu_dia_data','vencimento','inicio','fim','data'].includes(field))return Utilities.formatDate(value,'America/Sao_Paulo','yyyy-MM-dd');
 return nexoTime_(value);
}
function nexoTrue_(value) { return value === true || String(value).toLowerCase() === 'true'; }
function nexoActive_(record){return !record?.excluido_em&&!nexoTrue_(record?.arquivado);}
function nexoRead_(name,book) {
  const sheet = book ? book.getSheetByName(name) : nexoSheet_(name);
  if(!sheet)throw new Error('A aba "'+name+'" não existe na planilha.');
  const data=sheet.getDataRange().getValues();
  if(!data.length)return [];
  const columns=data[0].map((field,index)=>({field:String(field).trim(),index})).filter(x=>x.field);
  if(!columns.some(x=>x.field==='id'))throw new Error('A aba '+name+' não tem a coluna id.');
  return data.slice(1).map((values,i)=>{
    const record={row:i+2};
    columns.forEach(({field,index})=>{record[field]=nexoCell_(field,values[index]);});
    return record;
  }).filter(x=>String(x.id||'').trim());
}
function nexoHeaders_(sheet,name) {
  const existing = sheet.getLastColumn() ? sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(v=>String(v).trim()) : [];
  if (!existing.some(Boolean)) {
    const columns=NEXO.schema[name];
    sheet.getRange(1,1,1,columns.length).setValues([columns]);
    sheet.setFrozenRows(1);
    return columns;
  }
  if (!existing.includes('id')) throw new Error('A aba '+name+' precisa de uma coluna id.');
  NEXO.schema[name].forEach(field=> {
    if (!existing.includes(field)) { existing.push(field); sheet.getRange(1,existing.length).setValue(field); }
  });
  return existing;
}
function nexoWrite_(name, values) {
  const sheet=nexoSheet_(name), headers=nexoHeaders_(sheet,name);
  const rows=nexoRead_(name), previous=rows.find(r=>String(r.id)===String(values.id));
  const combined=Object.assign({},previous||{},values);
  const line=headers.map(h=>h ? (combined[h] == null ? '' : (h==='hora'&&/^\d{2}:\d{2}$/.test(String(combined[h]))?"'"+combined[h]:combined[h])) : '');
  if (previous) sheet.getRange(previous.row,1,1,line.length).setValues([line]);
  else sheet.appendRow(line);
}
function nexoLock_(fn) {
  const lock=LockService.getScriptLock(); lock.waitLock(12000);
  try { const result=fn(); SpreadsheetApp.flush(); return result; } finally { lock.releaseLock(); }
}
function getBootstrap() {
  try {
    const book=nexoBook_();
    const projects=nexoRead_(NEXO.names.projects,book).filter(nexoActive_).map(({row,...x})=>x);
    const tasks=nexoRead_(NEXO.names.tasks,book).filter(nexoActive_).map(({row,...x})=>x);
    const activeTasks=new Set(tasks.map(t=>String(t.id)));
    return {
      version:NEXO.version, generatedAt:new Date().toISOString(),
      projects, tasks,
      steps:nexoRead_(NEXO.names.steps,book).filter(s=>nexoActive_(s)&&activeTasks.has(String(s.tarefa_id))).map(({row,...x})=>x),
      kanbanBoards:nexoExtraRead_('KanbanQuadros',book).map(({row,...x})=>x)
    };
  }catch(e){throw new Error('Falha ao ler a planilha: '+(e.message||e));}
}
function getHealth(){
 const book=nexoBook_(),all={...NEXO.schema,...NEXO_EXTRA_SCHEMAS};
 const tabs=Object.entries(all).map(([name,required])=>{
  const sheet=book.getSheetByName(name);
  const actual=sheet&&sheet.getLastColumn()>0?sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0].map(x=>String(x).trim()):[];
  return {name,exists:!!sheet,rows:sheet?Math.max(0,sheet.getLastRow()-1):null,missing:required.filter(x=>!actual.includes(x)&&!(name==='Tarefas'&&NEXO_LAZY_TASK_COLUMNS.includes(x)))};
 });
 const optionalWorkspace=new Set(['MarcosProjeto','DependenciasTarefa','ReferenciasProjeto','AtividadesProjeto','ModelosProjeto']);
 const schemaOk=tabs.every(x=>optionalWorkspace.has(x.name)||(x.exists&&!x.missing.length));
 if(!schemaOk)return {version:NEXO.version,spreadsheet:book.getName(),tabs,ok:false,integrity:null};
 const projects=nexoRead_('Projetos',book),tasks=nexoRead_('Tarefas',book),steps=nexoRead_('Subtarefas',book);
 const lists=nexoExtraRead_('ListasEspeciais',book),items=nexoExtraRead_('ItensEspeciais',book);
 const projectIds=new Set(projects.filter(nexoActive_).map(p=>String(p.id)));
 const taskIds=new Set(tasks.map(t=>String(t.id)));
 const listIds=new Set(lists.map(l=>String(l.id)));
 const orphanTasks=tasks.filter(t=>nexoActive_(t)&&t.projeto_id&&!projectIds.has(String(t.projeto_id))).length;
 const orphanSteps=steps.filter(s=>nexoActive_(s)&&!taskIds.has(String(s.tarefa_id))).length;
 const orphanItems=items.filter(x=>nexoActive_(x)&&!listIds.has(String(x.lista_id))).length;
 const duplicateIds=[['Projetos',projects],['Tarefas',tasks],['Subtarefas',steps],['ListasEspeciais',lists],['ItensEspeciais',items],...['MarcosProjeto','DependenciasTarefa','ReferenciasProjeto','AtividadesProjeto','ModelosProjeto'].filter(name=>book.getSheetByName(name)).map(name=>[name,nexoExtraRead_(name,book)])].filter(([_,rows])=>new Set(rows.map(x=>String(x.id))).size!==rows.length).map(([name])=>name);
 const integrity={projects:projects.length,tasks:tasks.length,steps:steps.length,lists:lists.length,items:items.length,orphanTasks,orphanSteps,orphanItems,duplicateIds};
 return {version:NEXO.version,spreadsheet:book.getName(),tabs,integrity,ok:schemaOk&&!orphanTasks&&!orphanSteps&&!orphanItems&&!duplicateIds.length};
}
function getTrash(){
 const book=nexoBook_();
 return {
  projects:nexoRead_(NEXO.names.projects,book).filter(x=>nexoTrue_(x.arquivado)).map(({row,...x})=>x),
  tasks:nexoRead_(NEXO.names.tasks,book).filter(x=>!!x.excluido_em).map(({row,...x})=>x),
  steps:nexoRead_(NEXO.names.steps,book).filter(x=>!!x.excluido_em).map(({row,...x})=>x),
  lists:nexoExtraRead_('ListasEspeciais',book).filter(x=>!!x.excluido_em).map(({row,...x})=>x),
  items:nexoExtraRead_('ItensEspeciais',book).filter(x=>!!x.excluido_em).map(({row,...x})=>x)
 };
}
function upsertProject(input) {
  if(!input||typeof input!=='object')throw new Error('Projeto inválido.');
  const nome=nexoSafe_(input.nome,120);if(!nome)throw new Error('Informe o nome do projeto.');
  return nexoLock_(()=>{
    const id=nexoSafe_(input.id,80)||Utilities.getUuid();
    const existing=nexoRead_(NEXO.names.projects).find(p=>String(p.id)===String(id));
    if(existing&&nexoTrue_(existing.arquivado))throw new Error('Projeto arquivado. Restaure antes de editar.');
    const newDesc=nexoSafe_(input.descricao,1000),newColor=/^#[0-9a-f]{6}$/i.test(input.cor||'')?input.cor:(existing?.cor||'#3676cf');
    const favorite=input.favorito===undefined?nexoTrue_(existing?.favorito):nexoTrue_(input.favorito);
    const archived=input.arquivado===undefined?nexoTrue_(existing?.arquivado):nexoTrue_(input.arquivado);
    const expected=String(input.expected_atualizado_em||'');
    if(existing&&expected&&String(existing.atualizado_em)!==expected){
      const unchanged=existing.nome===nome&&String(existing.descricao||'')===newDesc&&existing.cor===newColor&&nexoTrue_(existing.favorito)===favorite;
      if(!unchanged)throw new Error('Este projeto foi alterado em outro dispositivo. Atualize a página antes de salvar.');
      return {ok:true,id,alreadyApplied:true};
    }
    const now=nexoRevision_(existing?.atualizado_em);
    nexoWrite_(NEXO.names.projects,{
      id,nome,descricao:newDesc,cor:newColor,arquivado:archived,favorito:favorite,
      criado_em:existing?.criado_em||now,atualizado_em:now,url_externa:existing?.url_externa||''
    });
    return {ok:true,id};
  });
}
function setProjectFavorite(input){
  if(!input||typeof input!=='object'||!input.id)throw new Error('Projeto inválido.');
  return nexoLock_(()=>{
    const sheet=nexoSheet_(NEXO.names.projects),headers=nexoHeaders_(sheet,NEXO.names.projects);
    const record=nexoRead_(NEXO.names.projects).find(x=>String(x.id)===String(input.id));
    if(!record||nexoTrue_(record.arquivado))throw new Error('Projeto não encontrado.');
    const wanted=nexoTrue_(input.favorito);
    if(nexoTrue_(record.favorito)===wanted)return {ok:true,id:record.id,alreadyApplied:true};
    sheet.getRange(record.row,headers.indexOf('favorito')+1).setValue(wanted);
    sheet.getRange(record.row,headers.indexOf('atualizado_em')+1).setValue(nexoRevision_(record.atualizado_em));
    return {ok:true,id:record.id,favorito:wanted};
  });
}
function removeProject(id){
  return nexoLock_(()=>{
    const row=nexoRead_(NEXO.names.projects).find(p=>String(p.id)===String(id));
    if(!row||nexoTrue_(row.arquivado))return {ok:true,alreadyDeleted:true};
    if(nexoRead_(NEXO.names.tasks).some(t=>String(t.projeto_id)===String(id)&&nexoActive_(t)))throw new Error('Mova as tarefas vinculadas antes de excluir este projeto.');
    if(nexoExtraRead_('ListasEspeciais').some(x=>String(x.projeto_id)===String(id)&&nexoActive_(x)))throw new Error('Mova ou desvincule as listas antes de excluir este projeto.');
    nexoWrite_(NEXO.names.projects,{id:row.id,arquivado:true,atualizado_em:new Date().toISOString()});
    return {ok:true,restorable:true};
  });
}
function restoreProject(id){
  return nexoLock_(()=>{
    const row=nexoRead_(NEXO.names.projects).find(p=>String(p.id)===String(id));
    if(!row)throw new Error('Projeto não encontrado.');
    if(!nexoTrue_(row.arquivado))return {ok:true};
    nexoWrite_(NEXO.names.projects,{id:row.id,arquivado:false,atualizado_em:new Date().toISOString()});
    return {ok:true};
  });
}
function nexoPriority_(value) { const n=Number(value);return [1,2,3,4].includes(n)?n:4; }
function upsertTask(input){
  if(!input||typeof input!=='object')throw new Error('Dados da tarefa inválidos.');
  const title=nexoSafe_(input.titulo,200);if(!title)throw new Error('Informe o título da tarefa.');
  const status=['pendente','em_andamento','concluida'].includes(input.status)?input.status:'pendente';
  const url=String(input.link_referencia||'').trim();
  if(url&&!/^https:\/\//i.test(url))throw new Error('O link deve começar com https://');
  const estimate=Number(input.estimativa_minutos||0);
  if(!Number.isFinite(estimate)||estimate<0||estimate>10080)throw new Error('Estimativa inválida.');
  const prazo=nexoDate_(input.prazo),meuDia=nexoDate_(input.meu_dia_data);
  const hora=input.hora===undefined?undefined:nexoHour_(input.hora),repeticao=input.repeticao===undefined?undefined:nexoRepeat_(input.repeticao),lembrete=input.lembrete===undefined?undefined:nexoReminder_(input.lembrete);
  const checklist=input.checklist_novos===undefined?[]:input.checklist_novos;
  if(!Array.isArray(checklist)||checklist.length>50)throw new Error('Checklist inválida: máximo de 50 itens.');
  const normalized=checklist.map((x,i)=>({
    id:nexoSafe_(x?.id,80),titulo:nexoSafe_(x?.titulo,200),ordem:i
  }));
  if(normalized.some(x=>!x.id||!x.titulo)||new Set(normalized.map(x=>x.id)).size!==normalized.length)throw new Error('Itens iniciais repetidos ou inválidos.');
  return nexoLock_(()=>{
    const id=nexoSafe_(input.id,80)||Utilities.getUuid();
    const old=nexoRead_(NEXO.names.tasks).find(t=>String(t.id)===String(id));
    if(old?.excluido_em)throw new Error('Tarefa na lixeira. Restaure antes de editar.');
    if(old&&status==='concluida'&&old.status!=='concluida'){
      nexoProjectEnsure_();
      const blocked=nexoExtraRead_('DependenciasTarefa').filter(x=>nexoActive_(x)&&String(x.tarefa_id)===String(id)).map(x=>nexoRead_(NEXO.names.tasks).find(t=>String(t.id)===String(x.depende_de_id))).filter(t=>t&&nexoActive_(t)&&t.status!=='concluida');
      if(blocked.length)throw nexoReject_('Conclua primeiro as tarefas das quais esta depende: '+blocked.map(x=>x.titulo).join(', '));
    }
    const pid=nexoSafe_(input.projeto_id,80);
    if(pid&&!nexoRead_(NEXO.names.projects).some(p=>String(p.id)===pid&&nexoActive_(p)))throw new Error('Projeto inexistente ou arquivado.');
    if(old&&String(old.projeto_id||'')!==String(pid||'')){
      nexoProjectEnsure_();
      const linked=nexoExtraRead_('DependenciasTarefa').some(x=>nexoActive_(x)&&(String(x.tarefa_id)===id||String(x.depende_de_id)===id))||nexoExtraRead_('ReferenciasProjeto').some(x=>nexoActive_(x)&&String(x.tarefa_id)===id);
      if(linked)throw new Error('Remova as dependências e referências vinculadas antes de mover esta tarefa para outro projeto.');
    }
    const steps=nexoRead_(NEXO.names.steps),ids=new Set(steps.map(s=>String(s.id)));
    for(const item of normalized){
      const previous=steps.find(s=>String(s.id)===item.id);
      if(previous&&String(previous.tarefa_id)!==id)throw new Error('Item pertence a outra tarefa.');
    }
    const toInsert=normalized.filter(s=>!ids.has(s.id));
    if(old&&input.intent_create===true)return {ok:true,id,alreadyApplied:true};
    const now=nexoRevision_(old?.atualizado_em);
    const completed=status==='concluida'?(old?.status==='concluida'&&old.concluido_em?old.concluido_em:now):'';
    const original=old?{...old}:null;
    const values={
      id,projeto_id:pid,titulo:title,descricao:nexoSafe_(input.descricao,3000),
      status,importante:nexoTrue_(input.importante),meu_dia_data:meuDia,
      prazo,ordem:Number(input.ordem)||0,
      criado_em:old?.criado_em||now,atualizado_em:now,concluido_em:completed,
      prioridade:nexoPriority_(input.prioridade),etiquetas:nexoSafe_(input.etiquetas,250),
      estimativa_minutos:Math.round(estimate),
      inicio_planejado:nexoSafe_(input.inicio_planejado,20),
      link_referencia:nexoSafe_(url,500),
      kanban_posicoes:nexoKanbanPositions_(input.kanban_posicoes===undefined?old?.kanban_posicoes:input.kanban_posicoes),
      responsavel:nexoSafe_(input.responsavel===undefined?old?.responsavel:input.responsavel,100),
      excluido_em:'',
      hora:hora===undefined?nexoHour_(old?.hora):hora,
      repeticao:repeticao===undefined?nexoRepeat_(old?.repeticao):repeticao,
      lembrete:lembrete===undefined?nexoReminder_(old?.lembrete):lembrete,
      lembretes_extra:nexoExtras_(input.lembretes_extra??old?.lembretes_extra,lembrete===undefined?old?.lembrete:lembrete)
    };
    if(old){
      const expected=String(input.expected_atualizado_em||'');
      const same=['projeto_id','titulo','descricao','status','importante','meu_dia_data','prazo','ordem','prioridade','etiquetas','estimativa_minutos','inicio_planejado','link_referencia','kanban_posicoes','responsavel','hora','repeticao','lembrete','lembretes_extra']
        .every(key=>String(old[key]??'')===String(values[key]??''));
      if(expected&&String(old.atualizado_em)!==expected){
        if(same&&!toInsert.length)return {ok:true,id,alreadyApplied:true};
        throw nexoReject_('Esta tarefa foi modificada em outro dispositivo. Atualize a página antes de salvar sua edição.');
      }
      if(!expected&&same&&!toInsert.length)return {ok:true,id,alreadyApplied:true};
      if(!expected)throw nexoReject_('Atualize a tarefa para editar: a versão original não foi informada.');
    }
    nexoWrite_(NEXO.names.tasks,values);
    if(old&&status==='concluida'&&old.status!=='concluida'&&values.repeticao){
      const nextId=nexoRepeatSpawn_({...old,...values},now);
      if(nextId)nexoWrite_(NEXO.names.tasks,{id,repeticao_proxima_id:nextId});
    }
    if(!toInsert.length){if(pid)nexoProjectActivity_(pid,id,old?'task_updated':'task_created',title);return {ok:true,id};}
    try{
      const sheet=nexoSheet_(NEXO.names.steps),headers=nexoHeaders_(sheet,NEXO.names.steps);
      const lines=toInsert.map(s=>{
        const row={id:s.id,tarefa_id:id,titulo:s.titulo,concluida:false,ordem:s.ordem,criado_em:now,atualizado_em:now,excluido_em:''};
        return headers.map(k=>row[k]??'');
      });
      sheet.getRange(sheet.getLastRow()+1,1,lines.length,headers.length).setValues(lines);
      if(pid)nexoProjectActivity_(pid,id,old?'task_updated':'task_created',title);
      return {ok:true,id,addedChecklist:toInsert.length};
    }catch(err){
      // Compensa gravação parcial: remove apenas IDs recém-criados e restaura o pai.
      const failures=[];
      try{
        const created=new Set(toInsert.map(x=>x.id));
        const sheet=nexoSheet_(NEXO.names.steps);
        nexoRead_(NEXO.names.steps).filter(s=>created.has(String(s.id))).sort((a,b)=>b.row-a.row).forEach(s=>sheet.deleteRow(s.row));
      }catch(rollbackError){failures.push('subtarefas: '+rollbackError.message);}
      try{
        if(original)nexoWrite_(NEXO.names.tasks,original);
        else{
          const parent=nexoRead_(NEXO.names.tasks).find(t=>String(t.id)===id);
          if(parent)nexoSheet_(NEXO.names.tasks).deleteRow(parent.row);
        }
      }catch(rollbackError){failures.push('tarefa: '+rollbackError.message);}
      throw new Error('Falha ao salvar checklist. '+(failures.length?'Reversão incompleta ('+failures.join('; ')+'). Verifique o diagnóstico.':'Nenhuma alteração parcial foi mantida.')+' Erro: '+(err.message||err));
    }
  });
}
/* Atualiza somente os campos indicados, sem reenviar título/descrição antigos. */
function patchTask(input){
 if(!input||typeof input!=='object'||!input.id||!input.changes||typeof input.changes!=='object'||Array.isArray(input.changes))
  throw new Error('Atualização parcial inválida.');
 const allowed=new Set(['status','prioridade','importante','meu_dia_data','prazo','kanban_posicoes','projeto_id','responsavel']);
 const keys=Object.keys(input.changes);
 if(!keys.length||keys.some(key=>!allowed.has(key)))throw new Error('Campo de tarefa não autorizado nesta operação.');
 const changes={};
 keys.forEach(key=>{
  const value=input.changes[key];
  if(key==='status'){
   if(!['pendente','em_andamento','concluida'].includes(value))throw new Error('Situação de tarefa inválida.');
   changes.status=value;
  }else if(key==='prioridade'){
   if(![1,2,3,4].includes(Number(value)))throw new Error('Prioridade inválida.');
   changes.prioridade=Number(value);
  }else if(key==='importante')changes.importante=nexoTrue_(value);
  else if(key==='prazo'||key==='meu_dia_data')changes[key]=nexoDate_(value);
  else if(key==='kanban_posicoes')changes.kanban_posicoes=nexoKanbanPositions_(value);
  else if(key==='projeto_id')changes.projeto_id=nexoSafe_(value,80);
  else if(key==='responsavel')changes.responsavel=nexoSafe_(value,100);
 });
 return nexoLock_(()=>{
  const record=nexoRead_(NEXO.names.tasks).find(x=>String(x.id)===String(input.id));
  if(!record||!nexoActive_(record))throw new Error('Tarefa não encontrada ou excluída.');
  if(Object.prototype.hasOwnProperty.call(changes,'projeto_id')&&changes.projeto_id&&!nexoRead_(NEXO.names.projects).some(p=>String(p.id)===changes.projeto_id&&nexoActive_(p)))
   throw new Error('Projeto vinculado inexistente ou arquivado.');
  if(Object.prototype.hasOwnProperty.call(changes,'projeto_id')&&String(changes.projeto_id||'')!==String(record.projeto_id||'')){
   nexoProjectEnsure_();
   const linked=nexoExtraRead_('DependenciasTarefa').some(x=>nexoActive_(x)&&(String(x.tarefa_id)===String(record.id)||String(x.depende_de_id)===String(record.id)))||nexoExtraRead_('ReferenciasProjeto').some(x=>nexoActive_(x)&&String(x.tarefa_id)===String(record.id));
   if(linked)throw new Error('Remova as dependências e referências vinculadas antes de mover esta tarefa para outro projeto.');
  }
  if(changes.status==='concluida'){
   nexoProjectEnsure_();
   const blocked=nexoExtraRead_('DependenciasTarefa').filter(x=>nexoActive_(x)&&String(x.tarefa_id)===String(record.id)).map(x=>nexoRead_(NEXO.names.tasks).find(t=>String(t.id)===String(x.depende_de_id))).filter(t=>t&&nexoActive_(t)&&t.status!=='concluida');
   if(blocked.length)throw nexoReject_('Conclua primeiro as tarefas das quais esta depende: '+blocked.map(x=>x.titulo).join(', '));
  }
  const update={id:record.id,...changes};
  if(changes.status!==undefined){
   update.concluido_em=changes.status==='concluida'?(record.status==='concluida'&&record.concluido_em?record.concluido_em:new Date().toISOString()):'';
  }
  const unchanged=Object.keys(update).every(key=>key==='id'||String(record[key]??'')===String(update[key]??''));
  if(unchanged)return {ok:true,id:record.id,alreadyApplied:true};
  update.atualizado_em=nexoRevision_(record.atualizado_em);
  if(changes.status==='concluida'&&record.status!=='concluida'&&nexoRepeat_(record.repeticao)){
   const nextId=nexoRepeatSpawn_(record,update.atualizado_em);
   if(nextId){update.repeticao_proxima_id=nextId;}
  }
  nexoWrite_(NEXO.names.tasks,update);
  if(record.projeto_id)nexoProjectActivity_(record.projeto_id,record.id,'task_updated',record.titulo+(changes.responsavel!==undefined?' · responsável: '+(changes.responsavel||'não atribuído'):''));
  return {ok:true,id:record.id};
 });
}
function removeTask(id){
  return nexoLock_(()=>{
    const row=nexoRead_(NEXO.names.tasks).find(t=>String(t.id)===String(id));
    if(!row||row.excluido_em)return {ok:true,alreadyDeleted:true};
    nexoWrite_(NEXO.names.tasks,{id:row.id,excluido_em:new Date().toISOString(),atualizado_em:new Date().toISOString()});
    if(row.projeto_id)nexoProjectActivity_(row.projeto_id,row.id,'task_deleted',row.titulo);
    return {ok:true,restorable:true};
  });
}
function restoreTask(id){
  return nexoLock_(()=>{
    const row=nexoRead_(NEXO.names.tasks).find(t=>String(t.id)===String(id));
    if(!row)throw new Error('Tarefa não encontrada.');
    if(!row.excluido_em)return {ok:true};
    if(row.projeto_id&&!nexoRead_(NEXO.names.projects).some(p=>String(p.id)===String(row.projeto_id)&&nexoActive_(p)))throw new Error('Restaure o projeto vinculado antes de restaurar a tarefa.');
    nexoWrite_(NEXO.names.tasks,{id:row.id,excluido_em:'',atualizado_em:new Date().toISOString()});
    return {ok:true};
  });
}
function upsertStep(input){
  if(!input||typeof input!=='object')throw new Error('Subtarefa inválida.');
  const title=nexoSafe_(input.titulo,200);if(!title)throw new Error('Informe o nome da subtarefa.');
  return nexoLock_(()=>{
    const parent=nexoSafe_(input.tarefa_id,80);
    if(!nexoRead_(NEXO.names.tasks).some(t=>String(t.id)===parent&&nexoActive_(t)))throw new Error('Tarefa principal não encontrada.');
    const id=nexoSafe_(input.id,80)||Utilities.getUuid();
    const old=nexoRead_(NEXO.names.steps).find(s=>String(s.id)===String(id));
    if(old&&old.tarefa_id!==parent)throw new Error('Subtarefa não pertence à tarefa informada.');
    if(old?.excluido_em)throw new Error('Subtarefa excluída; não é possível editá-la.');
    const now=new Date().toISOString();
    nexoWrite_(NEXO.names.steps,{
      id,tarefa_id:parent,titulo:title,concluida:nexoTrue_(input.concluida),
      ordem:Number(input.ordem)||0,criado_em:old?.criado_em||now,atualizado_em:now,excluido_em:''
    });
    return {ok:true,id};
  });
}
function removeStep(input){
  const id=(input&&typeof input==='object')?input.id:input;
  return nexoLock_(()=>{
    const row=nexoRead_(NEXO.names.steps).find(s=>String(s.id)===String(id));
    if(!row||row.excluido_em)return {ok:true,alreadyDeleted:true};
    nexoWrite_(NEXO.names.steps,{id:row.id,excluido_em:new Date().toISOString(),atualizado_em:new Date().toISOString()});
    return {ok:true,restorable:true};
  });
}

function restoreStep(id){
 return nexoLock_(()=>{
  const record=nexoRead_(NEXO.names.steps).find(s=>String(s.id)===String(id));
  if(!record)throw new Error('Subtarefa não encontrada.');
  if(!record.excluido_em)return {ok:true,alreadyRestored:true};
  const parent=nexoRead_(NEXO.names.tasks).find(t=>String(t.id)===String(record.tarefa_id));
  if(!parent||!nexoActive_(parent))throw new Error('Restaure primeiro a tarefa principal desta subtarefa.');
  nexoWrite_(NEXO.names.steps,{id:record.id,excluido_em:'',atualizado_em:new Date().toISOString()});
  return {ok:true,restorable:true};
 });
}
/* Quadro Kanban: configurações salvas por visão; status originais permanecem intactos. */
function nexoKanbanPositions_(raw) {
  let obj={};
  try {obj=typeof raw==='string'&&raw.trim()?JSON.parse(raw):(raw||{});}catch(e){throw new Error('Posições do Kanban inválidas.');}
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw new Error('Posições do Kanban inválidas.');
  const out={};const keys=Object.keys(obj);
  if(keys.length>80)throw new Error('Limite de quadros por tarefa excedido.');
  keys.forEach(k=>{
    if(!/^(global|project:[a-zA-Z0-9_-]{1,80})$/.test(k))throw new Error('Quadro inválido.');
    const v=String(obj[k]||'');
    if(!/^[a-zA-Z0-9_-]{1,80}$/.test(v))throw new Error('Coluna inválida.');
    out[k]=v;
  });
  return JSON.stringify(out);
}
function saveKanbanBoard(input){
  if(!input||typeof input!=='object')throw new Error('Configuração inválida.');
  const id=String(input.id||'');
  if(!/^(global|project:[a-zA-Z0-9_-]{1,80})$/.test(id))throw new Error('Quadro inválido.');
  const cols=input.columns;
  if(!Array.isArray(cols)||cols.length<3||cols.length>12)throw new Error('O Kanban deve ter entre 3 e 12 colunas.');
  const used=new Set();const present=new Set();
  const clean=cols.map((col,index)=>{
    const cid=String(col.id||'');
    const title=nexoSafe_(col.title,40);
    if(!/^[a-zA-Z0-9_-]{1,80}$/.test(cid)||used.has(cid))throw new Error('Identificador de coluna duplicado ou inválido.');
    if(!title)throw new Error('Todas as colunas precisam de nome.');
    const status=String(col.status||'');
    if(!['pendente','em_andamento','concluida'].includes(status))throw new Error('Etapa inválida.');
    const color=String(col.color||'');
    if(!/^#[a-fA-F0-9]{6}$/.test(color))throw new Error('Cor de coluna inválida.');
    used.add(cid);present.add(status);
    return {id:cid,title,color,status};
  });
  if(present.size!==3)throw new Error('Mantenha ao menos uma coluna para cada situação: pendente, em andamento e concluída.');
  return nexoLock_(()=>{
    if(id.startsWith('project:')&&!nexoRead_(NEXO.names.projects).some(p=>p.id===id.slice(8)))throw new Error('Projeto inexistente.');
    nexoExtraWrite_('KanbanQuadros',{id,colunas_json:JSON.stringify(clean),atualizado_em:new Date().toISOString()});
    return {ok:true,id};
  });
}


/* Ordem visual de cartões independente do status e da ordem geral das tarefas. */
function saveKanbanOrder(input){
  if(!input||typeof input!=='object')throw new Error('Ordem do quadro inválida.');
  const id=String(input.id||'');
  if(!/^(global|project:[a-zA-Z0-9_-]{1,80})$/.test(id))throw new Error('Quadro não reconhecido.');
  if(!Array.isArray(input.taskIds)||input.taskIds.length>500)throw new Error('A ordem do Kanban excedeu o limite.');
  const ids=input.taskIds.map(String);
  if(ids.some(x=>!/^[a-zA-Z0-9_-]{1,80}$/.test(x))||new Set(ids).size!==ids.length)throw new Error('A lista contém identificadores inválidos ou repetidos.');
  return nexoLock_(()=>{
    nexoExtraWrite_('KanbanQuadros',{id,ordem_tarefas_json:JSON.stringify(ids),atualizado_em:new Date().toISOString()});
    return {ok:true,id};
  });
}

// V1.3: modelos especializados, sem modificar as abas legadas.
const NEXO_EXTRA_SCHEMAS = Object.freeze({
  ListasEspeciais: ['id','nome','tipo','descricao','criado_em','atualizado_em','excluido_em','projeto_id'],
  ItensEspeciais: ['id','lista_id','nome','quantidade','unidade','preco','marcado','valor_alvo','valor_atual','parcelas_total','parcelas_pagas','vencimento','frequencia_dias','horarios','inicio','fim','ativo','observacoes','criado_em','atualizado_em','excluido_em'],
  RegistrosRotina: ['id','item_id','data','horario','registrado_em'],
  KanbanQuadros: ['id','colunas_json','ordem_tarefas_json','atualizado_em'],
  MarcosProjeto: ['id','projeto_id','titulo','descricao','prazo','status','ordem','criado_em','atualizado_em','concluido_em','excluido_em'],
  DependenciasTarefa: ['id','projeto_id','tarefa_id','depende_de_id','criado_em','excluido_em'],
  ReferenciasProjeto: ['id','projeto_id','tarefa_id','titulo','url','tipo','descricao','criado_em','atualizado_em','excluido_em'],
  AtividadesProjeto: ['id','projeto_id','tarefa_id','tipo','descricao','criado_em'],
  ModelosProjeto: ['id','nome','descricao','cor','marcos_json','tarefas_json','dependencias_json','referencias_json','criado_em','atualizado_em','excluido_em']
});
function nexoExtraSheet_(name,sharedBook,allowMigrate=false){
 if(!Object.prototype.hasOwnProperty.call(NEXO_EXTRA_SCHEMAS,name))throw new Error('Tabela desconhecida.');
 const book=sharedBook||nexoBook_();let sheet=book.getSheetByName(name);
 if(!sheet){
  if(!allowMigrate)throw new Error('A aba '+name+' não existe. Execute ensureDataSchema.');
  sheet=book.insertSheet(name);
  sheet.getRange(1,1,1,NEXO_EXTRA_SCHEMAS[name].length).setValues([NEXO_EXTRA_SCHEMAS[name]]);
  sheet.setFrozenRows(1);
 }
 if(allowMigrate){
  const h=sheet.getRange(1,1,1,Math.max(1,sheet.getLastColumn())).getValues()[0].map(String);
  NEXO_EXTRA_SCHEMAS[name].forEach(k=>{if(!h.includes(k)){h.push(k);sheet.getRange(1,h.length).setValue(k);}});
 }
 return sheet;
}
function nexoExtraRead_(name,book){
 const sheet=nexoExtraSheet_(name,book),data=sheet.getDataRange().getValues();
 if(data.length<2)return [];
 const columns=data[0].map((field,index)=>({field:String(field).trim(),index})).filter(x=>x.field);
 return data.slice(1).map((values,i)=>{
  const row={row:i+2};columns.forEach(({field,index})=>{row[field]=nexoCell_(field,values[index]);});return row;
 }).filter(x=>String(x.id||'').trim());
}
function nexoExtraWrite_(name,item){
 const sheet=nexoExtraSheet_(name,null,true),headers=sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0];
 const previous=nexoExtraRead_(name).find(x=>String(x.id)===String(item.id));
 const line=headers.map(k=>item[k]===undefined?(previous?.[k]??''):item[k]);
 if(previous)sheet.getRange(previous.row,1,1,headers.length).setValues([line]);else sheet.appendRow(line);
}
function nexoExtraDelete_(name,id){
 const sheet=nexoExtraSheet_(name),row=nexoExtraRead_(name).find(x=>String(x.id)===String(id));
 if(!row)return {ok:true,alreadyDeleted:true};
 sheet.deleteRow(row.row);return {ok:true};
}
function ensureDataSchema(){
 return nexoLock_(()=>{
  const book=nexoBook_();
  Object.keys(NEXO.schema).forEach(name=>nexoHeaders_(nexoSheet_(name),name));
  Object.keys(NEXO_EXTRA_SCHEMAS).forEach(name=>nexoExtraSheet_(name,book,true));
  return {ok:true,tabs:Object.keys({...NEXO.schema,...NEXO_EXTRA_SCHEMAS})};
 });
}
function nexoNum_(n,max=1e9){const v=Number(n||0);if(!Number.isFinite(v)||v<0||v>max)throw new Error('Valor numérico inválido.');return Math.round(v*100)/100;}
function getOrganizador(){
 const book=nexoBook_();
 const listas=nexoExtraRead_('ListasEspeciais',book).filter(nexoActive_).map(({row,...x})=>x);
 const ids=new Set(listas.map(x=>String(x.id)));
 const itens=nexoExtraRead_('ItensEspeciais',book).filter(x=>nexoActive_(x)&&ids.has(String(x.lista_id))).map(({row,...x})=>x);
 const itemIds=new Set(itens.map(x=>String(x.id)));
 const registros=nexoExtraRead_('RegistrosRotina',book).filter(x=>itemIds.has(String(x.item_id))).map(({row,...x})=>x);
 return {listas,itens,registros};
}
function saveListaEspecial(o){
 if(!o||typeof o!=='object')throw new Error('Lista inválida.');
 const nome=nexoSafe_(o.nome,120);if(!nome)throw new Error('Informe o nome da lista.');
 if(!['compras','financas','rotinas'].includes(o.tipo))throw new Error('Tipo de lista inválido.');
 return nexoLock_(()=>{
  const id=nexoSafe_(o.id,80)||Utilities.getUuid(),old=nexoExtraRead_('ListasEspeciais').find(x=>String(x.id)===String(id));
  if(old?.excluido_em)throw new Error('Lista na lixeira: restaure antes de editar.');
  if(old&&old.tipo!==o.tipo)throw new Error('O tipo de uma lista existente não pode mudar.');
  const pid=nexoSafe_(o.projeto_id===undefined?old?.projeto_id:o.projeto_id,80);
  if(pid&&!nexoRead_(NEXO.names.projects).some(p=>String(p.id)===pid&&nexoActive_(p)))throw new Error('Projeto vinculado inexistente ou arquivado.');
  const now=new Date().toISOString();
  nexoExtraWrite_('ListasEspeciais',{id,nome,tipo:o.tipo,descricao:nexoSafe_(o.descricao,500),projeto_id:pid,excluido_em:'',criado_em:old?.criado_em||now,atualizado_em:now});
  return {ok:true,id};
 });
}
function deleteListaEspecial(id){
 return nexoLock_(()=>{
  const list=nexoExtraRead_('ListasEspeciais').find(x=>String(x.id)===String(id));
  if(!list||list.excluido_em)return {ok:true,alreadyDeleted:true};
  if(nexoExtraRead_('ItensEspeciais').some(x=>String(x.lista_id)===String(id)&&nexoActive_(x)))throw new Error('Remova os itens ativos antes de excluir a lista.');
  nexoExtraWrite_('ListasEspeciais',{id:list.id,excluido_em:new Date().toISOString(),atualizado_em:new Date().toISOString()});
  return {ok:true,restorable:true};
 });
}
function restoreListaEspecial(id){
 return nexoLock_(()=>{
  const list=nexoExtraRead_('ListasEspeciais').find(x=>String(x.id)===String(id));
  if(!list)throw new Error('Lista não encontrada.');
  if(!list.excluido_em)return {ok:true};
  if(list.projeto_id&&!nexoRead_(NEXO.names.projects).some(p=>String(p.id)===String(list.projeto_id)&&nexoActive_(p)))throw new Error('Restaure o projeto vinculado antes de restaurar a lista.');
  nexoExtraWrite_('ListasEspeciais',{id:list.id,excluido_em:'',atualizado_em:new Date().toISOString()});
  return {ok:true};
 });
}
function saveItemEspecial(o){if(!o||typeof o!=='object')throw new Error('Item inválido.');const nome=nexoSafe_(o.nome,160);if(!nome)throw new Error('Informe o nome do item.');return nexoLock_(()=>{
 const list=nexoExtraRead_('ListasEspeciais').find(x=>String(x.id)===String(o.lista_id)&&nexoActive_(x));if(!list)throw new Error('Lista não encontrada.');
 const id=nexoSafe_(o.id,80)||Utilities.getUuid(),old=nexoExtraRead_('ItensEspeciais').find(x=>x.id===id);if(old?.excluido_em)throw new Error('Item excluído: restaure antes de editar.');if(old&&old.lista_id!==list.id)throw new Error('Item pertence a outra lista.');
 const now=new Date().toISOString(),quantity=nexoNum_(o.quantidade ?? 1,100000),price=nexoNum_(o.preco,1e8),target=nexoNum_(o.valor_alvo,1e10),current=nexoNum_(o.valor_atual,1e10),installments=nexoNum_(o.parcelas_total,1200),paid=nexoNum_(o.parcelas_pagas,1200),freq=nexoNum_(o.frequencia_dias||1,3650);
 if(!Number.isInteger(installments)||!Number.isInteger(paid))throw new Error('O número de parcelas deve ser inteiro.');
 if(paid>installments)throw new Error('Parcelas pagas não podem ultrapassar o total.');
 if(list.tipo==='compras'&&quantity<=0)throw new Error('A quantidade deve ser maior que zero.');
 if(list.tipo==='financas'&&current>target&&target>0)throw new Error('O valor acumulado não pode ultrapassar a meta.');
 if(!Number.isInteger(freq)||freq<1)throw new Error('A frequência deve ser um número inteiro de dias.');
 const horarios=String(o.horarios||'').split(',').map(x=>x.trim()).filter(Boolean);if(horarios.length>24||horarios.some(x=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(x)))throw new Error('Informe horários no formato 08:00, 20:00.');
 const start=nexoDate_(o.inicio),end=nexoDate_(o.fim);if(start&&end&&end<start)throw new Error('A data final deve ser posterior à inicial.');
 if(list.tipo==='rotinas'&&!horarios.length)throw new Error('Informe pelo menos um horário válido para a rotina.');
 nexoExtraWrite_('ItensEspeciais',{id,lista_id:list.id,nome,quantidade:quantity,unidade:nexoSafe_(o.unidade,20),preco:price,marcado:o.marcado===true,valor_alvo:target,valor_atual:current,parcelas_total:installments,parcelas_pagas:paid,vencimento:nexoDate_(o.vencimento),frequencia_dias:Math.max(1,Math.floor(freq)),horarios:horarios.join(','),inicio:start,fim:end,ativo:nexoTrue_(o.ativo??true),observacoes:nexoSafe_(o.observacoes,500),excluido_em:'',criado_em:old?.criado_em||now,atualizado_em:now});return {ok:true,id};
 });}
function setItemMarked(input){
 if(!input||typeof input!=='object'||!input.id||typeof input.marcado!=='boolean')throw new Error('Informe o item e o estado desejado.');
 return nexoLock_(()=>{
  const item=nexoExtraRead_('ItensEspeciais').find(x=>String(x.id)===String(input.id));
  if(!item||!nexoActive_(item))throw new Error('Item não encontrado ou excluído.');
  const list=nexoExtraRead_('ListasEspeciais').find(x=>String(x.id)===String(item.lista_id)&&nexoActive_(x));
  if(!list||list.tipo!=='compras')throw new Error('O item não pertence a uma lista ativa de compras.');
  if(nexoTrue_(item.marcado)===input.marcado)return {ok:true,id:item.id,alreadyApplied:true};
  nexoExtraWrite_('ItensEspeciais',{id:item.id,marcado:input.marcado,atualizado_em:nexoRevision_(item.atualizado_em)});
  return {ok:true,id:item.id,marcado:input.marcado};
 });
}
function deleteItemEspecial(id){
 return nexoLock_(()=>{
  const item=nexoExtraRead_('ItensEspeciais').find(x=>String(x.id)===String(id));
  if(!item||item.excluido_em)return {ok:true,alreadyDeleted:true};
  nexoExtraWrite_('ItensEspeciais',{id:item.id,excluido_em:new Date().toISOString(),atualizado_em:new Date().toISOString()});
  return {ok:true,restorable:true};
 });
}
function restoreItemEspecial(id){
 return nexoLock_(()=>{
  const item=nexoExtraRead_('ItensEspeciais').find(x=>String(x.id)===String(id));
  if(!item)throw new Error('Item não encontrado.');
  if(!item.excluido_em)return {ok:true};
  if(!nexoExtraRead_('ListasEspeciais').some(l=>String(l.id)===String(item.lista_id)&&nexoActive_(l)))throw new Error('Restaure a lista antes de restaurar o item.');
  nexoExtraWrite_('ItensEspeciais',{id:item.id,excluido_em:'',atualizado_em:new Date().toISOString()});
  return {ok:true};
 });
}
function marcarRotina(o){
 if(!o||typeof o!=='object'||typeof o.marcado!=='boolean')throw new Error('Informe o estado desejado (marcado: true/false).');
 return nexoLock_(()=>{
  const item=nexoExtraRead_('ItensEspeciais').find(x=>String(x.id)===String(o.item_id)&&nexoActive_(x));
  if(!item)throw new Error('Rotina não encontrada.');
  const list=nexoExtraRead_('ListasEspeciais').find(x=>String(x.id)===String(item.lista_id)&&nexoActive_(x));
  if(list?.tipo!=='rotinas')throw new Error('Item não é uma rotina.');
  const date=nexoDate_(o.data),hour=String(o.horario||'');
  if(!date||!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour))throw new Error('Data ou horário inválidos.');
  if(!String(item.horarios||'').split(',').includes(hour))throw new Error('Horário não cadastrado nesta rotina.');
  const start=nexoDate_(item.inicio),end=nexoDate_(item.fim),freq=Number(item.frequencia_dias||1);
  if(start&&date<start)throw new Error('Data anterior ao início da rotina.');
  if(end&&date>end)throw new Error('Data posterior ao término da rotina.');
  if(start&&Number.isInteger(freq)&&freq>0){
   const a=new Date(start+'T12:00:00Z'),b=new Date(date+'T12:00:00Z');
   if(Math.round((b-a)/86400000)%freq!==0)throw new Error('Data incompatível com a recorrência.');
  }
  const old=nexoExtraRead_('RegistrosRotina').find(x=>String(x.item_id)===String(item.id)&&String(x.data)===date&&String(x.horario)===hour);
  if(o.marcado){
   if(old)return {ok:true,marcado:true,alreadyApplied:true};
   nexoExtraWrite_('RegistrosRotina',{id:Utilities.getUuid(),item_id:item.id,data:date,horario:hour,registrado_em:new Date().toISOString()});
   return {ok:true,marcado:true};
  }
  if(old)nexoExtraDelete_('RegistrosRotina',old.id);
  return {ok:true,marcado:false,alreadyApplied:!old};
 });
}


/* Modelos pessoais compartilhados entre celular e computador pelo Apps Script.
   Não altera abas, tarefas ou permissões da planilha. */
const NEXO_TEMPLATE_KEY='nexo.task.templates.v1';
function nexoTaskTemplates_(){
 const raw=PropertiesService.getUserProperties().getProperty(NEXO_TEMPLATE_KEY);
 if(!raw)return [];
 try{const data=JSON.parse(raw);return Array.isArray(data)?data:[];}
 catch(e){throw new Error('Os modelos salvos estão inválidos. Nenhum modelo foi sobrescrito.');}
}
function getTaskTemplates(){
 return nexoTaskTemplates_().map(x=>({...x}));
}
function saveTaskTemplate(input){
 if(!input||typeof input!=='object')throw new Error('Modelo inválido.');
 const nome=nexoSafe_(input.nome,80),titulo=nexoSafe_(input.titulo,180);
 if(!nome||!titulo)throw new Error('Informe o nome do modelo e o título da tarefa.');
 const desc=nexoSafe_(input.descricao,400),tags=nexoSafe_(input.etiquetas,100);
 const prioridade=[1,2,3,4].includes(Number(input.prioridade))?Number(input.prioridade):4;
 const estimativa=Math.max(0,Math.min(10080,Math.floor(Number(input.estimativa_minutos)||0)));
 return nexoLock_(()=>{
  const items=nexoTaskTemplates_(),existing=items.find(x=>String(x.nome).toLocaleLowerCase('pt-BR')===nome.toLocaleLowerCase('pt-BR'));
  if(!existing&&items.length>=10)throw new Error('Limite de 10 modelos atingido. Remova um antes de criar outro.');
  const model={id:existing?.id||Utilities.getUuid(),nome,titulo,descricao:desc,etiquetas:tags,prioridade,estimativa_minutos:estimativa};
  const next=existing?items.map(x=>x.id===existing.id?model:x):[...items,model];
  const raw=JSON.stringify(next);
  if(raw.length>8500)throw new Error('Espaço de modelos atingido. Reduza os textos dos modelos.');
  PropertiesService.getUserProperties().setProperty(NEXO_TEMPLATE_KEY,raw);
  return {ok:true,id:model.id,count:next.length};
 });
}
function deleteTaskTemplate(id){
 if(!id)throw new Error('Identificador de modelo inválido.');
 return nexoLock_(()=>{
  const items=nexoTaskTemplates_();
  const next=items.filter(x=>String(x.id)!==String(id));
  if(next.length===items.length)return {ok:true,alreadyDeleted:true};
  PropertiesService.getUserProperties().setProperty(NEXO_TEMPLATE_KEY,JSON.stringify(next));
  return {ok:true};
 });
}



/* Workspace de projetos 2.4: marcos, dependências, referências, atividade e modelos. */
const NEXO_PROJECT_TABLES=['MarcosProjeto','DependenciasTarefa','ReferenciasProjeto','AtividadesProjeto','ModelosProjeto'];
function nexoProjectEnsure_(){
 const book=nexoBook_();
 nexoHeaders_(nexoSheet_(NEXO.names.tasks),NEXO.names.tasks);
 NEXO_PROJECT_TABLES.forEach(name=>nexoExtraSheet_(name,book,true));
}
function nexoProject_(id){
 const p=nexoRead_(NEXO.names.projects).find(x=>String(x.id)===String(id)&&nexoActive_(x));
 if(!p)throw new Error('Projeto não encontrado ou arquivado.');
 return p;
}
function nexoProjectTask_(id,projectId){
 const t=nexoRead_(NEXO.names.tasks).find(x=>String(x.id)===String(id)&&nexoActive_(x));
 if(!t||String(t.projeto_id)!==String(projectId))throw new Error('Tarefa não pertence a este projeto.');
 return t;
}
function nexoProjectActivity_(projectId,taskId,type,description){
 nexoProjectEnsure_();
 const row={id:Utilities.getUuid(),projeto_id:String(projectId),tarefa_id:String(taskId||''),tipo:nexoSafe_(type,40),descricao:nexoSafe_(description,300),criado_em:new Date().toISOString()};
 nexoExtraWrite_('AtividadesProjeto',row);
 const rows=nexoExtraRead_('AtividadesProjeto').filter(x=>String(x.projeto_id)===String(projectId)).sort((a,b)=>String(b.criado_em).localeCompare(String(a.criado_em)));
 rows.slice(100).forEach(x=>nexoExtraDelete_('AtividadesProjeto',x.id));
}
function getProjectWorkspace(projectId){
 const p=nexoProject_(projectId);nexoProjectEnsure_();
 const tasks=nexoRead_(NEXO.names.tasks).filter(t=>nexoActive_(t)&&String(t.projeto_id)===String(projectId));
 const taskIds=new Set(tasks.map(t=>String(t.id)));
 const milestones=nexoExtraRead_('MarcosProjeto').filter(x=>nexoActive_(x)&&String(x.projeto_id)===String(projectId)).map(({row,...x})=>x).sort((a,b)=>(Number(a.ordem)||0)-(Number(b.ordem)||0)||String(a.prazo||'').localeCompare(String(b.prazo||'')));
 const dependencies=nexoExtraRead_('DependenciasTarefa').filter(x=>nexoActive_(x)&&String(x.projeto_id)===String(projectId)&&taskIds.has(String(x.tarefa_id))&&taskIds.has(String(x.depende_de_id))).map(({row,...x})=>x);
 const references=nexoExtraRead_('ReferenciasProjeto').filter(x=>nexoActive_(x)&&String(x.projeto_id)===String(projectId)&&(!x.tarefa_id||taskIds.has(String(x.tarefa_id)))).map(({row,...x})=>x).sort((a,b)=>String(b.criado_em).localeCompare(String(a.criado_em)));
 const activity=nexoExtraRead_('AtividadesProjeto').filter(x=>!x.excluido_em&&String(x.projeto_id)===String(projectId)).map(({row,...x})=>x).sort((a,b)=>String(b.criado_em).localeCompare(String(a.criado_em))).slice(0,30);
 return {project:{id:p.id,nome:p.nome},milestones,dependencies,references,activity,tasks:tasks.map(t=>({id:t.id,titulo:t.titulo,status:t.status,responsavel:t.responsavel||''}))};
}
function saveProjectMilestone(input){
 if(!input||typeof input!=='object')throw new Error('Marco inválido.');
 const projectId=nexoSafe_(input.projeto_id,80),title=nexoSafe_(input.titulo,160);
 if(!projectId||!title)throw new Error('Informe o projeto e o nome do marco.');
 const prazo=nexoDate_(input.prazo),status=['pendente','em_andamento','concluido'].includes(input.status)?input.status:'pendente';
 return nexoLock_(()=>{
  nexoProject_(projectId);nexoProjectEnsure_();
  const id=nexoSafe_(input.id,80)||Utilities.getUuid();
  const old=nexoExtraRead_('MarcosProjeto').find(x=>String(x.id)===id);
  if(old&&String(old.projeto_id)!==projectId)throw new Error('Marco pertence a outro projeto.');
  if(old?.excluido_em)throw new Error('Marco removido. Crie outro ou restaure pela Lixeira.');
  const now=nexoRevision_(old?.atualizado_em),completed=status==='concluido'?(old?.status==='concluido'&&old.concluido_em?old.concluido_em:now):'';
  nexoExtraWrite_('MarcosProjeto',{id,projeto_id:projectId,titulo:title,descricao:nexoSafe_(input.descricao,600),prazo,status,ordem:Number(input.ordem)||0,criado_em:old?.criado_em||now,atualizado_em:now,concluido_em:completed,excluido_em:''});
  nexoProjectActivity_(projectId,'','milestone_'+(old?'updated':'created'),title);
  return {ok:true,id};
 });
}
function deleteProjectMilestone(id){
 return nexoLock_(()=>{
  nexoProjectEnsure_();const row=nexoExtraRead_('MarcosProjeto').find(x=>String(x.id)===String(id));
  if(!row||row.excluido_em)return {ok:true,alreadyDeleted:true};
  nexoExtraWrite_('MarcosProjeto',{id:row.id,excluido_em:new Date().toISOString(),atualizado_em:new Date().toISOString()});
  nexoProjectActivity_(row.projeto_id,'','milestone_deleted',row.titulo);
  return {ok:true,restorable:true};
 });
}
function saveTaskDependency(input){
 if(!input||typeof input!=='object')throw new Error('Dependência inválida.');
 const projectId=nexoSafe_(input.projeto_id,80),taskId=nexoSafe_(input.tarefa_id,80),dependsOn=nexoSafe_(input.depende_de_id,80);
 if(!projectId||!taskId||!dependsOn||taskId===dependsOn)throw new Error('Selecione duas tarefas diferentes.');
 return nexoLock_(()=>{
  nexoProject_(projectId);nexoProjectEnsure_();
  const tasks=nexoRead_(NEXO.names.tasks).filter(t=>nexoActive_(t)&&String(t.projeto_id)===projectId);
  if(!tasks.some(t=>String(t.id)===taskId)||!tasks.some(t=>String(t.id)===dependsOn))throw new Error('As duas tarefas precisam pertencer ao mesmo projeto.');
  const edges=nexoExtraRead_('DependenciasTarefa').filter(x=>nexoActive_(x)&&String(x.projeto_id)===projectId);
  if(edges.some(x=>String(x.tarefa_id)===taskId&&String(x.depende_de_id)===dependsOn))return {ok:true,alreadyApplied:true};
  const graph=new Map();
  edges.forEach(x=>{const a=String(x.tarefa_id);if(!graph.has(a))graph.set(a,[]);graph.get(a).push(String(x.depende_de_id));});
  const stack=[dependsOn],visited=new Set();
  while(stack.length){const current=stack.pop();if(current===taskId)throw new Error('Esta dependência criaria um ciclo. Escolha outra tarefa.');if(visited.has(current))continue;visited.add(current);(graph.get(current)||[]).forEach(x=>stack.push(x));}
  const id=Utilities.getUuid();
  nexoExtraWrite_('DependenciasTarefa',{id,projeto_id:projectId,tarefa_id:taskId,depende_de_id:dependsOn,criado_em:new Date().toISOString(),excluido_em:''});
  nexoProjectActivity_(projectId,taskId,'dependency_added',nexoProjectTask_(taskId,projectId).titulo+' depende de '+nexoProjectTask_(dependsOn,projectId).titulo);
  return {ok:true,id};
 });
}
function deleteTaskDependency(id){
 return nexoLock_(()=>{
  nexoProjectEnsure_();const row=nexoExtraRead_('DependenciasTarefa').find(x=>String(x.id)===String(id));
  if(!row||row.excluido_em)return {ok:true,alreadyDeleted:true};
  nexoExtraWrite_('DependenciasTarefa',{id:row.id,excluido_em:new Date().toISOString()});
  nexoProjectActivity_(row.projeto_id,row.tarefa_id,'dependency_removed','Dependência removida');
  return {ok:true};
 });
}
function saveProjectReference(input){
 if(!input||typeof input!=='object')throw new Error('Referência inválida.');
 const projectId=nexoSafe_(input.projeto_id,80),title=nexoSafe_(input.titulo,140),url=String(input.url||'').trim();
 if(!projectId||!title||!/^https:\/\/\S+$/i.test(url))throw new Error('Informe o título e um link HTTPS válido.');
 return nexoLock_(()=>{
  nexoProject_(projectId);nexoProjectEnsure_();
  const taskId=nexoSafe_(input.tarefa_id,80);
  if(taskId)nexoProjectTask_(taskId,projectId);
  const id=nexoSafe_(input.id,80)||Utilities.getUuid(),old=nexoExtraRead_('ReferenciasProjeto').find(x=>String(x.id)===id);
  if(old&&String(old.projeto_id)!==projectId)throw new Error('Referência pertence a outro projeto.');
  const now=nexoRevision_(old?.atualizado_em);
  nexoExtraWrite_('ReferenciasProjeto',{id,projeto_id:projectId,tarefa_id:taskId,titulo:title,url:nexoSafe_(url,1000),tipo:['drive','github','documento','outro'].includes(input.tipo)?input.tipo:'outro',descricao:nexoSafe_(input.descricao,400),criado_em:old?.criado_em||now,atualizado_em:now,excluido_em:''});
  nexoProjectActivity_(projectId,taskId,'reference_'+(old?'updated':'added'),title);
  return {ok:true,id};
 });
}
function deleteProjectReference(id){
 return nexoLock_(()=>{
  nexoProjectEnsure_();const row=nexoExtraRead_('ReferenciasProjeto').find(x=>String(x.id)===String(id));
  if(!row||row.excluido_em)return {ok:true,alreadyDeleted:true};
  nexoExtraWrite_('ReferenciasProjeto',{id:row.id,excluido_em:new Date().toISOString(),atualizado_em:new Date().toISOString()});
  nexoProjectActivity_(row.projeto_id,row.tarefa_id,'reference_removed',row.titulo);
  return {ok:true};
 });
}
function getProjectTemplates(){
 nexoProjectEnsure_();
 return nexoExtraRead_('ModelosProjeto').filter(nexoActive_).map(({row,...x})=>x).sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR'));
}
function saveProjectTemplate(input){
 if(!input||typeof input!=='object')throw new Error('Modelo de projeto inválido.');
 const projectId=nexoSafe_(input.projeto_id,80),nome=nexoSafe_(input.nome,80);
 if(!projectId||!nome)throw new Error('Informe o projeto de origem e o nome do modelo.');
 return nexoLock_(()=>{
  const p=nexoProject_(projectId);nexoProjectEnsure_();
  const sourceTasks=nexoRead_(NEXO.names.tasks).filter(t=>nexoActive_(t)&&String(t.projeto_id)===projectId&&!['concluida'].includes(t.status)).slice(0,50);
  const tasks=sourceTasks.map(t=>({titulo:t.titulo,descricao:t.descricao||'',prioridade:nexoPriority_(t.prioridade),estimativa_minutos:Number(t.estimativa_minutos)||0}));
  const taskIndex=new Map(sourceTasks.map((t,i)=>[String(t.id),i]));
  const milestones=nexoExtraRead_('MarcosProjeto').filter(x=>nexoActive_(x)&&String(x.projeto_id)===projectId).slice(0,30).map(x=>({titulo:x.titulo,descricao:x.descricao||'',prazo:x.prazo||'',ordem:Number(x.ordem)||0}));
  const dependencies=nexoExtraRead_('DependenciasTarefa').filter(x=>nexoActive_(x)&&String(x.projeto_id)===projectId&&taskIndex.has(String(x.tarefa_id))&&taskIndex.has(String(x.depende_de_id))).map(x=>({tarefa_index:taskIndex.get(String(x.tarefa_id)),depende_index:taskIndex.get(String(x.depende_de_id))}));
  const references=nexoExtraRead_('ReferenciasProjeto').filter(x=>nexoActive_(x)&&String(x.projeto_id)===projectId).slice(0,30).map(x=>({titulo:x.titulo,url:x.url,tipo:x.tipo,descricao:x.descricao||'',tarefa_index:taskIndex.has(String(x.tarefa_id))?taskIndex.get(String(x.tarefa_id)):-1}));
  const items=nexoExtraRead_('ModelosProjeto').filter(nexoActive_);
  const old=items.find(x=>String(x.nome).toLocaleLowerCase('pt-BR')===nome.toLocaleLowerCase('pt-BR'));
  if(!old&&items.length>=20)throw new Error('Limite de 20 modelos de projeto atingido.');
  const now=nexoRevision_(old?.atualizado_em),id=old?.id||Utilities.getUuid();
  nexoExtraWrite_('ModelosProjeto',{id,nome,descricao:nexoSafe_(input.descricao===undefined?p.descricao:input.descricao,1000),cor:p.cor||'#3676cf',marcos_json:JSON.stringify(milestones),tarefas_json:JSON.stringify(tasks),dependencias_json:JSON.stringify(dependencies),referencias_json:JSON.stringify(references),criado_em:old?.criado_em||now,atualizado_em:now,excluido_em:''});
  return {ok:true,id,count:items.length+(old?0:1)};
 });
}
function deleteProjectTemplate(id){
 return nexoLock_(()=>{
  nexoProjectEnsure_();const row=nexoExtraRead_('ModelosProjeto').find(x=>String(x.id)===String(id));
  if(!row||row.excluido_em)return {ok:true,alreadyDeleted:true};
  nexoExtraWrite_('ModelosProjeto',{id:row.id,excluido_em:new Date().toISOString(),atualizado_em:new Date().toISOString()});
  return {ok:true};
 });
}
function createProjectFromTemplate(input){
 if(!input||typeof input!=='object'||!input.template_id)throw new Error('Selecione um modelo.');
 const templateId=nexoSafe_(input.template_id,80),nome=nexoSafe_(input.nome,120);
 if(!nome)throw new Error('Informe o nome do novo projeto.');
 nexoProjectEnsure_();
 const template=nexoExtraRead_('ModelosProjeto').find(x=>String(x.id)===templateId&&nexoActive_(x));
 if(!template)throw new Error('Modelo não encontrado.');
 let tasks=[],milestones=[],dependencies=[],references=[];
 try{
  tasks=JSON.parse(template.tarefas_json||'[]');milestones=JSON.parse(template.marcos_json||'[]');
  dependencies=JSON.parse(template.dependencias_json||'[]');references=JSON.parse(template.referencias_json||'[]');
 }catch(e){throw new Error('Modelo corrompido. Nenhum projeto foi criado.');}
 if(!Array.isArray(tasks)||!Array.isArray(milestones)||!Array.isArray(dependencies)||!Array.isArray(references)||tasks.length>50||milestones.length>30||dependencies.length>200||references.length>30)throw new Error('Estrutura do modelo inválida.');
 let project=null;const createdTasks=[],createdMilestones=[],createdDependencies=[],createdReferences=[];
 try{
  project=upsertProject({nome,descricao:template.descricao||'',cor:template.cor||'#3676cf'});
  for(const t of tasks){const r=upsertTask({titulo:t.titulo,descricao:t.descricao||'',prioridade:nexoPriority_(t.prioridade),estimativa_minutos:t.estimativa_minutos||0,status:'pendente',projeto_id:project.id});createdTasks.push(r.id);}
  for(const m of milestones){const r=saveProjectMilestone({projeto_id:project.id,titulo:m.titulo,descricao:m.descricao||'',prazo:m.prazo||'',ordem:m.ordem||0,status:'pendente'});createdMilestones.push(r.id);}
  dependencies.forEach(edge=>{
   if(!Number.isInteger(edge.tarefa_index)||!Number.isInteger(edge.depende_index)||!createdTasks[edge.tarefa_index]||!createdTasks[edge.depende_index])throw new Error('Dependência inválida no modelo.');
  });
  for(const edge of dependencies){const r=saveTaskDependency({projeto_id:project.id,tarefa_id:createdTasks[edge.tarefa_index],depende_de_id:createdTasks[edge.depende_index]});if(r.id)createdDependencies.push(r.id);}
  for(const ref of references){
   const taskId=Number.isInteger(ref.tarefa_index)&&createdTasks[ref.tarefa_index]?createdTasks[ref.tarefa_index]:'';
   const r=saveProjectReference({projeto_id:project.id,tarefa_id:taskId,titulo:ref.titulo,url:ref.url,tipo:ref.tipo,descricao:ref.descricao||''});
   createdReferences.push(r.id);
  }
  nexoProjectActivity_(project.id,'','project_created_from_template',template.nome);
  return {ok:true,id:project.id,taskCount:createdTasks.length,milestoneCount:createdMilestones.length,dependencyCount:createdDependencies.length,referenceCount:createdReferences.length};
 }catch(error){
  const rollback=[];
  createdReferences.forEach(id=>{try{deleteProjectReference(id);}catch(e){rollback.push(e.message);}});
  createdDependencies.forEach(id=>{try{deleteTaskDependency(id);}catch(e){rollback.push(e.message);}});
  createdMilestones.forEach(id=>{try{deleteProjectMilestone(id);}catch(e){rollback.push(e.message);}});
  createdTasks.forEach(id=>{try{removeTask(id);}catch(e){rollback.push(e.message);}});
  if(project)try{removeProject(project.id);}catch(e){rollback.push(e.message);}
  throw new Error('Não foi possível concluir a criação a partir do modelo. '+(rollback.length?'Reversão parcial: '+rollback.join('; '):'As alterações parciais foram revertidas.')+' Motivo: '+(error.message||error));
 }
}

/* Sessões de foco pessoais: sincronizadas entre celular e computador pelo Apps Script.
   O histórico usa UserProperties, sem criar abas nem alterar tarefas ou a planilha. */
const NEXO_FOCUS_DAILY_KEY='nexo.focus.daily.v1';
const NEXO_FOCUS_ACTIVE_KEY='nexo.focus.active.v1';
const NEXO_FOCUS_RETENTION_DAYS=180;
const NEXO_FOCUS_MAX_SESSION_MS=12*60*60*1000;
function nexoFocusDate_(timestamp){
 return Utilities.formatDate(new Date(timestamp),'America/Sao_Paulo','yyyy-MM-dd');
}
function nexoFocusDaily_(){
 const raw=PropertiesService.getUserProperties().getProperty(NEXO_FOCUS_DAILY_KEY);
 if(!raw)return {};
 let data;
 try{data=JSON.parse(raw);}catch(e){throw new Error('O histórico de foco está inválido. Nenhum registro foi sobrescrito.');}
 if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('O histórico de foco está inválido. Nenhum registro foi sobrescrito.');
 const result={};
 Object.keys(data).forEach(date=>{
  const seconds=Number(data[date]);
  if(/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(seconds)&&seconds>=0)result[date]=Math.floor(seconds);
 });
 return result;
}
function nexoFocusActive_(){
 const raw=PropertiesService.getUserProperties().getProperty(NEXO_FOCUS_ACTIVE_KEY);
 if(!raw)return null;
 try{
  const active=JSON.parse(raw);
  if(!active||!active.id||!Number.isFinite(Number(active.started_at_ms)))throw new Error('invalid');
  return active;
 }catch(e){throw new Error('A sessão de foco ativa está inválida. Nenhum registro foi sobrescrito.');}
}
function getFocusSummary(){
 const now=Date.now(),daily=nexoFocusDaily_(),today=nexoFocusDate_(now),active=nexoFocusActive_();
 const days=[];
 for(let i=6;i>=0;i--){
  const date=nexoFocusDate_(now-i*86400000);
  days.push({date,seconds:Number(daily[date]||0)});
 }
 const activeSeconds=active?Math.max(0,Math.min(NEXO_FOCUS_MAX_SESSION_MS,now-Number(active.started_at_ms)))/1000:0;
 return {
  days,
  total_seconds:days.reduce((sum,item)=>sum+item.seconds,0),
  today,
  active:active?{id:String(active.id),started_at:String(active.started_at||''),elapsed_seconds:Math.floor(activeSeconds)}:null
 };
}
function startFocusSession(){
 return nexoLock_(()=>{
  const props=PropertiesService.getUserProperties(),existing=nexoFocusActive_();
  if(existing)return {ok:true,alreadyActive:true,active:{id:String(existing.id),started_at:String(existing.started_at||'')}};
  const now=Date.now(),active={id:Utilities.getUuid(),started_at:new Date(now).toISOString(),started_at_ms:now};
  props.setProperty(NEXO_FOCUS_ACTIVE_KEY,JSON.stringify(active));
  return {ok:true,active:{id:active.id,started_at:active.started_at}};
 });
}
function stopFocusSession(input){
 return nexoLock_(()=>{
  const props=PropertiesService.getUserProperties(),active=nexoFocusActive_();
  if(!active)return {ok:true,alreadyStopped:true,elapsed_seconds:0};
  if(input&&input.id&&String(input.id)!==String(active.id))throw new Error('A sessão mudou em outro dispositivo. Atualize o painel de foco.');
  const started=Number(active.started_at_ms),now=Date.now();
  if(!Number.isFinite(started)||started>now+60000)throw new Error('Horário da sessão de foco inválido.');
  const end=Math.min(now,started+NEXO_FOCUS_MAX_SESSION_MS),elapsed=Math.max(0,Math.floor((end-started)/1000));
  const daily=nexoFocusDaily_();
  for(let cursor=started;cursor<end;){
   const next=Math.min(end,Math.floor(cursor/60000)*60000+60000);
   const date=nexoFocusDate_(cursor);
   daily[date]=(Number(daily[date])||0)+Math.max(0,Math.floor((next-cursor)/1000));
   cursor=next;
  }
  const cutoff=now-NEXO_FOCUS_RETENTION_DAYS*86400000;
  Object.keys(daily).forEach(date=>{
   const stamp=Date.parse(date+'T12:00:00-03:00');
   if(!Number.isFinite(stamp)||stamp<cutoff)delete daily[date];
  });
  const serialized=JSON.stringify(daily);
  if(serialized.length>8500)throw new Error('O histórico de foco atingiu o limite seguro de armazenamento.');
  props.setProperty(NEXO_FOCUS_DAILY_KEY,serialized);
  props.deleteProperty(NEXO_FOCUS_ACTIVE_KEY);
  return {ok:true,elapsed_seconds:elapsed,active:null};
 });
}

/* ================================================================
   3.2 · Lembretes por e-mail
   Um gatilho de tempo por usuário (a cada 15 min) envia um e-mail para a
   própria conta quando chega o horário do lembrete. lembrete_enviado guarda a
   ocorrência já avisada (data, hora e antecedência), então o mesmo aviso não
   sai duas vezes; mudar data, hora ou lembrete gera um aviso novo.
   ================================================================ */
const NEXO_REMINDER_EMAIL_KEY='nexo.reminders.email.v1';
const NEXO_REMINDER_HANDLER='nexoReminderTick';
const NEXO_REMINDER_WINDOW_MS=3*60*60*1000;
function nexoReminderTriggers_(){return ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()===NEXO_REMINDER_HANDLER);}
function getReminderSettings(){
 const session=nexoSession_();
 return {email:session.props.getProperty(NEXO_REMINDER_EMAIL_KEY)==='1',scheduled:nexoReminderTriggers_().length>0};
}
function setReminderSettings(input){
 const session=nexoSession_();
 if(!input||typeof input.email!=='boolean')throw new Error('Configuração de lembrete inválida.');
 const lock=LockService.getUserLock();lock.waitLock(10000);
 try{
  const triggers=nexoReminderTriggers_();
  if(input.email){
   if(!triggers.length)ScriptApp.newTrigger(NEXO_REMINDER_HANDLER).timeBased().everyMinutes(15).create();
   session.props.setProperty(NEXO_REMINDER_EMAIL_KEY,'1');
  }else{
   triggers.forEach(t=>ScriptApp.deleteTrigger(t));
   session.props.deleteProperty(NEXO_REMINDER_EMAIL_KEY);
  }
 }finally{lock.releaseLock();}
 return getReminderSettings();
}
function nexoReminderDue_(task){
 if(!nexoActive_(task)||task.status==='concluida')return null;
 const prazo=String(task.prazo||''),hora=String(task.hora||'').replace(/^'/,''),lembrete=String(task.lembrete??'').trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(prazo)||!/^\d{2}:\d{2}$/.test(hora)||!NEXO_REMINDER_OPTIONS.includes(lembrete))return null;
 const start=Utilities.parseDate(prazo+' '+hora,'America/Sao_Paulo','yyyy-MM-dd HH:mm');
 return {at:new Date(start.getTime()-Number(lembrete)*60000),start,key:prazo+'T'+hora+'/'+lembrete};
}
function nexoReminderMail_(to,task,due){
 const when=Utilities.formatDate(due.start,'America/Sao_Paulo',"dd/MM 'às' HH:mm");
 const minutes=Number(task.lembrete);
 const lead=minutes?'Sua tarefa começa em '+(minutes===60?'1 hora':minutes+' minutos')+'.':'Está na hora da sua tarefa.';
 const url=ScriptApp.getService().getUrl()||'';
 const safe=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const html='<div style="font-family:Inter,Arial,sans-serif;color:#202124;max-width:520px">'
  +'<p style="font-size:15px">'+safe(lead)+'</p>'
  +'<div style="border:1px solid #e5e7eb;border-left:4px solid #2468bf;border-radius:10px;padding:14px 16px;background:#f8fafc;font-size:15px">'+safe(task.titulo)+'<div style="color:#5f6368;font-size:13px;margin-top:4px">'+safe(when)+'</div></div>'
  +(url?'<p><a href="'+safe(url)+'" style="display:inline-block;background:#2468bf;color:#fff;border-radius:8px;padding:10px 16px;font-size:14px;font-weight:600;text-decoration:none">Abrir no Nexo Tasks</a></p>':'')
  +'<p style="font-size:12px;color:#5f6368">Você recebe este e-mail porque ativou lembretes por e-mail no Nexo Tasks. Para desligar: Mais › Lembretes.</p></div>';
 MailApp.sendEmail({to,subject:'Lembrete: '+String(task.titulo||'').slice(0,120)+' '+Utilities.formatDate(due.start,'America/Sao_Paulo','HH:mm'),body:lead+'\n\n'+task.titulo+'\n'+when+(url?'\n\n'+url:''),htmlBody:html,name:'Nexo Tasks'});
}
function nexoReminderBook_(){
 const email=String(Session.getEffectiveUser().getEmail()||'').trim().toLowerCase();
 if(!email)return null;
 if(email===NEXO_LEGACY_OWNER)return SpreadsheetApp.openById(NEXO.spreadsheetId);
 const props=PropertiesService.getUserProperties(),id=props.getProperty(NEXO_WORKSPACE_BOOK);
 if(!id||props.getProperty(NEXO_WORKSPACE_READY)!=='1'||id===NEXO.spreadsheetId)return null;
 return SpreadsheetApp.openById(id);
}
/* Chamado pelo gatilho de tempo. Também pode ser chamado pela página; só processa a conta de quem roda. */
function nexoReminderTick(){
 const props=PropertiesService.getUserProperties();
 if(props.getProperty(NEXO_REMINDER_EMAIL_KEY)!=='1')return {sent:0,disabled:true};
 const to=String(Session.getEffectiveUser().getEmail()||'').trim();
 const book=nexoReminderBook_();if(!to||!book)return {sent:0};
 const lock=LockService.getUserLock();if(!lock.tryLock(5000))return {sent:0,busy:true};
 try{
  const sheet=book.getSheetByName(NEXO.names.tasks);if(!sheet)return {sent:0};
  const headers=nexoHeaders_(sheet,NEXO.names.tasks),col=headers.indexOf('lembrete_enviado')+1;
  const now=Date.now();let sent=0;
  for(const task of nexoRead_(NEXO.names.tasks,book)){
   const due=nexoReminderDue_(task);
   if(!due||String(task.lembrete_enviado||'')===due.key)continue;
   const at=due.at.getTime();if(at>now||now-at>NEXO_REMINDER_WINDOW_MS)continue;
   if(MailApp.getRemainingDailyQuota()<1)break;
   nexoReminderMail_(to,task,due);
   sheet.getRange(task.row,col).setValue(due.key);sent++;
  }
  return {sent};
 }finally{lock.releaseLock();}
}
function sendReminderTest(){
 nexoSession_();
 const to=String(Session.getActiveUser().getEmail()||'').trim();
 if(!to)throw new Error('Não foi possível identificar sua conta Google.');
 const start=new Date(Date.now()+15*60000);
 nexoReminderMail_(to,{titulo:'Teste de lembrete do Nexo Tasks',lembrete:'15'},{start});
 return {ok:true};
}
