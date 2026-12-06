export const amountFields=['float','cashSales','transferSales','expenses','envelope','counted','bank','nextFloat','currentFloat'];

function parseCashAmount(raw){
 if(typeof raw!=='string'||!/^\d{1,8}(\.\d{1,2})?$/.test(raw))throw Error('กรุณากรอกยอดเงินเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง');
 return Math.round(Number(raw)*100);
}

export function cashTotals(v){
 return {
  expectedCash:v.float+v.cashSales-v.expenses-v.envelope,
  cashDiff:v.counted-(v.float+v.cashSales-v.expenses-v.envelope),
  transferDiff:v.transferCheckMode==='recorded-channels'?0:v.bank-v.transferSales
 };
}

export function parseExpenseLines(lines){
 if(!Array.isArray(lines)||lines.length>100)throw Error('เพิ่มค่าใช้จ่ายได้ไม่เกิน 100 รายการ');
 const result=lines.map(line=>{
  const amount=parseCashAmount(line?.amount??'0');
  const ref=typeof line?.ref==='string'?line.ref.trim().slice(0,160):'';
  const note=typeof line?.note==='string'?line.note.trim().slice(0,240):'';
  if(amount&&!ref)throw Error('กรุณาระบุชื่อรายการค่าใช้จ่าย');
  return {amount,ref,note};
 }).filter(line=>line.amount||line.ref||line.note);
 if(result.reduce((sum,line)=>sum+line.amount,0)>9999999999)throw Error('ยอดค่าใช้จ่ายรวมเกินขอบเขต');
 return result;
}

// Historical amounts are imported by central staff, not a second-person cash count.
export function saveHistoricalCashClose(record,input,user,day,today,now=Date.now()){
 if(!['admin','manager'].includes(user.role)||user.centralEditsLocked)throw Error('ไม่มีสิทธิ์บันทึกยอดย้อนหลัง');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||day>=today)throw Error('เลือกวันที่ย้อนหลัง ก่อนวันนี้เท่านั้น');
 const previous=record?.events?.at(-1);
 if(previous&&previous.source!=='central-history')throw Error('วันนี้มีข้อมูลจากสาขาแล้ว กรุณาตรวจหรือแก้ผ่านขั้นตอนปิดยอดเดิม');
 const note=typeof input.note==='string'?input.note.trim().slice(0,500):'';
 const raw=input.values||{},values={historical:true};
 for(const key of ['cashSales','transferSales','splitSales','grabSales','lineManSales'])values[key]=parseCashAmount(raw[key]??'0');
 values.lineManBasis=raw.lineManBasis==='gross'?'gross':'net';
 values.lineManFee=values.lineManBasis==='net'?0:Math.round(values.lineManSales*322/1000);
 values.expenseLines=parseExpenseLines(raw.expenseLines||[]);
 values.expenses=values.expenseLines.reduce((sum,line)=>sum+line.amount,0);
 values.expenseRef=values.expenseLines.map(line=>line.ref).join(' / ');
 // Leave old cash-count fields absent: historical sales do not prove a drawer count.
 if(raw.currentFloat!==undefined&&raw.currentFloat!=='')values.currentFloat=parseCashAmount(raw.currentFloat);
 const event={action:'historical',status:'approved',source:'central-history',maker:previous?.maker||user.id,actor:user.email,actorId:user.id,at:now,values,note,edited:!!previous};
 return {events:[...(record?.events||[]),event]};
}

// Central entry uses the familiar sales sheet and is final after a single save.
// This records supplied sales totals; it does not assert a physical cash count or a POS reconciliation.
export function saveCentralCashSummary(record,input,user,permissions=[],setting={},now=Date.now()){
 if(!['admin','manager'].includes(user.role)||user.centralEditsLocked||!permissions.some(p=>['count','edit'].includes(p)))throw Error('ไม่มีสิทธิ์บันทึกยอดส่วนกลาง');
 const previous=record?.events?.at(-1),raw=input.values||{},values={closeMode:'summary',transferCheckMode:'recorded-channels'};
 for(const key of ['cashSales','transferSales','splitSales','grabSales','lineManSales','currentFloat'])values[key]=parseCashAmount(raw[key]??(['cashSales','transferSales','currentFloat'].includes(key)?'':'0'));
 values.expenseLines=parseExpenseLines(raw.expenseLines||[]);values.expenses=values.expenseLines.reduce((sum,line)=>sum+line.amount,0);values.expenseRef=values.expenseLines.map(line=>line.ref).join(' / ');
 values.lineManBasis=raw.lineManBasis==='net'?'net':'gross';
 values.lineManFee=values.lineManBasis==='net'?0:Math.round(values.lineManSales*(setting.lineManRate??32.2)/100);
 values.grabFee=Math.round(values.grabSales*(setting.grabRate??0)/100);
 const event={action:'central-record',source:'central-summary',status:'approved',maker:user.id,actor:user.email,actorId:user.id,at:now,values,note:String(input.note||'').trim().slice(0,500),edited:!!previous,approvedByCentral:true,reviewMode:'central-sales-entry',...(previous?{correctsEventAt:previous.at,beforeValues:previous.values,previousStatus:previous.status}:{})};
 return {...(record||{}),events:[...(record?.events||[]),event]};
}

export function updateCashClose(record,input,user,now=Date.now()){
 const {action}=input;
 const role=user.role;
 const previous=record?.events.at(-1);
 const submittedBy=record?.events?.findLast(e=>['submit','adjust'].includes(e.action))?.actor||previous?.actor;
 if(previous?.source==='central-history')throw Error('แก้รายการนี้ผ่านหน้าบันทึกยอดย้อนหลัง');
 if(action==='central-approve'){
  if((!['admin','manager'].includes(role)&&!user.centralBranchView)||user.centralEditsLocked)throw Error('เฉพาะส่วนกลางที่มีสิทธิ์แก้ไข');
  if((user.centralBranchView||previous?.performedByCentral)&&previous?.maker===user.id)throw Error('ให้ผู้ตรวจอีกบัญชียืนยันยอด');
  if(!previous||previous.status!=='submitted')throw Error('ยืนยันแทนได้เฉพาะยอดที่สาขาส่งมาและรอยืนยัน');
  return {events:[...(record?.events||[]),{action,status:'approved',maker:previous.maker,actor:user.email,actorId:user.id,at:now,values:previous.values,note:String(input.note||'').trim().slice(0,500),submittedBy:previous.submittedBy||submittedBy,approvedByCentral:true,reviewMode:'central-delegated'}]};
 }
 const editing=action==='count'||action==='submit'||action==='adjust';
 const note=typeof input.note==='string'?input.note.trim().slice(0,500):'';
 let values,status,maker;
 if(editing&&input.values?.closeMode==='summary'){
  if(user.centralEditsLocked)throw Error('ไม่มีสิทธิ์แก้ไขยอด');
  if(action==='adjust'){
   if(!previous||previous.status==='draft'||!(['admin','manager'].includes(role)||role==='branch'&&['submitted','approved'].includes(previous.status)))throw Error('แก้ไขได้เฉพาะยอดที่ส่งแล้วและมีสิทธิ์เข้าถึง');
  }else if(role!=='branch'||previous&&previous.status!=='draft')throw Error('ส่งยอดแล้ว กรุณาใช้แก้ไขยอดที่ส่งมา');
  const raw=input.values;values={closeMode:'summary',transferCheckMode:'recorded-channels'};
  for(const key of ['cashSales','transferSales','splitSales','grabSales','lineManSales','currentFloat'])values[key]=parseCashAmount(raw[key]??(key==='cashSales'||key==='transferSales'||key==='currentFloat'?'':'0'));
  values.expenseLines=parseExpenseLines(raw.expenseLines||[]);
  values.expenses=values.expenseLines.reduce((sum,line)=>sum+line.amount,0);
  values.expenseRef=values.expenseLines.map(line=>line.ref).join(' / ');
  values.lineManFee=Math.round(values.lineManSales*322/1000);
  // Sales confirmation is not an independent physical drawer count.
  return {events:[...(record?.events||[]),{action,status:action==='count'?'draft':'submitted',maker:user.id,actor:user.email,actorId:user.id,at:now,values,note:'',reviewMode:'sales-summary',...(user.centralBranchView?{performedByCentral:true}:{}),...(action==='adjust'?{correctsEventAt:previous.at,previousStatus:previous.status}: {})}]};
 }
 if(editing){
  if(action==='adjust'){
   if(role!=='admin'||!previous||previous.status==='draft'||!note)throw Error('เฉพาะเจ้าของระบบที่แก้ยอดหลังส่งได้ และต้องระบุเหตุผล');
  }else if(role!=='branch'||previous&&previous.status!=='draft')throw Error('ส่งยอดแล้ว กรุณาติดต่อเจ้าของระบบหากต้องการแก้ไข');
  values={};
  const inputValues=input.values||{};
  for(const key of amountFields){
   if(key==='expenses'&&Array.isArray(inputValues.expenseLines)||key==='bank'&&inputValues.closeMode==='simple')continue;
   values[key]=parseCashAmount(inputValues[key]);
  }
  for(const key of ['splitSales','grabSales','lineManSales'])values[key]=parseCashAmount(inputValues[key]??'0');
  if(inputValues.closeMode==='simple'){values.transferCheckMode='recorded-channels';values.bank=values.transferSales+values.splitSales;}
  values.lineManFee=Math.round(values.lineManSales*322/1000);
  for(const key of ['envelopeRef','expenseRef','nextSeal'])values[key]=String(inputValues[key]||'').trim().slice(0,160);
  if(Array.isArray(inputValues.expenseLines)){
   values.expenseLines=parseExpenseLines(inputValues.expenseLines);
   values.expenses=values.expenseLines.reduce((sum,line)=>sum+line.amount,0);
   values.expenseRef=values.expenseLines.map(line=>line.ref).join(' / ');
  }
  if(values.envelope&&!values.envelopeRef||values.expenses&&!values.expenseRef||(values.nextFloat||values.currentFloat)&&!values.nextSeal)throw Error('กรุณากรอกเลขซอง เลขเอกสาร หรือรหัสผนึกตามยอดที่ระบุ');
  if(values.currentFloat>values.counted)throw Error('เงินทอนปัจจุบันต้องไม่เกินเงินสดที่นับได้ในลิ้นชัก');
  if(values.nextFloat>values.counted)throw Error('เงินทอนวันถัดไปต้องไม่เกินเงินสดที่นับได้ในลิ้นชัก');
  const totals=cashTotals(values);
  if(action!=='count'&&(totals.cashDiff||totals.transferDiff||values.currentFloat!==values.nextFloat)&&!note)throw Error('กรุณาระบุสาเหตุที่ยอดเงินต่าง');
  status=action==='count'?'draft':'submitted';
  maker=user.id;
 }else if(action==='approve'){
  if(!previous||previous.status!=='submitted'||previous.maker===user.id||!['branch','admin','manager'].includes(role)||user.centralEditsLocked)throw Error('ให้ผู้ตรวจอีกบัญชียืนยันยอด');
  values=previous.values;
  status='approved';
  maker=previous.maker;
 }else throw Error('รายการไม่ถูกต้อง');
 return {events:[...(record?.events||[]),{action,status,maker,actor:user.email,actorId:user.id,at:now,values,note,...(user.centralBranchView?{performedByCentral:true}:{}),...(action==='approve'?{submittedBy:previous.submittedBy||submittedBy,reviewMode:'summary-confirmation'}:{})}]};
}
