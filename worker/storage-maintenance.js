import {clearRetiredLineHistory} from './retired-line-history.js';
import {byteSize,digest,packDocument,unpackDocument,restoreStateText} from './storage-codec.js';
const MONTH=/^\d{4}-(0[1-9]|1[0-2])$/;
const encodedBackupPrefix='{"format":"grand-house-gzip-v1",';
const backupPrefix="(id LIKE 'state-version-backup:%' OR id LIKE 'main-backup:%')";
export function markedDeleted(o){return !!(o.deletedAt||o.hiddenFromSummary||o.status==='canceled')}
export function orderDependencies(state,o){
 const movements=(state.inventory?.movements||[]).filter(m=>m.orderId===o.id);
 const shipments=o.shipments||[];
 const costs=shipments.flatMap(b=>(b.items||[]).filter(i=>(i.source||b.originalSource||o.source||'central')!=='main-branch'));
 const remaining=(o.items||[]).reduce((sum,i)=>sum+Math.max(0,i.qty-(i.shipped||0)),0);
 const linked=[];for(const key of ['branchTransfers','officeReturns','specialRequests'])for(const row of state[key]||[])if(JSON.stringify(row).includes(JSON.stringify(o.id)))linked.push(key+':'+row.id);
 return {shipments:shipments.length,stockMovements:movements.length,costRows:costs.length,knownCost:costs.reduce((sum,i)=>sum+(Number.isFinite(i.unitCost)?i.qty*i.unitCost:0),0),outstanding:o.status==='canceled'||o.closedShort?0:remaining,linked,
  reports:[...(shipments.length?['ประวัติส่งสินค้า']:[]),...(costs.length?['ต้นทุนส่งสินค้า']:[]),...(movements.length?['ประวัติสต็อก']:[]),...(!o.hiddenFromSummary&&!o.deletedAt&&o.status!=='canceled'?['สรุปใบเบิก / ประมาณการขาย / ฐานคำนวณของเหลือ']:[])],
  purgeEligible:markedDeleted(o)&&o.status==='canceled'&&!shipments.length&&!movements.length&&!(o.items||[]).some(i=>i.shipped||i.received||i.packed)&&!linked.length};
}
export async function storageStatus(db){
 // Avoid sorting full multi-megabyte bodies in SQLite's GROUP BY temp storage.
 const clauses=[['main',"id='main'"],['version-backups',"id LIKE 'state-version-backup:%'"],['daily-backups',"id LIKE 'main-backup:%'"],['change-history',"id LIKE 'order-journal:%'"],['monthly-archives',"id LIKE 'order-archive:%'"],['finance',"id LIKE 'cash-%' OR id LIKE 'finance-%'"],['other',"id<>'main' AND id NOT LIKE 'state-version-backup:%' AND id NOT LIKE 'main-backup:%' AND id NOT LIKE 'order-journal:%' AND id NOT LIKE 'order-archive:%' AND id NOT LIKE 'cash-%' AND id NOT LIKE 'finance-%'"]];
 const groups={results:[],meta:{size_after:null}};
 for(const [category,where] of clauses){const result=await db.prepare('SELECT COUNT(*) AS count FROM documents WHERE '+where).all();groups.results.push({category,...result.results[0],bytes:null});if(result.meta?.size_after!==undefined)groups.meta.size_after=result.meta.size_after}

 const doc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();if(!doc)throw Error('ไม่พบข้อมูลหลัก');const state=restoreStateText(doc.body);
 const deleted=state.orders.filter(markedDeleted).map(o=>({id:o.id,branch:o.branch,date:o.deliveryDate,status:o.status,bytes:byteSize(o),archive:o.archiveRef||null,...orderDependencies(state,o)}));
 const monthly=new Map();for(const o of state.orders){const month=String(o.deliveryDate||'').slice(0,7);if(!MONTH.test(month))continue;const row=monthly.get(month)||{month,orders:0,completed:0,archived:0};row.orders++;if(['done','canceled'].includes(o.status))row.completed++;if(o.archiveRef)row.archived++;monthly.set(month,row)}
 const retiredLine=await db.prepare("SELECT COUNT(*) AS count FROM documents WHERE id LIKE 'line-new-order:%'").first();
 const archives=await db.prepare("SELECT id,version,length(CAST(body AS BLOB)) AS bytes FROM documents WHERE id LIKE 'order-archive:%' ORDER BY id DESC").all();
 return {measuredAt:new Date().toISOString(),databaseBytes:groups.meta?.size_after??null,documentBytes:null,retiredLineJobs:retiredLine?.count??null,limitBytes:null,limitSource:'Sites ไม่ได้เปิดเผยเพดานฐานข้อมูลนี้ จึงไม่สมมติว่าเป็นแพ็กเกจ Free หรือ Paid',groups:groups.results,mainVersion:doc.version,mainBytes:byteSize(doc.body),storedMainBytes:doc.storedMainBytes??byteSize(doc.body),storageFormat:doc.storageFormat??'legacy-json',orders:state.orders.length,deleted,months:[...monthly.values()].sort((a,b)=>b.month.localeCompare(a.month)),archives:archives.results,archivingPolicy:'เก็บข้อมูลรายการและรอบส่งที่รายงานใช้อ้างอิงไว้ในฐานหลัก ย้ายประวัติฉบับเต็มและบันทึกการแก้ไขไปคลังรายเดือน',capacity:{automaticUpgrade:false,providerReferenceUSD:{workersMinimumMonthly:5,d1IncludedGB:5,d1ExtraGBMonthly:.75},quote:'ราคาอ้างอิง Cloudflare เท่านั้น ไม่ใช่ราคาเพิ่มพื้นที่ ChatGPT Sites ต้องตรวจสิทธิ์และขอราคาจากผู้ให้บริการก่อนซื้อ'}};
}
async function backupStorageMeasure(db){
 const result=await db.prepare('SELECT COUNT(*) AS count FROM documents').all();
 return {measuredAt:new Date().toISOString(),databaseBytes:result.meta?.size_after??null};
}
export async function compactBackups(db,actor,cursor=''){
 if(typeof cursor!=='string'||cursor.length>200)throw Error('cursor ไม่ถูกต้อง');
 const before=await backupStorageMeasure(db);
 const rows=await db.prepare(`SELECT id,body,version FROM documents WHERE ${backupPrefix} AND id>? AND substr(body,1,?)<>? ORDER BY id LIMIT 3`).bind(cursor,encodedBackupPrefix.length,encodedBackupPrefix).all();
 const results=[];
 for(const row of rows.results){
  const text=await unpackDocument(row.body);restoreStateText(text);
  const packed=await packDocument(text);if(byteSize(packed)>=byteSize(row.body)){results.push({id:row.id,changed:false,restoreVerified:true,beforeBytes:byteSize(row.body),afterBytes:byteSize(row.body)});continue}
  const hash=await digest(text),at=new Date().toISOString();
  const result=await db.prepare('UPDATE documents SET body=? WHERE id=? AND version=? AND body=?').bind(packed,row.id,row.version,row.body).run();
  if(result.meta.changes!==1)throw Error('สำเนาเปลี่ยนจากอีกเครื่อง กรุณาตรวจใหม่');
  const saved=await db.prepare('SELECT body FROM documents WHERE id=?').bind(row.id).first();
  if(await digest(await unpackDocument(saved.body))!==hash)throw Error('ตรวจสำเนาที่เขียนกลับไม่ผ่าน หยุดดำเนินการ');
  await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(actor,'compact-verified-backup:'+row.id+':sha256:'+hash,at).run();
  results.push({id:row.id,changed:true,restoreVerified:true,sha256:hash,beforeBytes:byteSize(row.body),afterBytes:byteSize(packed)});
 }
 const last=rows.results.at(-1)?.id||cursor;
 const more=await db.prepare(`SELECT id FROM documents WHERE ${backupPrefix} AND id>? AND substr(body,1,?)<>? LIMIT 1`).bind(last,encodedBackupPrefix.length,encodedBackupPrefix).first();
 return {before,after:await backupStorageMeasure(db),results,nextCursor:more?last:null};
}
export async function createMonthlyArchive(db,month,actor){
 if(!MONTH.test(month))throw Error('เลือกเดือนให้ถูกต้อง');
 const todayMonth=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'}).slice(0,7);
 if(month>=todayMonth)throw Error('เก็บเข้าคลังเฉพาะเดือนที่จบแล้ว');
 const before=await storageStatus(db),doc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first(),state=restoreStateText(doc.body);
 const selected=state.orders.filter(o=>!o.archiveRef&&String(o.deliveryDate||'').startsWith(month)&&['done','canceled'].includes(o.status)&&orderDependencies(state,o).outstanding===0);
 if(!selected.length)return {before,after:before,archived:0};
 const archiveId='order-archive:'+month+':'+crypto.randomUUID(),payload={format:'grand-house-monthly-orders-v1',month,at:new Date().toISOString(),actor,orders:selected};
 const text=JSON.stringify(payload),body=await packDocument(text),hash=await digest(text);
 const restored=JSON.parse(await unpackDocument(body));if(JSON.stringify(restored.orders)!==JSON.stringify(selected))throw Error('ทดสอบกู้คืนรายเดือนไม่ผ่าน');
 const ids=new Set(selected.map(o=>o.id)),next={...state,orders:state.orders.map(o=>ids.has(o.id)?{...o,logs:[],archiveRef:archiveId,archiveHash:hash}:o)};
 // The reporting projection keeps every shipment, quantity, cost, and stock reference intact.
 const batch=await db.batch([
  db.prepare('INSERT INTO documents(id,body,version) SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM documents WHERE id=\'main\' AND version=?)').bind(archiveId,body,doc.version),
  db.prepare("UPDATE documents SET body=?,version=version+1 WHERE id='main' AND version=? AND EXISTS(SELECT 1 FROM documents WHERE id=?)").bind(JSON.stringify(next),doc.version,archiveId),
 ]);
 if(batch[1].meta.changes!==1)throw Error('ข้อมูลเปลี่ยนจากอีกเครื่อง กรุณาตรวจใหม่');
 await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(actor,'archive-month:'+month+':'+hash,new Date().toISOString()).run();
 return {before,after:await storageStatus(db),archived:selected.length,archiveId,sha256:hash,restoreVerified:true};
}
export async function readArchives(db,{month='',q='',branch=''}={}){
 if(month&&!MONTH.test(month)||q.length>160||branch.length>100)throw Error('ตัวกรองไม่ถูกต้อง');
 const rows=await db.prepare("SELECT id,body FROM documents WHERE id LIKE ? ORDER BY id DESC").bind('order-archive:'+(month?month+':':'')+'%').all();
 const current=await db.prepare("SELECT body FROM documents WHERE id='main'").first();const live=JSON.parse(current.body);const seen=new Set(),orders=[];
 for(const row of rows.results){const archive=JSON.parse(await unpackDocument(row.body));if(archive.format!=='grand-house-monthly-orders-v1')continue;for(const original of archive.orders){const active=live.orders.find(o=>o.id===original.id);if(active&&!active.archiveRef)continue;if(seen.has(original.id))continue;seen.add(original.id);const o=active?{...original,hiddenFromSummary:active.hiddenFromSummary,deletedAt:active.deletedAt,status:active.status}:original;if(branch&&o.branch!==branch||q&&!JSON.stringify([o.id,o.note,o.items.map(i=>[i.productName,i.id])]).toLowerCase().includes(q.toLowerCase()))continue;orders.push(o)}}
 return {orders,branches:live.branches,measuredAt:new Date().toISOString()};
}
export async function restoreArchivedOrder(db,id,actor){
 const doc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first(),state=restoreStateText(doc.body),ledger=state.orders.find(o=>o.id===id);
 if(!ledger?.archiveRef)throw Error('ใบเบิกนี้ไม่ได้อยู่ในคลัง');const row=await db.prepare('SELECT body FROM documents WHERE id=?').bind(ledger.archiveRef).first();if(!row)throw Error('ไม่พบคลังต้นฉบับ');
 const text=await unpackDocument(row.body);if(await digest(text)!==ledger.archiveHash)throw Error('คลังต้นฉบับไม่ตรงกับที่ยืนยัน');const original=JSON.parse(text).orders.find(o=>o.id===id);if(!original)throw Error('ไม่พบใบเบิกต้นฉบับ');
 const restored={...original,status:ledger.status,hiddenFromSummary:ledger.hiddenFromSummary,deletedAt:ledger.deletedAt,logs:[...(original.logs||[]),{at:Date.now(),actor,message:'นำใบเบิกออกจากคลังเพื่อแก้ไข'}]};
 const next={...state,orders:state.orders.map(o=>o.id===id?restored:o)};
 const result=await db.prepare("UPDATE documents SET body=?,version=version+1 WHERE id='main' AND version=?").bind(JSON.stringify(next),doc.version).run();if(result.meta.changes!==1)throw Error('ข้อมูลเปลี่ยนจากอีกเครื่อง');
 return {restored:id,stockUnchanged:JSON.stringify(next.inventory)===JSON.stringify(state.inventory),version:doc.version+1};
}
export async function preparePurge(db,ids,actor){
 if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string'))throw Error('เลือกใบเบิก 1–100 ใบ');
 const before=await storageStatus(db),doc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first(),state=restoreStateText(doc.body);
 const orders=ids.map(id=>state.orders.find(o=>o.id===id));if(orders.some(o=>!o||!orderDependencies(state,o).purgeEligible))throw Error('ล้างได้เฉพาะใบยกเลิกที่ไม่เคยส่ง ไม่ตัดสต็อก และไม่มีรายการเชื่อมโยง');
 const backup={format:'grand-house-purge-backup-v1',version:doc.version,orders,actor,at:new Date().toISOString()};
 const body=await packDocument(JSON.stringify(backup)),restore=JSON.parse(await unpackDocument(body));if(JSON.stringify(restore.orders)!==JSON.stringify(orders))throw Error('ทดสอบกู้คืนไม่ผ่าน');
 const token=crypto.randomUUID(),key='order-purge-backup:'+token;
 await db.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1)').bind(key,body).run();
 const saved=await db.prepare('SELECT body FROM documents WHERE id=?').bind(key).first();if(await unpackDocument(saved.body)!==JSON.stringify(backup))throw Error('ตรวจสำเนาหลังเขียนไม่ผ่าน');
 return {token,backup,sha256:await digest(JSON.stringify(backup)),restoreVerified:true,before,eligible:orders.length};
}
export async function executePurge(db,token,sha256,actor){
 if(typeof token!=='string'||!/^[a-f0-9-]{36}$/.test(token))throw Error('รหัสการล้างไม่ถูกต้อง');
 const before=await storageStatus(db),key='order-purge-backup:'+token,row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(key).first();if(!row)throw Error('ไม่พบสำเนาที่ตรวจแล้ว');
 const text=await unpackDocument(row.body),backup=JSON.parse(text);if(backup.format!=='grand-house-purge-backup-v1'||await digest(text)!==sha256||backup.actor!==actor)throw Error('สำเนาหรือผู้ดำเนินการไม่ตรง');
 const doc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first(),state=restoreStateText(doc.body);if(doc.version!==backup.version)throw Error('มีข้อมูลใหม่หลังสำรอง กรุณาตรวจและสำรองใหม่');
 for(const o of backup.orders){const live=state.orders.find(x=>x.id===o.id);if(!live||JSON.stringify(live)!==JSON.stringify(o)||!orderDependencies(state,live).purgeEligible)throw Error('ใบเบิกเปลี่ยนหรือมีข้อมูลเชื่อมโยง หยุดล้าง');}
 const ids=new Set(backup.orders.map(o=>o.id)),next={...state,orders:state.orders.filter(o=>!ids.has(o.id)),orderTombstones:{...(state.orderTombstones||{})}};
 for(const o of backup.orders)next.orderTombstones[o.id]={at:Date.now(),backup:key,sha256,actor};
 const result=await db.prepare("UPDATE documents SET body=?,version=version+1 WHERE id='main' AND version=?").bind(JSON.stringify(next),doc.version).run();if(result.meta.changes!==1)throw Error('ข้อมูลเปลี่ยนระหว่างล้าง');
 await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(actor,'purge-verified-canceled:'+JSON.stringify([...ids]),new Date().toISOString()).run();
 return {before,after:await storageStatus(db),purged:[...ids],backup:key,restoreVerified:true};
}
export async function restorePurgedOrders(db,token,actor){
 if(typeof token!=='string'||!/^[a-f0-9-]{36}$/.test(token))throw Error('รหัสสำเนาไม่ถูกต้อง');
 const key='order-purge-backup:'+token,row=await db.prepare('SELECT body FROM documents WHERE id=?').bind(key).first();if(!row)throw Error('ไม่พบสำเนา');
 const backup=JSON.parse(await unpackDocument(row.body));if(backup.format!=='grand-house-purge-backup-v1')throw Error('รูปแบบสำเนาไม่ถูกต้อง');
 const doc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first(),state=restoreStateText(doc.body);
 for(const o of backup.orders)if(state.orders.some(x=>x.id===o.id)||state.orderTombstones?.[o.id]?.backup!==key||!orderDependencies(state,o).purgeEligible)throw Error('รายการซ้ำหรือไม่ตรงกับสำเนาที่ล้าง');
 const next={...state,orders:[...state.orders,...backup.orders],orderTombstones:{...state.orderTombstones}};for(const o of backup.orders)delete next.orderTombstones[o.id];
 const result=await db.prepare("UPDATE documents SET body=?,version=version+1 WHERE id='main' AND version=?").bind(JSON.stringify(next),doc.version).run();if(result.meta.changes!==1)throw Error('ข้อมูลเปลี่ยนระหว่างกู้คืน');
 await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(actor,'restore-purged-orders:'+key,new Date().toISOString()).run();
 return {restored:backup.orders.length,version:doc.version+1,stockUnchanged:JSON.stringify(next.inventory)===JSON.stringify(state.inventory)};
}

// At most one bounded background batch per minute, triggered only after a successful business save.
export async function maintainStorageAfterSave(db,now=Date.now()){
 const lease={until:now+60000,token:crypto.randomUUID()};
 const result=await db.prepare("INSERT INTO documents(id,body,version) VALUES('storage-compaction-lease',?,1) ON CONFLICT(id) DO UPDATE SET body=excluded.body,version=version+1 WHERE CAST(json_extract(documents.body,'$.until') AS INTEGER)<?").bind(JSON.stringify(lease),now).run();
 if(result.meta.changes!==1)return {leased:false};
 const work=await compactBackups(db,'system:verified-backup-maintenance');
 const lineHistory=await clearRetiredLineHistory(db,'system:retired-line-history');
 return {leased:true,processed:work.results.length,nextCursor:work.nextCursor,lineHistory};
}
