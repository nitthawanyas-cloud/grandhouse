import {packDocument,byteSize} from './storage-codec.js';
// Journal order changes in the same transaction as the compare-and-swap write.
// A failed CAS never records the attempted order data as committed.
export async function commitOrderState(db,old,next,version,actor,details){
 const before=new Map(old.orders.map(o=>[o.id,o])),after=new Map(next.orders.map(o=>[o.id,o]));
 const changes=[];
 for(const id of new Set([...before.keys(),...after.keys()])){
  if(JSON.stringify(before.get(id))===JSON.stringify(after.get(id)))continue;
  if(!after.has(id))throw new Error('ไม่สามารถลบประวัติใบเบิกถาวร กรุณาใช้ยกเลิกหรือซ่อนรายการ');
  changes.push({id,before:before.get(id)||null,after:after.get(id)});
 }
 const nextBody=JSON.stringify(next);
 const snapshotId='main-backup:'+new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
 const exists=await db.prepare('SELECT id FROM documents WHERE id=?').bind(snapshotId).first();
 const savedBody=exists?.id?null:await packDocument(JSON.stringify(old));
 const update=db.prepare("UPDATE documents SET body=?,version=version+1 WHERE id='main' AND version=?").bind(nextBody,version);

 const stateChanges={};for(const key of new Set([...Object.keys(old),...Object.keys(next)])){if(key==='orders'||JSON.stringify(old[key])===JSON.stringify(next[key]))continue;stateChanges[key]={before:old[key]??null,after:next[key]??null,removed:next[key]===undefined}}
 const rawJournal=JSON.stringify({format:'grand-house-order-journal-v2',version:version+1,at:new Date().toISOString(),actor,changes,stateChanges,snapshotId,...(details?{details}:{})});
 const body=byteSize(rawJournal)>65536?await packDocument(rawJournal):rawJournal;
 const journal=db.prepare("INSERT OR IGNORE INTO documents(id,body,version) SELECT ?,?,1 WHERE EXISTS (SELECT 1 FROM documents WHERE id='main' AND version=? AND body=?)").bind('order-journal:'+crypto.randomUUID(),body,version+1,nextBody);
 const backup=db.prepare("INSERT OR IGNORE INTO documents(id,body,version) SELECT ?,?,version FROM documents WHERE id='main' AND version=? AND NOT EXISTS(SELECT 1 FROM documents WHERE id=?)").bind(snapshotId,savedBody,version,snapshotId);
 const results=await db.batch([backup,update,journal]);
 return results[1];
}
