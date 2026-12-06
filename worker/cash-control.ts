import {cashMode,cashPermissions,cashBranchSetting} from './central-cash-model.js';
import {validCashImage} from './cash-report-assets.js';
import {monthlyCashModel} from './monthly-cash-report.js';
import {readExpenseNames,rememberExpenseNames,mergeExpenseNames,expenseChoices} from './cash-expense-names.js';
import {defaultCashColumns,validateCashColumns} from './cash-columns.js';
import {queueCashAlert,queueDailyCashSummary,flushCashAlerts,sendMonthlyCashReport} from './line-delivery.js';
import {updateCashClose,saveHistoricalCashClose,saveCentralCashSummary} from './cash-close.js';

const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});

export async function cashControl(req:Request,db:any,user:any,branches:any[],env?:any,ctx?:any){
 if(user.trial||String(user.id).startsWith('trial-'))return json({error:'Cash Control ใช้กับบัญชีพนักงานที่ได้รับอนุมัติ'},403);
 const url=new URL(req.url),day=url.searchParams.get('date')||'';
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||day>today)return json({error:'วันที่ไม่ถูกต้อง'},400);
 if(req.method==='POST'&&['month-image','month-send'].includes(url.searchParams.get('report')||'')){
  if(!['admin','manager'].includes(user.role)||user.centralEditsLocked)return json({error:'เฉพาะส่วนกลางที่มีสิทธิ์แก้ไข'},403);
  const month=url.searchParams.get('month')||'';if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month>today.slice(0,7))return json({error:'เดือนไม่ถูกต้อง'},400);
  const rows=await db.prepare('SELECT id,body,version FROM documents WHERE id LIKE ?').bind('cash-close:'+month+'-%').all();
  const records=(rows.results||[]).flatMap((r:any)=>{const e=JSON.parse(r.body).events?.at(-1);return e?[{id:r.id.slice(22),status:e.status,values:e.values}]:[]});if(!records.some(r=>r.status==='approved'))return json({error:'ยังไม่มียอดที่ยืนยันแล้วในเดือนนี้'},400);
  const model=monthlyCashModel(records,branches,month);
  if(!model.groups.length)return json({error:'เดือนนี้ยังไม่มียอดที่จะแสดงในรายงาน'},400);
  const snapshot=JSON.stringify(model);
  if(url.searchParams.get('report')==='month-image')return json({model,snapshot});
  try{
   const {images,snapshot:submitted}=await req.json() as any;
   if(submitted!==snapshot)return json({error:'ยอดเปลี่ยนแล้ว กรุณากดส่งใหม่'},409);
   return json(await sendMonthlyCashReport(env,month,snapshot,images,url.origin));
  }catch(e){return json({error:e.message},400)}
 }
 const financialSettingsRow=await db.prepare('SELECT body FROM documents WHERE id=?').bind('central-cash-settings:v1').first();
 const financialSettings=financialSettingsRow?JSON.parse(financialSettingsRow.body):{},financialPermissions=cashPermissions(user,financialSettings);
 const centralEntryAllowed=(b:any,entryDay=day)=>['admin','manager'].includes(user.role)&&!user.centralEditsLocked&&cashMode(b,entryDay,financialSettings)==='A'&&financialPermissions.some(p=>['count','edit'].includes(p));
 const allowed=branches.filter(b=>b.active!==false&&(user.role!=='branch'||b.id===user.branch));
 const branch=url.searchParams.get('branch')||user.branch;
 const key=(id:string)=>'cash-close:'+day+':'+id;
 const readColumns=async(id:string,month:string)=>{
  const r=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind('cash-columns:'+month+':'+id).first();
  const permitted=defaultCashColumns(month,branches.find(b=>b.id===id)?.name);return {columns:r?JSON.parse(r.body).columns.filter(k=>permitted.includes(k)):permitted,version:r?.version||0};
 };
 if(req.method==='GET'&&['month','ledger'].includes(url.searchParams.get('report')||'')){
  const ledger=url.searchParams.get('report')==='ledger';
  if(user.role==='branch')return json({error:'เฉพาะผู้ดูแลเว็บกลาง'},403);
  const month=url.searchParams.get('month')||day.slice(0,7);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!ledger&&month>today.slice(0,7))return json({error:'เดือนไม่ถูกต้อง'},400);
  const rows=await db.prepare('SELECT id,body,version FROM documents WHERE id LIKE ?').bind('cash-close:'+month+'-%').all();
  const records=(rows.results||[]).flatMap((row:any)=>{
   const date=row.id.slice(11,21),id=row.id.slice(22),last=JSON.parse(row.body).events?.at(-1);
   const branch=branches.find(b=>b.id===id);
   return branch&&last&&(ledger||last.status==='approved')?[{date,id,name:branch.name,values:last.values,status:last.status,source:last.source||'branch',actor:last.actor,at:last.at,note:last.note,version:row.version||0}]:[];
  });
  const columns=ledger?Object.fromEntries(await Promise.all(allowed.map(async b=>[b.id,await readColumns(b.id,month)]))):undefined;
  const expenseNames=await expenseChoices(db,records.flatMap((r:any)=>r.values?.expenseLines||[]));
  const centralEntryDates=ledger?Object.fromEntries(allowed.map(b=>[b.id,Array.from({length:new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate()},(_,i)=>month+'-'+String(i+1).padStart(2,'0')).filter(d=>d<=today&&centralEntryAllowed(b,d))])):undefined;
  return json({month,records,columns,expenseNames,centralEntryDates});
 }
 if(req.method==='GET'){
  const results=await Promise.all(allowed.map(async b=>{
   const row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(key(b.id)).first();
   return {id:b.id,name:b.name,centralEntry:centralEntryAllowed(b),cashMode:cashMode(b,day,financialSettings),financialSetting:cashBranchSetting(b,financialSettings),columns:(await readColumns(b.id,day.slice(0,7))).columns,version:row?.version||0,events:row?JSON.parse(row.body).events:[]};
  }));
  const expenseNames=await expenseChoices(db,results.flatMap((r:any)=>r.events?.at(-1)?.values?.expenseLines||[]));
  return json({expenseNames,user:{id:user.id,role:user.role,email:user.email,staffType:user.staffType||'regular',allowedBranches:user.role==='branch'?(user.allowedBranches||[]):[],branch:user.branch,...(user.centralBranchView?{centralBranchView:true}:{}),centralEditsLocked:user.centralEditsLocked===true},branches:results});
 }
 if(req.method!=='POST')return json({},405);
 if(!allowed.some(b=>b.id===branch))return json({error:'ไม่มีสิทธิ์เข้าถึงสาขานี้'},403);
 const raw=await req.text();
 if(raw.length>1200000)return json({error:'ข้อมูลยาวเกินไป'},413);
 let input:any;
 try{input=JSON.parse(raw)}catch{return json({error:'ข้อมูลไม่ถูกต้อง'},400)}
 if(!input||typeof input!=='object'||Array.isArray(input))return json({error:'ข้อมูลไม่ถูกต้อง'},400);
 const selectedBranch=branches.find(b=>b.id===branch),mode=cashMode(selectedBranch,day,financialSettings);
 if(input.action==='central-record'&&!centralEntryAllowed(selectedBranch))return json({error:'ไม่มีสิทธิ์บันทึกยอดส่วนกลางสำหรับสาขาและวันที่นี้'},403);
 if(input.action!=='columns'&&input.action!=='central-record'&&mode==='A')return json({error:'สาขานี้ใช้ส่วนกลางตรวจนับและปิดยอด พนักงานไม่ต้องส่งยอด เปิดเมนูการเงินส่วนกลางเพื่อทำรายการ'},403);
 if(input.reportImage!==undefined&&!validCashImage(input.reportImage))return json({error:'ภาพรายงานไม่ถูกต้อง'},400);
 if(input.action==='columns'){
  let columns;try{columns=validateCashColumns(input,user,branches.find(b=>b.id===branch)?.name)}catch(e){return json({error:e instanceof Error?e.message:'ข้อมูลไม่ถูกต้อง'},400)}
  const id='cash-columns:'+input.month+':'+branch;
  const old=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(id).first();
  if(input.version!==(old?.version||0))return json({error:'คอลัมน์เปลี่ยนจากอีกเครื่อง กรุณาโหลดตารางล่าสุด'},409);
  const entry={columns,actor:user.email,actorId:user.id,at:Date.now()};
  const body=JSON.stringify({...entry,history:[...(old?JSON.parse(old.body).history||[]:[]),entry]});
  const result=old?await db.prepare('UPDATE documents SET body=?,version=version+1 WHERE id=? AND version=?').bind(body,id,old.version).run():await db.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,body).run();
  if(result.meta.changes!==1)return json({error:'คอลัมน์เปลี่ยนจากอีกเครื่อง กรุณาโหลดตารางล่าสุด'},409);
  return json({columns,version:(old?.version||0)+1});
 }
 const id=key(branch),row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(id).first();
 const current=row?JSON.parse(row.body):null;
 // An approval image can be regenerated during a retry. It is not part of the business action.
 const payload=JSON.stringify([user.id,input.version,input.action,input.values,input.note]);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
 const fingerprint=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 if(current?.events?.some(event=>event.requestFingerprint===fingerprint)){
  return json({version:row.version,events:current.events,duplicate:true});
 }
 let next;
 try{
  if(input.version!==(row?.version||0))return json({error:'มีการบันทึกจากอีกเครื่อง กรุณาโหลดข้อมูลล่าสุด'},409);
  next=input.action==='central-record'
   ?saveCentralCashSummary(current,input,user,financialPermissions,cashBranchSetting(selectedBranch,financialSettings))
   :input.action==='historical'
   ?saveHistoricalCashClose(current,input,user,day,today)
   :updateCashClose(current,input,user);
 }catch(e){return json({error:e instanceof Error?e.message:'ข้อมูลไม่ถูกต้อง'},400)}
 const event=next.events.at(-1);
 event.requestFingerprint=fingerprint;
 if(input.action==='central-record'&&next.central){next.central={...next.central,stage:'approved',confirmedVersion:(row?.version||0)+1}}
 const backup=row?db.prepare('INSERT INTO documents(id,body,version) SELECT ?,body,version FROM documents WHERE id=? AND version=?').bind('cash-version-backup:'+crypto.randomUUID(),id,row.version):null;
 const write=row
  ?await db.prepare('UPDATE documents SET body=?,version=version+1 WHERE id=? AND version=?').bind(JSON.stringify(next),id,row.version)
  :await db.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,JSON.stringify(next));
 const result=backup?(await db.batch([backup,write]))[1]:await write.run();
 if(result.meta.changes!==1){
  const latest=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(id).first();
  const events=latest?JSON.parse(latest.body).events:[];
  if(events.some(event=>event.requestFingerprint===fingerprint))return json({version:latest.version,events,duplicate:true});
  return json({error:'มีการบันทึกจากอีกเครื่อง กรุณาโหลดข้อมูลล่าสุด'},409);
 }
 const version=(row?.version||0)+1;
 let lineWarning,expenseWarning;
 try{if(!await rememberExpenseNames(db,event.values?.expenseLines,user))expenseWarning='บันทึกยอดแล้ว แต่จำชื่อค่าใช้จ่ายใหม่ไม่สำเร็จ'}catch{expenseWarning='บันทึกยอดแล้ว แต่จำชื่อค่าใช้จ่ายใหม่ไม่สำเร็จ'}
 if(env&&event.status==='approved'&&['approve','central-approve','central-record'].includes(event.action)){
  try{
   const queued=await queueCashAlert(env,allowed.find(b=>b.id===branch),day,event,version,url.origin,input.reportImage);
   const summaryQueued=await queueDailyCashSummary(env,branches,day,url.origin);
   if(queued||summaryQueued){
    const sending=flushCashAlerts(env).catch(()=>({sent:0,failed:1}));
    if(ctx?.waitUntil)ctx.waitUntil(sending);
    else await sending;
   }
  }catch{lineWarning='บันทึกยอดแล้ว แต่ยังส่งภาพรายงานเข้า LINE ไม่สำเร็จ กรุณาตรวจการเชื่อมต่อและภาพรายงาน'}
 }
 return json({version,events:next.events,lineWarning,expenseWarning});
}
