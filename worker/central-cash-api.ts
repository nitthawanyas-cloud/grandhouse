import {CASH_START,validDay,cashMode,cashOperating,cashPermissions,cashBranchSetting,centralCountValues,cashReportTotals,cashMoney,countDenominations} from './central-cash-model.js';
import {queueCashAlert,confirmLineDelivery,centralCashLineStatus,queueDailyCashSummary,flushCashAlerts} from './line-delivery.js';
import {validCashImage} from './cash-report-assets.js';
const json=(data:any,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const read=async(db:any,id:string)=>{const row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(id).first();return {version:row?.version||0,body:row?JSON.parse(row.body):null}};
const text=(v:any,n=500)=>String(v||'').trim().slice(0,n);
function checkProof(v:any){if(v!==undefined&&v!==null&&v!==''&&!validCashImage(v))throw Error('รูปหลักฐานต้องเป็น JPEG ขนาดที่ระบบรองรับ');return v||null}
async function put(db:any,id:string,old:any,body:any){
 const backup=db.prepare('INSERT OR IGNORE INTO documents(id,body,version) SELECT ?,body,version FROM documents WHERE id=? AND version=?').bind('cash-version-backup:'+crypto.randomUUID(),id,old.version);
 const write=old.version?db.prepare('UPDATE documents SET body=?,version=version+1 WHERE id=? AND version=?').bind(JSON.stringify(body),id,old.version):db.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,JSON.stringify(body));
 const results=await db.batch([backup,write]);if(results[1].meta.changes!==1)throw Object.assign(Error('ข้อมูลเปลี่ยนจากอีกเครื่อง กรุณาโหลดล่าสุด ร่างที่กรอกยังเก็บอยู่'),{status:409});return old.version+1;
}
export async function centralCash(req:Request,db:any,user:any,branches:any[],env:any,ctx?:any){
 if(user.trial||!['admin','manager','branch'].includes(user.role))return json({error:'ไม่มีสิทธิ์ใช้งานการเงิน'},403);
 const url=new URL(req.url),today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date()),day=url.searchParams.get('date')||today;
 if(!validDay(day))return json({error:'วันที่ไม่ถูกต้อง'},400);
 const settingsDoc=await read(db,'central-cash-settings:v1'),settings=settingsDoc.body||{},permissions=cashPermissions(user,settings),isBranch=user.role==='branch';
 const permitted=branches.filter(b=>!isBranch||b.id===user.branch);
 const branchId=url.searchParams.get('branch')||user.branch,branch=permitted.find(b=>b.id===branchId);
 try{
 if(req.method==='GET'){
  if(url.searchParams.get('report')==='range'){
   if(isBranch||!permissions.includes('report')&&!permissions.includes('approve'))return json({error:'ไม่มีสิทธิ์ดูรายงานทุกสาขา'},403);
   const from=url.searchParams.get('from')||day,to=url.searchParams.get('to')||day;
   if(!validDay(from)||!validDay(to)||from>to||to>today||Date.parse(to)-Date.parse(from)>366*86400000)throw Error('เลือกช่วงรายงานไม่เกิน 366 วันและไม่เกินวันนี้');
   const rows=await db.prepare('SELECT id,body,version FROM documents WHERE id>=? AND id<=?').bind('cash-close:'+from+':','cash-close:'+to+':\uffff').all();
   const records=(rows.results||[]).flatMap((r:any)=>{const e=JSON.parse(r.body).events?.at(-1),bid=r.id.slice(22),b=branches.find(b=>b.id===bid);return e&&b?[{...e,id:bid,name:b.name,date:r.id.slice(11,21),version:r.version}]:[]});
   return json({records,totals:cashReportTotals(records)});
  }
  if(!isBranch&&!permissions.length)return json({error:'ไม่มีสิทธิ์การเงินส่วนกลาง'},403);
  const rows=await Promise.all(permitted.filter(b=>cashOperating(b,day,settings)).map(async b=>{
   const record=await read(db,'cash-close:'+day+':'+b.id),float=await read(db,'cash-float:'+day+':'+b.id),last=record.body?.events?.at(-1),config=cashBranchSetting(b,settings);
   const line=last?.status==='approved'?await centralCashLineStatus(env,day,b.id,record.body?.central?.confirmedVersion||record.version):null;
   return {id:b.id,name:b.name,mode:cashMode(b,day,settings),setting:{...config,lineTarget:undefined},version:record.version,record:record.body||{events:[],central:{}},openingFloat:float.body?.delivered?float.body.amount:null,floatRecord:float.body,line};
  }));
  const nextDay=new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
  const floats=await Promise.all(rows.map(async b=>({branch:b.id,...await read(db,'cash-float:'+nextDay+':'+b.id)})));
  return json({today,day,user:{id:user.id,role:user.role,email:user.email,branch:user.branch},permissions,branches:rows,floats,nextDay,...(!isBranch?{settings:permissions.includes('settings')?settings:undefined,settingsVersion:settingsDoc.version,allBranches:branches.map(b=>({id:b.id,name:b.name,active:b.active}))}:{})});
 }
 if(req.method!=='POST')return json({},405);
 const raw=await req.text();if(raw.length>1600000)return json({error:'ข้อมูลใหญ่เกินไป'},413);const input=JSON.parse(raw);
 if(user.centralEditsLocked)return json({error:'บัญชีนี้ดูข้อมูลได้เท่านั้น'},403);
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('ข้อมูลไม่ถูกต้อง');
 const action=input.action;
 if(action==='settings'){
  if(!permissions.includes('settings'))return json({error:'เฉพาะผู้ดูแลตั้งค่าการเงิน'},403);
  if(input.version!==settingsDoc.version)return json({error:'การตั้งค่าเปลี่ยนจากอีกเครื่อง กรุณาโหลดใหม่'},409);
  const next=structuredClone(settings);next.branches||={};next.roles||={};
  if(input.roleUser){const member=await db.prepare('SELECT id,email,role,branch FROM members WHERE id=?').bind(input.roleUser).first();if(!member||!['admin','manager'].includes(member.role))throw Error('เลือกบัญชีส่วนกลางที่ใช้งานได้');if(!Array.isArray(input.permissions)||input.permissions.some((p:any)=>!['receive','count','approve','edit','report'].includes(p)))throw Error('สิทธิ์ไม่ถูกต้อง');next.roles[text(input.roleUser,160)]=[...new Set(input.permissions)]}
  else{const b=branches.find(b=>b.id===input.branch);if(!b)throw Error('ไม่พบสาขา');const v=input.setting||{};
   if(!['A','B'].includes(v.mode)||!validDay(v.effective)||v.effective<CASH_START)throw Error('เลือกวันที่เริ่มใช้ตั้งแต่ 5 ธันวาคม 2569 และรูปแบบ A หรือ B');
   for(const k of ['openDate','closeDate'])if(v[k]&&!validDay(v[k]))throw Error('วันที่เปิดหรือปิดไม่ถูกต้อง');
   if(v.openDate&&v.closeDate&&v.openDate>v.closeDate)throw Error('วันปิดต้องไม่ก่อนวันเปิด');
   if(v.lineTarget&&!/^C[a-fA-F0-9]{32}$/.test(v.lineTarget))throw Error('LINE Group ID ไม่ถูกต้อง');
   const previous=next.branches[b.id]||{};const config={...previous,rules:[...(previous.rules||[]).filter((r:any)=>r.effective!==v.effective),{effective:v.effective,mode:v.mode}],standardFloat:v.standardFloat===''?null:cashMoney(v.standardFloat),grabEnabled:v.grabEnabled===true,lineManEnabled:v.lineManEnabled===true,openDate:v.openDate||'',closeDate:v.closeDate||'',lineTarget:v.lineTarget||''};
   for(const key of ['grabRate','lineManRate']){const rate=Number(v[key]);if(!Number.isFinite(rate)||rate<0||rate>100)throw Error('ค่าธรรมเนียมต้องอยู่ระหว่าง 0–100%');config[key]=rate}
   next.branches[b.id]=config;
  }
  next.history=[...(settings.history||[]),{at:Date.now(),actor:user.email,actorId:user.id,reason:text(input.reason),before:settings.branches,after:next.branches,rolesBefore:settings.roles,rolesAfter:next.roles}];
  return json({version:await put(db,'central-cash-settings:v1',settingsDoc,next)});
 }
 if(!branch)return json({error:'ไม่มีสิทธิ์เข้าถึงสาขานี้'},403);
 if(!cashOperating(branch,day,settings))throw Error('สาขานี้ไม่ได้เปิดบริการในวันที่เลือก');
 if(cashMode(branch,day,settings)!=='A')throw Error('สาขานี้ใช้ระบบปิดยอดเดิม กรุณาเปิด Cash Control เดิม');
 if(day>today&&!['float'].includes(action))throw Error('ยังรับเงินหรือปิดยอดวันอนาคตไม่ได้');
 const capability=({receive:'receive',stage:'receive',count:'count',approve:'approve',cancel:'edit',closed:'approve',float:'count',retry:'approve',resend:'approve'} as any)[action];
 if(capability&&!permissions.includes(capability))return json({error:'ไม่มีสิทธิ์ทำรายการนี้'},403);
 if(!capability&&!['bag','expense','objection'].includes(action))throw Error('รายการไม่ถูกต้อง');
 if(['bag','expense','objection'].includes(action)&&!isBranch&&!permissions.some(p=>['receive','count','approve'].includes(p)))return json({error:'ไม่มีสิทธิ์'},403);
 if(action==='float'){
  const target=input.targetDay;if(!validDay(target)||target<=day)throw Error('วันใช้เงินทอนต้องเป็นวันถัดไปหรือหลังจากนั้น');
  const id='cash-float:'+target+':'+branch.id,old=await read(db,id);
  if(input.version!==old.version)return json({error:'เงินทอนเปลี่ยนจากอีกเครื่อง กรุณาโหลดใหม่'},409);
  const count=countDenominations(input.denominations),amount=input.mode==='denominations'?count.sum:cashMoney(input.amount);
  if(input.mode==='denominations'&&!Object.keys(count.counts).length)throw Error('กรอกจำนวนธนบัตรและเหรียญ');
  if(input.delivered&&!text(input.recipient))throw Error('ระบุผู้รับเงินทอนก่อนยืนยันนำส่ง');
  const body={amount,counts:count.counts,preparedBy:user.email,preparedAt:Date.now(),recipient:text(input.recipient,160),delivered:input.delivered===true,note:text(input.note),history:[...(old.body?.history||[]),{before:old.body,at:Date.now(),actor:user.email,reason:text(input.reason)}]};
  return json({version:await put(db,id,old,body)});
 }
 const id='cash-close:'+day+':'+branch.id,old=await read(db,id),record=old.body||{events:[],central:{}},last=record.events?.at(-1);
 if(['retry','resend'].includes(action)){
  if(last?.status!=='approved')throw Error('ยืนยันยอดก่อนส่ง LINE');
  if(input.version!==old.version)return json({error:'ยอดเปลี่ยน กรุณาโหลดล่าสุด'},409);
  const version=record.central?.confirmedVersion||old.version;
  const reportImage=checkProof(input.reportImage);
  await queueCashAlert(env,branch,day,last,version,url.origin,reportImage,action==='resend'?{resendId:text(input.requestId,80)}:{});
  const jobId='line-cash-close:'+day+':'+branch.id+':'+version+(action==='resend'?':resend:'+text(input.requestId,80):'');
  return json({line:await confirmLineDelivery(env,jobId)||await centralCashLineStatus(env,day,branch.id,version)});
 }
 if(!/^[a-zA-Z0-9_-]{8,80}$/.test(input.requestId||''))throw Error('รหัสคำขอไม่ถูกต้อง กรุณาโหลดหน้าใหม่');
 const prior=(record.central?.audit||[]).find((e:any)=>e.requestId===input.requestId&&e.actorId===user.id);
 if(prior)return json({version:old.version,duplicate:true});
 if(input.version!==old.version)return json({error:'ข้อมูลเปลี่ยนจากอีกเครื่อง กรุณาโหลดล่าสุด ร่างที่กรอกยังเก็บอยู่'},409);
 record.central||={};const c=record.central,now=Date.now(),before={stage:c.stage,last};
 const reason=text(input.reason);
 if(day<today&&record.events.length&&['count','cancel','closed'].includes(action)&&(!permissions.includes('edit')||!reason))throw Error('แก้รายการย้อนหลังต้องมีสิทธิ์แก้ไขย้อนหลังและระบุเหตุผล');
 if(['count','cancel','closed'].includes(action)&&record.events.some((e:any)=>e.status==='approved')&&(!permissions.includes('edit')||!reason))throw Error('แก้ยอดที่ยืนยันแล้วต้องมีสิทธิ์แก้ไขย้อนหลังและระบุเหตุผล');
 if(action==='bag'||action==='receive'){
  const ref=text(input.ref,100);if(!ref)throw Error('ระบุเลขอ้างอิงถุงเงิน');
  const existing=(c.bags||[]).find((b:any)=>b.ref===ref);
  if(existing?.receivedAt||existing&&action==='bag')throw Error('เลขถุงเงินนี้บันทึกแล้ว');
  if(action==='receive'&&!text(input.sender))throw Error('ระบุผู้ส่งเงิน');
  c.bags=(c.bags||[]).filter((b:any)=>b.ref!==ref);c.bags.push({ref,sender:text(input.sender||user.email,160),receiver:action==='receive'?user.email:null,at:existing?.at||now,receivedAt:action==='receive'?now:null,proof:checkProof(input.proof),note:text(input.note)});
  if(!last||last.status!=='approved')c.stage=action==='receive'?'received':c.stage||'waiting';
 }else if(action==='expense'){
  if(last?.status==='approved')throw Error('ยอดยืนยันแล้ว กรุณาแจ้งข้อทักท้วงเพื่อให้ส่วนกลางแก้ไข');
  const ref=text(input.ref,160),amount=cashMoney(input.amount);if(!ref||!amount)throw Error('ระบุรายการและค่าใช้จ่ายมากกว่า 0');
  if(c.count){c.count.stale=true;c.stage='awaiting_count'}c.expenses||=[];c.expenses.push({id:input.requestId,ref,amount,proof:checkProof(input.proof),note:text(input.note),actor:user.email,at:now});
 }else if(action==='objection'){
  if(!text(input.note))throw Error('ระบุข้อทักท้วง');c.objections||=[];c.objections.push({at:now,actor:user.email,note:text(input.note),proof:checkProof(input.proof)});
 }else if(action==='stage'){
  if(last?.status==='approved')throw Error('ยอดนี้ยืนยันแล้ว');if(!['awaiting_count','counting'].includes(input.stage))throw Error('สถานะไม่ถูกต้อง');c.stage=input.stage;
 }else if(action==='count'){
  const values=centralCountValues(input.values,cashBranchSetting(branch,settings));
  c.count={values,expenseSnapshotIds:(c.expenses||[]).map((e:any)=>e.id),by:user.email,actorId:user.id,at:now,note:text(input.note),proof:checkProof(input.proof)||c.count?.proof||null};c.stage='counted';
  record.events.push({action:'central-count',source:'central-count',status:'submitted',values,actor:user.email,actorId:user.id,at:now,note:text(input.note),reason,correctsEventAt:last?.at});
 }else if(action==='approve'){
  if(!c.count||c.count.stale||last?.status!=='submitted')throw Error('ตรวจนับและบันทึกยอดก่อนยืนยัน');
  const count=c.count;c.stage='approved';c.confirmedVersion=old.version+1;
  record.events.push({action:'central-approve-count',source:'central-count',status:'approved',values:count.values,actor:user.email,actorId:user.id,countedBy:count.by,at:now,note:count.note,approvedByCentral:true,corrected:record.events.some((e:any)=>e.status==='approved')});
 }else if(action==='closed'){
  c.stage='closed';record.events.push({action:'central-closed',source:'central-count',status:'approved',values:{cashSales:0,transferSales:0,expenses:0,depositCash:0,counted:0},actor:user.email,actorId:user.id,at:now,note:text(input.note)||'ปิดร้าน / ไม่มีการขาย',reason});
 }else if(action==='cancel'){
  if(!reason)throw Error('ระบุเหตุผลการลบรายการ');c.stage='canceled';record.events.push({action:'central-cancel',source:'central-count',status:'canceled',values:last?.values||{},actor:user.email,actorId:user.id,at:now,note:reason});
 }
 c.audit||=[];c.audit.push({at:now,actor:user.email,actorId:user.id,action,requestId:input.requestId,reason,before,after:{stage:c.stage,last:record.events.at(-1)}});
 // Back up all existing cash records once before the new system first writes business data.
 await db.prepare("INSERT OR IGNORE INTO documents(id,body,version) SELECT 'cash-cutover-backup:v1:'||id,body,version FROM documents WHERE id LIKE 'cash-close:%'").run();
 const version=await put(db,id,old,record);let line;
 if(action==='approve'){
  try{const e=record.events.at(-1);await queueCashAlert(env,branch,day,e,version,url.origin,checkProof(input.reportImage));line=await confirmLineDelivery(env,'line-cash-close:'+day+':'+branch.id+':'+version)||await centralCashLineStatus(env,day,branch.id,version);const queued=await queueDailyCashSummary(env,branches,day,url.origin);if(queued&&ctx?.waitUntil)ctx.waitUntil(flushCashAlerts(env))}catch(error){line={status:'failed',error:'บันทึกและยืนยันยอดแล้ว แต่ส่ง LINE ไม่สำเร็จ: '+String(error.message||error)}}
 }
 return json({version,line});
 }catch(error){return json({error:error instanceof Error?error.message:'ข้อมูลไม่ถูกต้อง'},error.status||400)}
}
