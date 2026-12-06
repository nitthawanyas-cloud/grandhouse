import {byteSize,digest,packDocument,unpackDocument} from './storage-codec.js';
// Only retired automatic requisition jobs. OA credentials, cash, shipment and market notices are excluded.
export async function clearRetiredLineHistory(db,actor){
 const rows=await db.prepare("SELECT id,body,version FROM documents WHERE id LIKE 'line-new-order:%' ORDER BY id LIMIT 25").all();
 if(!rows.results.length)return {cleared:0,hasMore:false,restoreVerified:true};
 const original=JSON.stringify({format:'grand-house-retired-line-history-v1',actor,at:new Date().toISOString(),rows:rows.results});
 const packed=await packDocument(original),sha256=await digest(original),id='retired-line-archive:'+crypto.randomUUID();
 await db.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1)').bind(id,packed).run();
 const saved=await db.prepare('SELECT body FROM documents WHERE id=?').bind(id).first();
 if(await unpackDocument(saved.body)!==original)throw Error('ตรวจสำเนาประวัติ LINE ไม่ผ่าน หยุดล้าง');
 const commands=rows.results.map(row=>db.prepare("DELETE FROM documents WHERE id=? AND id LIKE 'line-new-order:%' AND version=? AND body=?").bind(row.id,row.version,row.body));
 const result=await db.batch(commands);const cleared=result.reduce((n,r)=>n+(r.meta?.changes||0),0);
 await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(actor,'clear-retired-line-jobs:'+id+':'+cleared+':'+sha256,new Date().toISOString()).run();
 const remaining=await db.prepare("SELECT COUNT(*) AS count FROM documents WHERE id LIKE 'line-new-order:%'").first();
 return {cleared,remaining:remaining.count,hasMore:remaining.count>0,archiveId:id,restoreVerified:true,sha256,originalBytes:rows.results.reduce((n,r)=>n+byteSize(r.body),0),archivedBytes:byteSize(packed),preserved:['LINE OA credentials','cash notifications','shipment notifications','market notifications','shared report images']};
}
