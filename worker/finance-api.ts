import {allocationScopeFunds} from './finance-operations.js';
import {cancelFinanceMany,saveFinanceCashCheck} from './finance-operations.js';
import {financeFunds,allocateFinance,allocateFinanceBatch,cancelFinance} from './finance-ledger.js';
const json=(v:any,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}});
export async function financeApi(req:Request,db:any,user:any,branches:any[]){
 if(!['admin','manager'].includes(user.role)||user.trial)return json({error:'เฉพาะส่วนกลาง'},403);
 const key='finance-allocation:v1';let row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(key).first();
 if(!row)return json({error:'ไม่พบข้อมูลจัดสรรเดิม กรุณาให้ผู้ดูแลตรวจสอบข้อมูลสำรอง ระบบจะไม่สร้างยอดตั้งต้นทับอัตโนมัติ'},503);
 const ledger=JSON.parse(row.body);const rows=await db.prepare('SELECT id,body,version FROM documents WHERE id LIKE ?').bind('cash-close:%').all();
 const records=(rows.results||[]).flatMap((r:any)=>{const e=JSON.parse(r.body).events?.at(-1),id=r.id.slice(22),branch=branches.find(b=>b.id===id);return e&&branch?[{id,date:r.id.slice(11,21),name:branch.name,status:e.status,values:e.values}]:[]});const funds=financeFunds(ledger,records);
 if(req.method==='GET')return json({version:row.version,ledger,funds,userId:user.id,branches:branches.map(b=>({id:b.id,name:b.name,active:b.active})),canEdit:!user.centralEditsLocked});
 if(req.method!=='POST')return json({},405);if(user.centralEditsLocked)return json({error:'บัญชีนี้ดูข้อมูลได้อย่างเดียว'},403);
 const raw=await req.text();if(raw.length>64000)return json({error:'ข้อมูลยาวเกินไป'},413);let input;try{input=JSON.parse(raw)}catch{return json({error:'ข้อมูลไม่ถูกต้อง'},400)}
 if(['allocate','allocate-batch'].includes(input.action)&&ledger.allocations.some(a=>a.id===input.requestId||a.batchId===input.requestId))return json({saved:true,duplicate:true});
 if(input.action==='cancel-many'&&(ledger.cancellationBatches||[]).some(b=>b.id===input.requestId))return json({saved:true,duplicate:true,result:ledger.cancellationBatches.find(b=>b.id===input.requestId)});
 if(input.action==='cash-check-save'&&(ledger.cashChecks||[]).some(c=>(c.requestIds||[]).includes(input.requestId)))return json({saved:true,duplicate:true});
 if(input.version!==row.version)return json({error:'มีข้อมูลเปลี่ยนจากอีกเครื่อง กรุณาโหลดล่าสุดก่อนจัดสรร'},409);
 let next;try{const allocationFunds=['allocate','allocate-batch'].includes(input.action)?allocationScopeFunds(funds,input):funds;if(input.action==='allocate')next=allocateFinance(ledger,allocationFunds,input,user,new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date()));else if(input.action==='allocate-batch')next=allocateFinanceBatch(ledger,allocationFunds,input,user,new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date()));else if(input.action==='cancel')next=cancelFinance(ledger,input,user);else if(input.action==='cancel-many')next=cancelFinanceMany(ledger,input,user,new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'}));else if(input.action==='cash-check-save')next=saveFinanceCashCheck(ledger,input,user,branches,new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'}));else throw Error('คำสั่งไม่ถูกต้อง')}catch(e){return json({error:e.message},400)}
 const backupId='finance-backup:'+crypto.randomUUID();const results=await db.batch([
 db.prepare('INSERT INTO documents(id,body,version) SELECT ?,body,version FROM documents WHERE id=? AND version=?').bind(backupId,key,row.version),
 db.prepare('UPDATE documents SET body=?,version=version+1 WHERE id=? AND version=?').bind(JSON.stringify(next),key,row.version)
 ]);if(results[1].meta.changes!==1)return json({error:'มีข้อมูลเปลี่ยนจากอีกเครื่อง กรุณาโหลดล่าสุด'},409);
 await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(user.id,'finance:'+input.action+':'+(input.requestId||input.id||''),new Date().toISOString()).run();
 return json({saved:true,version:row.version+1,...(input.action==='cancel-many'?{result:next.cancellationBatches.at(-1)}:{})});
}
