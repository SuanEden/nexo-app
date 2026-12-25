/* Roda as regras do Code.gs no navegador: carrega a planilha, executa a função e envia só o que mudou.
   Se a função falhar, nada é enviado. */
(function(global){
'use strict';
const API='https://sheets.googleapis.com/v4/spreadsheets/';
const ZONE='America/Sao_Paulo';
const DAY=['prazo','meu_dia_data','vencimento','inicio','fim','data'];
/* Métodos que dependem de dados guardados só no Apps Script. */
/* Os modelos de tarefa ficam numa aba própria, para não dependerem do aparelho. */
const TEMPLATES='ModelosTarefaApp';
const ELSEWHERE=/^(setReminderSettings|sendReminderTest|startFocusSession|stopFocusSession|createWorkspace)$/;
const READ=/^(get)/;

const parts=(date,zone)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
function formatDate(date,zone,pattern){
 const p=parts(date,zone||ZONE);
 return pattern.replace(/yyyy|MM|dd|HH|mm|ss|'([^']*)'/g,(token,text)=>text!==undefined?text:({yyyy:p.year,MM:p.month,dd:p.day,HH:p.hour,mm:p.minute,ss:p.second})[token]);
}
/* Número de série da planilha (horário de Brasília) para Date. */
const fromSerial=n=>new Date(Math.round((n-25569)*86400000)+3*3600000);
function fromSheet(field,value){
 if(typeof value!=='number')return value===undefined?'':value;
 if(field==='hora')return fromSerial(25569+(value%1));
 if(DAY.includes(field)||/_em$/.test(field)||field==='inicio_planejado')return fromSerial(value);
 return value;
}
/* Como a planilha guardaria o que foi digitado. */
const stored=v=>typeof v==='string'?v.replace(/^'/,''):v;
function same(field,before,after){
 if(before instanceof Date){
  if(after instanceof Date)return before.getTime()===after.getTime();
  const shown=field==='hora'?formatDate(before,ZONE,'HH:mm'):DAY.includes(field)?formatDate(before,ZONE,'yyyy-MM-dd'):before.toISOString();
  return shown===stored(after);
 }
 return before===stored(after)||String(before)===String(stored(after));
}
const a1=n=>{let s='';for(n++;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
const quote=title=>"'"+title.replace(/'/g,"''")+"'";

function makeBook(title,list){
 const build=({id,name,values,created})=>{
  const head=(values[0]||[]).map(v=>String(v).trim());
  const rows=values.map((line,i)=>({at:i,cells:line.map((v,c)=>i?fromSheet(head[c],v):v),before:{}}));
  const sheet={id,name,created,rows,added:[],removed:[]};
  const width=()=>rows.reduce((w,r)=>Math.max(w,r.cells.length),0);
  const put=(row,c,value)=>{
   while(row.cells.length<c)row.cells.push('');
   if(!(c in row.before))row.before[c]=row.cells[c]??'';
   row.cells[c]=value;
  };
  sheet.api={
   getDataRange:()=>({getValues:()=>rows.length?rows.map(r=>Array.from({length:width()},(_,c)=>r.cells[c]??'')):[['']]}),
   getLastColumn:width,getLastRow:()=>rows.length,getName:()=>name,setFrozenRows(){},
   getRange(row,col,numRows=1,numCols=1){return {
    getValues:()=>Array.from({length:numRows},(_,i)=>Array.from({length:numCols},(_,j)=>rows[row-1+i]?.cells[col-1+j]??'')),
    setValues(data){data.forEach((line,i)=>{if(!rows[row-1+i])sheet.api.appendRow([]);const target=rows[row-1+i];if(!target)throw new Error('Linha inexistente na aba '+name);line.forEach((v,j)=>put(target,col-1+j,v??''));});return this;},
    setValue(v){return this.setValues([[v]]);}
   };},
   appendRow(line){const added={at:null,cells:line.map(v=>v??''),before:{}};rows.push(added);sheet.added.push(added);},
   deleteRow(n){const [gone]=rows.splice(n-1,1);if(!gone)return;if(gone.at===null)sheet.added.splice(sheet.added.indexOf(gone),1);else sheet.removed.push(gone.at);}
  };
  return sheet;
 };
 const sheets=list.map(build);
 return {sheets,api:{
  getName:()=>title,getId:()=>'planilha',
  getSheetByName:name=>sheets.find(s=>s.name===name)?.api||null,
  /* Aba nova: nasce vazia e é criada antes das gravações. */
  insertSheet(name){const sheet=build({id:Math.floor(Math.random()*2e9)+1,name,values:[],created:true});sheets.push(sheet);return sheet.api;}
 }};
}
/* O que mudou, no formato da API: células, linhas novas e linhas removidas. */
function changes(book){
 const creations=[],cells=[],appends=[],removals=[];
 for(const sheet of book.sheets){
  if(sheet.created){
   creations.push({addSheet:{properties:{sheetId:sheet.id,title:sheet.name,gridProperties:{frozenRowCount:1}}}});
   if(sheet.rows.length)appends.push({range:quote(sheet.name)+'!A1',values:sheet.rows.map(r=>r.cells)});
   continue;
  }
  const head=(sheet.rows[0]?.cells||[]).map(v=>String(v).trim());
  for(const row of sheet.rows){
   if(row.at===null)continue;
   for(const [c,before] of Object.entries(row.before))if(!same(head[c],before,row.cells[c]))cells.push({range:quote(sheet.name)+'!'+a1(Number(c))+(row.at+1),values:[[row.cells[c]]]});
  }
  if(sheet.added.length)appends.push({range:quote(sheet.name)+'!A1',values:sheet.added.map(r=>r.cells)});
  for(const at of [...sheet.removed].sort((x,y)=>y-x))removals.push({deleteDimension:{range:{sheetId:sheet.id,dimension:'ROWS',startIndex:at,endIndex:at+1}}});
 }
 return {creations,cells,appends,removals};
}

const sha=text=>{let h=0xcbf29ce484222325n;for(const ch of text)h=BigInt.asUintN(64,(h^BigInt(ch.codePointAt(0)))*0x100000001b3n);return h.toString(16)+':'+text.length;};

function create({source,sheetId,token,storage,prefix,fetch}){
 let queue=Promise.resolve(),book=null,pendingProps=null;
 async function http(path,options={}){
  const response=await fetch(API+sheetId+path,{...options,cache:'no-store',headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'}});
  if(response.status===401)throw new Error('Sua entrada venceu. Toque em "Entrar de novo".');
  if(!response.ok)throw new Error(response.status===403?'A conta escolhida não pode alterar esta planilha.':'O Google respondeu com erro '+response.status+'.');
  return response.json();
 }
 async function load(){
  const meta=await http('?fields=properties.title,sheets.properties(sheetId,title,gridProperties.columnCount)');
  const tabs=meta.sheets.map(x=>x.properties);
  const data=await http('/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&'+tabs.map(t=>'ranges='+encodeURIComponent(quote(t.title))).join('&'));
  const loaded=makeBook(meta.properties?.title||'',tabs.map((t,i)=>({id:t.sheetId,name:t.title,values:data.valueRanges[i].values||[]})));
  loaded.columns=new Map(tabs.map(t=>[t.sheetId,t.gridProperties?.columnCount]));
  return loaded;
 }
 let templates=null,templateKey='';
 const readProps=()=>{try{return JSON.parse(storage.getItem(prefix+'props')||'{}');}catch(e){return {};}};
 const writeProps=all=>storage.setItem(prefix+'props',JSON.stringify(all));
 const props={
  getProperty:key=>key===templateKey?templates:(pendingProps||readProps())[key]??null,
  getProperties:()=>({...(pendingProps||readProps())}),
  setProperty(key,value){if(key===templateKey){templates=String(value);return;}(pendingProps||(pendingProps=readProps()))[key]=String(value);},
  deleteProperty(key){delete (pendingProps||(pendingProps=readProps()))[key];}
 };
 const lock={waitLock(){},releaseLock(){}};
 const user={getEmail:()=>'owner@local'};
 const env={
  SpreadsheetApp:{openById:()=>book.api,flush(){},create(){throw new Error('Use o app atual.');}},
  LockService:{getScriptLock:()=>lock,getUserLock:()=>lock},
  Session:{getActiveUser:()=>user,getEffectiveUser:()=>user,getScriptTimeZone:()=>ZONE},
  PropertiesService:{getUserProperties:()=>props},
  Utilities:{formatDate,getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha'},computeDigest:(_,text)=>sha(text),base64EncodeWebSafe:x=>x,
   parseDate:(text,zone)=>new Date(text.replace(' ','T')+':00-03:00')},
  MailApp:{},ScriptApp:{getProjectTriggers:()=>[],getService:()=>({getUrl:()=>''})},HtmlService:{}
 };
 const server=new Function(...Object.keys(env),source+'\nreturn {nexoCall,nexoWorkspaceKey_,nexoSession_,templateKey:NEXO_TEMPLATE_KEY};')(...Object.values(env));
 async function run(method,payload){
  if(ELSEWHERE.test(method))throw new Error('Este recurso ainda só funciona no app atual.');
  book=await load();pendingProps=null;
  templateKey=server.templateKey;
  const tab=book.api.getSheetByName(TEMPLATES),savedTemplates=tab?String(tab.getRange(2,2).getValues()[0][0]||'')||null:null;
  templates=savedTemplates;
  const key=server.nexoWorkspaceKey_(server.nexoSession_());
  const result=server.nexoCall(method,payload,key);
  if(templates!==savedTemplates)(tab||book.api.insertSheet(TEMPLATES)).getRange(1,1,2,2).setValues([['id','dados'],['modelos',templates||'[]']]);
  const {creations,cells,appends,removals}=changes(book);
  if(READ.test(method)){pendingProps=null;return result;}
  const wrote=creations.length||cells.length||appends.length||removals.length;
  if(wrote&&pendingProps){
   /* Antes de enviar, o recibo fica "pendente": se a conexão cair no meio, o app pede conferência. */
   const before=readProps(),half={...before};
   for(const [k,v] of Object.entries(pendingProps))if(before[k]!==v){let receipt=null;try{receipt=JSON.parse(v);}catch(e){}if(receipt?.status)half[k]=JSON.stringify({...receipt,status:'pending'});}
   writeProps(half);
  }
  if(creations.length)await http(':batchUpdate',{method:'POST',body:JSON.stringify({requests:creations})});
  const grow=[];
  for(const sheet of book.sheets){const room=book.columns?.get(sheet.id),used=Math.max(0,...sheet.rows.map(r=>r.cells.length));if(room&&used>room)grow.push({appendDimension:{sheetId:sheet.id,dimension:'COLUMNS',length:used-room}});}
  if(grow.length)await http(':batchUpdate',{method:'POST',body:JSON.stringify({requests:grow})});
  if(cells.length)await http('/values:batchUpdate',{method:'POST',body:JSON.stringify({valueInputOption:'USER_ENTERED',data:cells})});
  for(const add of appends)await http('/values/'+encodeURIComponent(add.range)+':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',{method:'POST',body:JSON.stringify({values:add.values})});
  if(removals.length)await http(':batchUpdate',{method:'POST',body:JSON.stringify({requests:removals})});
  if(pendingProps)writeProps(pendingProps);
  pendingProps=null;
  return result;
 }
 /* Uma chamada por vez. */
 return {call(method,payload){const next=queue.then(()=>run(method,payload));queue=next.catch(()=>{pendingProps=null;});return next;}};
}
global.NexoGas={create,formatDate};
if(typeof module!=='undefined')module.exports=global.NexoGas;
})(typeof window!=='undefined'?window:globalThis);
