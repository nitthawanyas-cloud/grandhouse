import {byteSize,digest,packDocument,unpackDocument,restoreStateText} from './storage-codec.js';
export const STRUCTURE_FORMAT='grand-house-relational-state-v1';
export const ENTITY_TABLES=['gh_state_fields','gh_branches','gh_products','gh_orders','gh_order_items','gh_shipments','gh_shipment_items','gh_order_logs','gh_stock_items','gh_stock_links','gh_stock_movements','gh_leftover_reports','gh_leftover_items','gh_branch_transfers','gh_office_returns','gh_special_requests'];
const cols=['epoch','record_key','parent_key','position','record_id','branch_id','business_date','product_id','stock_id','status','name','qty','unit_cost','unit','body','layout'];
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const keyOf=parts=>JSON.stringify(parts);
const scalar=v=>['string','number','boolean'].includes(typeof v)?v:null;
export function splitState(state,epoch){
 restoreStateText(JSON.stringify(state));
 const rows=new Map(ENTITY_TABLES.map(t=>[t,new Map()]));
 function record(table,key,parent,position,value,context={},children={}){
  const data=structuredClone(value),layout={};
  if(isObject(data))for(const [field,build] of Object.entries(children))if(Object.hasOwn(data,field)){const d=build(data[field]);if(d){layout[field]=d;data[field]=null}}
  const v=isObject(value)?value:{};
  const row={epoch,record_key:key,parent_key:parent,position,record_id:scalar(v.id),branch_id:scalar(v.branch??context.branch),business_date:scalar(v.deliveryDate??v.date??context.date),product_id:scalar(v.productId??(table.includes('items')?v.id:context.product)),stock_id:scalar(v.stockId??(table==='gh_stock_links'?value:null)),status:scalar(v.status),name:scalar(v.productName??v.name),qty:typeof v.qty==='number'?v.qty:null,unit_cost:typeof v.unitCost==='number'?v.unitCost:typeof v.cost==='number'?v.cost:null,unit:scalar(v.productUnit??v.unit),body:JSON.stringify(data),layout:Object.keys(layout).length?JSON.stringify(layout):null};
  rows.get(table).set(key,row);return {t:'ref',table,key};
 }
 function collection(table,parent,value,context={},childFactory){
  if(!Array.isArray(value))return null;
  const seen=new Set();value.forEach((v,i)=>{const identity=isObject(v)&&typeof v.id==='string'?v.id:'#'+i;if(seen.has(identity)&&['gh_orders','gh_products','gh_branches'].includes(table))throw Error('รหัสซ้ำใน '+table+': '+identity);seen.add(identity);const key=keyOf([parent,identity,i]);record(table,key,parent,i,v,context,childFactory?childFactory(v,key):{})});
  return {t:'collection',table,parent,kind:'array',count:value.length};
 }
 function keyed(table,parent,value,context={},childFactory){
  if(!isObject(value))return null;Object.entries(value).forEach(([k,v],i)=>record(table,keyOf([parent,k]),parent,i,v,{...context,product:k},childFactory?childFactory(v,keyOf([parent,k])):{}));
  return {t:'collection',table,parent,kind:'object',keys:Object.keys(value),count:Object.keys(value).length};
 }
 const layout={};
 for(const [field,value] of Object.entries(state)){
  if(['branches','products','branchTransfers','officeReturns','specialRequests'].includes(field))layout[field]=collection({branches:'gh_branches',products:'gh_products',branchTransfers:'gh_branch_transfers',officeReturns:'gh_office_returns',specialRequests:'gh_special_requests'}[field],field,value);
  if(field==='orders')layout[field]=collection('gh_orders','orders',value,{},(order,key)=>({items:v=>collection('gh_order_items',key,v,{branch:order.branch,date:order.deliveryDate}),logs:v=>collection('gh_order_logs',key,v),shipments:v=>collection('gh_shipments',key,v,{branch:order.branch,date:order.deliveryDate},(s,k)=>({items:items=>collection('gh_shipment_items',k,items,{branch:order.branch,date:s.date??order.deliveryDate})}))}));
  if(field==='inventory'&&isObject(value))layout[field]=record('gh_state_fields',field,'root',0,value,{}, {items:v=>collection('gh_stock_items','inventory.items',v),links:v=>keyed('gh_stock_links','inventory.links',v),movements:v=>collection('gh_stock_movements','inventory.movements',v)});
  if(field==='dailyLeftovers'&&isObject(value)){
   const branches={};for(const [branch,days] of Object.entries(value)){if(!isObject(days)){branches[branch]=record('gh_state_fields','leftover:'+branch,'root',0,days);continue}const dates={};for(const [date,report] of Object.entries(days))dates[date]=record('gh_leftover_reports',keyOf([branch,date]),branch,0,report,{branch,date},{items:v=>keyed('gh_leftover_items',keyOf([branch,date]),v,{branch,date})});branches[branch]={t:'object',fields:dates}}layout[field]={t:'object',fields:branches};
  }
  if(!layout[field])layout[field]=record('gh_state_fields',field,'root',0,value);
 }
 return {manifest:{format:STRUCTURE_FORMAT,epoch,layout},rows};
}
export function joinState(manifest,rows){
 const byParent=new Map();for(const [table,records] of rows){const groups=new Map();for(const r of records.values()){const list=groups.get(r.parent_key)||[];list.push(r);groups.set(r.parent_key,list)}for(const list of groups.values())list.sort((a,b)=>a.position-b.position);byParent.set(table,groups)}
 function node(d){if(d.t==='object')return Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,node(v)]));
  if(!ENTITY_TABLES.includes(d.table))throw Error('Unknown structured table');
  if(d.t==='collection'){const list=byParent.get(d.table).get(d.parent)||[];if(list.length!==d.count)throw Error('Structured collection missing');if(d.kind==='object'){if(list.length!==d.keys.length)throw Error('Structured collection missing');return Object.fromEntries(list.map((r,i)=>[d.keys[i],row(r)]))}return list.map(row)}
  const r=rows.get(d.table).get(d.key);if(!r)throw Error('Structured record missing: '+d.table);return row(r);
 }
 function row(r){const value=JSON.parse(r.body);if(r.layout)for(const [k,d] of Object.entries(JSON.parse(r.layout)))value[k]=node(d);return value}
 return Object.fromEntries(Object.entries(manifest.layout).map(([k,d])=>[k,node(d)]));
}
async function readRows(db,epoch){
 // One D1 transaction/round trip, rather than sixteen sequential service requests.
 const results=await db.batch(ENTITY_TABLES.map(table=>db.prepare('SELECT * FROM '+table+' WHERE epoch=?').bind(epoch)));
 return new Map(ENTITY_TABLES.map((table,i)=>[table,new Map(results[i].results.map(row=>[row.record_key,row]))]));
}
const rawDB=db=>db.__rawDB||db;
const marker=body=>{if(typeof body!=='string'||!body.startsWith('{"format":"'+STRUCTURE_FORMAT+'"'))return null;const d=JSON.parse(body);if(!d.epoch||!d.layout)throw Error('Invalid structure manifest');return d};
const chunks=(values,n=200)=>Array.from({length:Math.ceil(values.length/n)},(_,i)=>values.slice(i*n,(i+1)*n));
function upserts(db,table,values,version,extra='',extraArgs=[]){return chunks(values).map(part=>db.prepare(`INSERT INTO ${table} (${cols.join(',')}) SELECT ${cols.map(c=>"json_extract(value,'$."+c+"')").join(',')} FROM json_each(?) WHERE EXISTS(SELECT 1 FROM documents WHERE id='main' AND version=? ${extra}) ON CONFLICT(epoch,record_key) DO UPDATE SET ${cols.slice(2).map(c=>c+'=excluded.'+c).join(',')}`).bind(JSON.stringify(part),version,...extraArgs))}
async function physicalSize(db){const r=await db.prepare('SELECT COUNT(*) AS n FROM documents').all();return r.meta?.size_after??null}
export async function normalizeMain(db,actor){
 db=rawDB(db);const current=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();if(!current)throw Error('ไม่พบฐานข้อมูลหลัก');const existing=marker(current.body);if(existing)return {alreadyNormalized:true,format:STRUCTURE_FORMAT,version:current.version,storedMainBytes:byteSize(current.body)};
 const beforeBytes=await physicalSize(db),state=restoreStateText(current.body),canonical=JSON.stringify(state),sha256=await digest(canonical),epoch=crypto.randomUUID(),split=splitState(state,epoch),backupId='structure-backup:'+epoch;
 if(JSON.stringify(joinState(split.manifest,split.rows))!==canonical)throw Error('ทดสอบแยกและประกอบข้อมูลไม่ผ่าน');
 const compressed=await packDocument(canonical);if(await digest(await unpackDocument(compressed))!==sha256)throw Error('ทดสอบกู้คืนสำเนาไม่ผ่าน');
 await db.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,?)').bind(backupId,compressed,current.version).run();
 const saved=await db.prepare('SELECT body FROM documents WHERE id=?').bind(backupId).first();if(await digest(await unpackDocument(saved.body))!==sha256)throw Error('ตรวจสำเนาหลังบันทึกไม่ผ่าน');
 let activated=false;try{
 // Stage one table per transaction; concurrent business writes invalidate final activation.
 for(const [table,records] of split.rows){const statements=upserts(db,table,[...records.values()],current.version);for(const part of chunks(statements,30))if(part.length)await db.batch(part)}
 const staged=await readRows(db,epoch);if(await digest(JSON.stringify(joinState(split.manifest,staged)))!==sha256)throw Error('ข้อมูลเปลี่ยนระหว่างเตรียม กรุณาลองย้ายใหม่ ไม่มีการเปลี่ยนข้อมูลหลัก');
 const manifest=JSON.stringify(split.manifest),receipt={format:STRUCTURE_FORMAT,epoch,backupId,sha256,restoreVerified:true,sourceVersion:current.version,version:current.version+1,orders:state.orders.length,products:state.products.length,rows:Object.fromEntries([...staged].map(([t,v])=>[t,v.size])),logicalBytes:byteSize(canonical),storedMainBytes:byteSize(manifest),beforeDatabaseBytes:beforeBytes,actor,at:new Date().toISOString()};
 const result=await db.batch([db.prepare("UPDATE documents SET body=?,version=version+1 WHERE id='main' AND version=? AND body=?").bind(manifest,current.version,current.body),db.prepare("INSERT INTO documents(id,body,version) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM documents WHERE id='main' AND version=? AND body=?)").bind('structure-receipt:'+epoch,JSON.stringify(receipt),current.version+1,manifest)]);
 if(result[0].meta.changes!==1)throw Error('มีการบันทึกใหม่ระหว่างย้าย ข้อมูลหลักยังอยู่ครบ กรุณาลองอีกครั้ง');
 activated=true;
 await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(actor,'normalize-main:'+epoch+':sha256:'+sha256,receipt.at).run();
 return {...receipt,afterDatabaseBytes:await physicalSize(db)};
 }finally{if(!activated){const live=await db.prepare("SELECT body FROM documents WHERE id='main'").first();if(marker(live?.body)?.epoch!==epoch)for(const table of ENTITY_TABLES)await db.prepare('DELETE FROM '+table+' WHERE epoch=?').bind(epoch).run()}}
}
export function structuredDatabase(raw){
 if(raw.__rawDB)return raw;let cache=null;
 async function hydrate(row){if(!row?.body)return row;let m=marker(row.body);if(!m)return row;
  for(let attempt=0;attempt<3;attempt++){
   const current=await raw.prepare("SELECT body,version FROM documents WHERE id='main'").first();m=marker(current.body);if(!m)throw Error('รูปแบบข้อมูลเปลี่ยน กรุณาโหลดใหม่');
   if(!cache||cache.version!==current.version||cache.epoch!==m.epoch){const rows=await readRows(raw,m.epoch);const check=await raw.prepare("SELECT version FROM documents WHERE id='main'").first();if(check.version!==current.version){cache=null;continue}cache={version:current.version,epoch:m.epoch,rows,state:joinState(m,rows)}}
   return {...row,version:current.version,body:JSON.stringify(cache.state),storageFormat:STRUCTURE_FORMAT,storedMainBytes:byteSize(current.body)};
  }throw Error('มีข้อมูลเปลี่ยนระหว่างอ่าน กรุณาโหลดใหม่');
 }

 function command(sql,args=[]){return {sql,args,bind(...v){return command(sql,v)},async first(column){const r=await hydrate(await raw.prepare(sql).bind(...args).first());return column?r?.[column]??null:r},async all(){const r=await raw.prepare(sql).bind(...args).all();return {...r,results:await Promise.all(r.results.map(hydrate))}},async run(){return (await batch([this]))[0]}}}
 async function batch(commands){const expanded=[],indices=[],replacements=new Map();
  for(const c of commands){const isMain=/^UPDATE documents SET body=\?,version=version\+1 WHERE id='main' AND version=\?/.test(c.sql);
   if(isMain){const cur=await raw.prepare("SELECT body,version FROM documents WHERE id='main'").first(),m=marker(cur?.body);if(m&&cur.version===c.args[1]){const old=await hydrate(cur),next=splitState(JSON.parse(c.args[0]),m.epoch),manifest=JSON.stringify(next.manifest);replacements.set(c.args[0],manifest);
     // All child writes use the same CAS and additional archive guard inside the transaction.
     const extra=c.sql.slice(c.sql.indexOf('AND version=?')+13),extraArgs=c.args.slice(2);
     for(const table of ENTITY_TABLES){const prior=cache.rows.get(table),after=next.rows.get(table),changed=[...after.values()].filter(r=>JSON.stringify(r)!==JSON.stringify(prior.get(r.record_key))),removed=[...prior.keys()].filter(k=>!after.has(k));expanded.push(...upserts(raw,table,changed,c.args[1],extra,extraArgs));for(const keys of chunks(removed))expanded.push(raw.prepare(`DELETE FROM ${table} WHERE epoch=? AND record_key IN(SELECT value FROM json_each(?)) AND EXISTS(SELECT 1 FROM documents WHERE id='main' AND version=? ${extra})`).bind(m.epoch,JSON.stringify(keys),c.args[1],...extraArgs))}
     expanded.push(raw.prepare(c.sql).bind(manifest,...c.args.slice(1)));indices.push(expanded.length-1);continue;
   }}
   const args=c.args.map(v=>typeof v==='string'&&replacements.has(v)?replacements.get(v):v);expanded.push(raw.prepare(c.sql).bind(...args));indices.push(expanded.length-1);
  }
  const results=await raw.batch(expanded);cache=null;return indices.map(i=>results[i]);
 }
 async function readStateFields(fields){
  if(!Array.isArray(fields)||fields.some(f=>!['branches','products'].includes(f)))throw Error('Unsupported projection');
  for(let attempt=0;attempt<3;attempt++){
   const current=await raw.prepare("SELECT body,version FROM documents WHERE id='main'").first();if(!current)return null;
   const m=marker(current.body);if(!m){const full=JSON.parse(current.body);return {state:Object.fromEntries(fields.map(f=>[f,full[f]])),version:current.version}}
   const descriptors=fields.map(f=>m.layout[f]);if(descriptors.some(d=>d?.t!=='collection'||!ENTITY_TABLES.includes(d.table)))throw Error('Invalid projection layout');
   const result=await raw.batch(descriptors.map(d=>raw.prepare('SELECT body FROM '+d.table+' WHERE epoch=? AND parent_key=? ORDER BY position').bind(m.epoch,d.parent)));
   const check=await raw.prepare("SELECT version FROM documents WHERE id='main'").first();if(check.version!==current.version)continue;
   const state={};fields.forEach((f,i)=>{if(result[i].results.length!==descriptors[i].count)throw Error('Structured collection missing');state[f]=result[i].results.map(row=>JSON.parse(row.body))});return {state,version:current.version};
  }throw Error('มีข้อมูลเปลี่ยนระหว่างอ่าน กรุณาโหลดใหม่');
 }
 return {__rawDB:raw,prepare:command,batch,readStateFields};
}
