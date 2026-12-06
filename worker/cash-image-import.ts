import rows from './cash-image-import.json' with {type:'json'};
import {saveHistoricalCashClose} from './cash-close.js';
export async function importCashImages(db:any,user:any,branches:any[]){
 const key='cash-image-import:2026-11-17:seven-branches:v2';const done=await db.prepare('SELECT body FROM documents WHERE id=?').bind(key).first();if(done)return JSON.parse(done.body);
 const result:any={imported:0,existing:0,conflicts:[],warnings:rows.filter(r=>r.warning).map(r=>r.warning)};
 result.warnings.push('แกรนด์ปาร์ค 2/11: ใช้ค่าใช้จ่าย 179 บาทตามช่องจำนวนเงิน เก็บรายละเอียดที่ไม่ตรงกันไว้ในหมายเหตุ');
 for(const input of rows){const branch=branches.find(b=>b.name.trim()===input.branchName);if(!branch){result.conflicts.push(input.branchName+' '+input.date+' ไม่พบสาขา');continue}const id='cash-close:'+input.date+':'+branch.id,old=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(id).first();if(old){const last=JSON.parse(old.body).events?.at(-1),v=last?.values||{},same=['cashSales','transferSales','splitSales','grabSales','lineManSales'].every(k=>(v[k]||0)===Number(input.values[k])*100)&&(v.expenses||0)===Number(input.values.expenseLines[0].amount)*100&&(input.values.lineManBasis!=='net'||v.lineManBasis==='net');result.existing++;if(!same)result.conflicts.push(input.branchName+' '+input.date+' มีข้อมูลเดิมต่างกัน ไม่เขียนทับ');continue}
 const doc=saveHistoricalCashClose(null,{values:input.values,note:'นำเข้าจากภาพยอดย้อนหลัง พฤศจิกายน 2569'+(input.warning?' · '+input.warning:'')},user,input.date,'2026-11-17');doc.imageImport=key;const saved=await db.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,JSON.stringify(doc)).run();if(saved.meta.changes===1)result.imported++;else result.conflicts.push(input.branchName+' '+input.date+' มีการบันทึกพร้อมกัน ไม่เขียนทับ');
 }
 await db.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(key,JSON.stringify(result)).run();return result;
}
