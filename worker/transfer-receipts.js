import {commitOrderState} from './order-durability.js';

const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const validQuantity=q=>Number.isFinite(q)&&q>=0&&q<=1000000;
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const central=user=>['admin','manager'].includes(user.role);
const rounded=q=>Number(q.toPrecision(14));

function reservedReturns(returns,transferId){
 const reserved=new Map();
 for(const entry of returns){
  if(entry.transferId!==transferId)continue;
  for(const item of entry.items)reserved.set(item.line,rounded((reserved.get(item.line)||0)+item.qty));
 }
 return reserved;
}

export async function transferReceiptApi(req,db,user){
 if(req.method!=='POST')return json({},405);
 if(user.trial||String(user.id).startsWith('trial-')||user.centralEditsLocked||(!central(user)&&user.role!=='branch'))return json({error:'บัญชีนี้ไม่มีสิทธิ์จัดการรายการโอน'},403);
 let input;
 try{
  const raw=await req.text();
  if(raw.length>50000)return json({error:'รายการใหญ่เกินไป'},413);
  input=JSON.parse(raw);
 }catch{return json({error:'ข้อมูลไม่ถูกต้อง'},400)}
 if(!input||!['correct','return','receive-return'].includes(input.action)||typeof input.id!=='string')return json({error:'ตรวจสอบรายการและการดำเนินการ'},400);
 if(input.action==='receive-return'&&!central(user))return json({error:'เฉพาะเว็บกลางยืนยันรับเข้าออฟฟิศ'},403);
 const quantities=input.quantities;
 if(!Array.isArray(quantities)||quantities.length>500||quantities.some(q=>!validQuantity(q)))return json({error:'ตรวจสอบจำนวนสินค้า'},400);

 for(let attempt=0;attempt<4;attempt++){
  const row=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();
  if(!row)return json({error:'ไม่พบข้อมูลระบบ'},503);
  const state=JSON.parse(row.body),returns=state.officeReturns||[];
  const existing=input.action==='receive-return'?returns.find(entry=>entry.id===input.id):null;
  const transfer=(state.branchTransfers||[]).find(t=>t.id===(existing?.transferId||input.id));
  if(input.action!=='receive-return'&&(!transfer||transfer.status!=='received'))return json({error:'ไม่พบรายการโอนที่ยืนยันรับแล้ว'},404);
  if(!central(user)&&(transfer.to!==user.branch||!state.branches.some(b=>b.id===user.branch&&b.active!==false)))return json({error:'เฉพาะสาขาที่รับสินค้าหรือเว็บกลาง'},403);
  const now=Date.now(),actor={id:user.id,name:user.email};
  let next,result;
  if(input.action==='correct'){
   const reason=typeof input.reason==='string'?input.reason.trim():'';
   if(!reason||reason.length>200||quantities.length!==transfer.items.length)return json({error:'ระบุเหตุผลและตรวจสอบจำนวนรับจริง'},400);
   const revision=transfer.receiptRevision||0;
   if(input.revision!==revision){
    const last=transfer.receiptEdits?.at(-1);
    if(input.revision===revision-1&&last?.actor.id===user.id&&last.reason===reason&&last.after.every((q,n)=>q===quantities[n]))return json({transfer});
    return json({error:'ยอดรับเปลี่ยนจากอีกเครื่อง กรุณาโหลดล่าสุดก่อนแก้ไข'},409);
   }
   const reserved=reservedReturns(returns,transfer.id);
   if(transfer.items.some((item,n)=>quantities[n]<(reserved.get(n)||0)||(transfer.leftoverReportDate&&quantities[n]>item.qty))){
    return json({error:'ยอดรับต้องไม่น้อยกว่ายอดที่ส่งกลับออฟฟิศ และรายการจากรายงานของเหลือต้องไม่เกินยอดส่ง'},409);
   }
   const before=transfer.items.map(i=>i.receivedQty);
   if(before.every((q,n)=>q===quantities[n]))return json({transfer});
   const updated={...transfer,receiptRevision:(transfer.receiptRevision||0)+1,
    items:transfer.items.map((item,n)=>({...item,receivedQty:quantities[n]})),
    receiptEdits:[...(transfer.receiptEdits||[]),{at:now,actor,reason,before,after:quantities}]};
   next={...state,branchTransfers:state.branchTransfers.map(t=>t.id===transfer.id?updated:t)};
   result={transfer:updated};
  }else if(input.action==='return'){
   if(typeof input.requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(input.requestId))return json({error:'รายการส่งกลับไม่ถูกต้อง กรุณาเปิดใหม่'},400);
   const id='OR-'+input.requestId;
   const recorded=returns.find(entry=>entry.id===id);
   if(recorded){
    const same=recorded.transferId===transfer.id&&recorded.date===input.date&&recorded.plannedDate===input.plannedDate&&
     transfer.items.every((_,n)=>(recorded.items.find(item=>item.line===n)?.qty||0)===quantities[n]);
    return same?json({officeReturn:recorded}):json({error:'รายการนี้บันทึกแล้ว กรุณาเปิดรายการใหม่'},409);
   }
   if(input.revision!==(transfer.receiptRevision||0))return json({error:'ยอดรับเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุด'},409);
   const today=new Date(now).toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
   if(!validDate(input.date)||input.date<transfer.date||input.date>today||
      !validDate(input.plannedDate)||input.plannedDate<input.date||quantities.length!==transfer.items.length||!quantities.some(q=>q>0)){
    return json({error:'ตรวจวันที่ส่งกลับ วันที่ตั้งใจใช้ และจำนวนสินค้า'},400);
   }
   const reserved=reservedReturns(returns,transfer.id);
   if(transfer.items.some((item,n)=>rounded(quantities[n]+(reserved.get(n)||0))>Number(item.receivedQty||0))){
    return json({error:'จำนวนส่งกลับรวมเกินยอดรับจากใบโอนนี้ กรุณาโหลดข้อมูลล่าสุด'},409);
   }
   const officeReturn={id,transferId:transfer.id,from:transfer.to,sourceBranch:transfer.from,date:input.date,plannedDate:input.plannedDate,
    note:String(input.note||'').trim().slice(0,200),createdAt:now,createdBy:actor,status:'sent',
    items:transfer.items.flatMap((item,n)=>quantities[n]>0?[{
     line:n,id:item.id,name:item.name,unit:item.unit,qty:quantities[n],
     unitCost:validQuantity(item.unitCost)?item.unitCost:null,receivedQty:null,
    }]:[])};
   next={...state,officeReturns:[...returns,officeReturn]};
   result={officeReturn};
  }else{
   if(!existing||quantities.length!==existing.items.length||existing.items.some((item,n)=>quantities[n]>item.qty))return json({error:'ยอดรับเข้าออฟฟิศต้องไม่เกินยอดส่งกลับ'},400);
   if(existing.status==='received'){
    if(existing.items.every((item,n)=>item.receivedQty===quantities[n]))return json({officeReturn:existing});
    return json({error:'ออฟฟิศยืนยันรายการนี้แล้ว กรุณาโหลดข้อมูลล่าสุด'},409);
   }
   const officeReturn={...existing,status:'received',receivedAt:now,receivedBy:actor,
    receivedNote:String(input.note||'').trim().slice(0,200),items:existing.items.map((item,n)=>({...item,receivedQty:quantities[n]}))};
   next={...state,officeReturns:returns.map(entry=>entry.id===officeReturn.id?officeReturn:entry)};
   result={officeReturn};
  }
  const saved=await commitOrderState(db,state,next,row.version,user.id,{action:input.action,transferId:transfer?.id,officeReturnId:result.officeReturn?.id});
  if(saved.meta.changes===1)return json(result);
 }
 return json({error:'มีการบันทึกจากอีกเครื่อง กรุณาลองอีกครั้ง'},409);
}
