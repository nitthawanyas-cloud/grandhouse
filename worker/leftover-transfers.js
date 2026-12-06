import {leftoverDispatchIndex,leftoverMovementKey} from './leftover-transfer-balances.js';
import {centralLeftoverRows} from './leftover-report.js';
import {commitOrderState} from './order-durability.js';

const json=(value,status=200)=>Response.json(value,{status,headers:{'cache-control':'no-store'}});
const MAX_ITEMS=500;
const OFFICE='@office';
const key=item=>leftoverMovementKey(item.kind,item.id);
const todayInBangkok=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
const validDate=date=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;

// Keep the submitted count intact and reserve quantities already assigned from it.
function availableRows(state,from,date,ownBranch){
 const index=leftoverDispatchIndex(state,from,date);
 const record=state.dailyLeftovers?.[from]?.[date];
 return centralLeftoverRows(state,date,from).flatMap(row=>{
  if(ownBranch&&row.kind==='central'){
   const value=record?.items?.[row.id];
   if(!value||Number(value.confirmedAt||record.confirmedAt||0)<Number(value.updatedAt||1))return [];
  }
  const quantity=Number((row.qty-(index.get(key(row))?.sent||0)).toPrecision(14));
  return row.qty>0&&quantity>0&&row.unit?[{...row,available:quantity}]:[];
 });
}

export async function leftoverTransferApi(req,db,user){
 const branchUser=user.role==='branch';
 if((!branchUser&&!['admin','manager'].includes(user.role))||user.trial||String(user.id).startsWith('trial-')||user.centralEditsLocked)return json({error:'เฉพาะผู้มีสิทธิ์แก้ไขเว็บกลาง'},403);
 if(!['GET','POST'].includes(req.method))return json({},405);
 let input;
 try{
  if(req.method==='GET')input=Object.fromEntries(new URL(req.url).searchParams);
  else{
   const raw=await req.text();
   if(raw.length>100000)return json({error:'รายการโอนใหญ่เกินไป'},413);
   input=JSON.parse(raw);
  }
 }catch{return json({error:'ข้อมูลการโอนไม่ถูกต้อง'},400)}
 const {from,to,date,items,requestId,plannedDate,note}=input||{};
 if(branchUser&&(!user.branch||from!==user.branch))return json({error:'จัดโอนได้เฉพาะของเหลือของสาขาตัวเอง'},403);
 const office=to===OFFICE;
 const today=todayInBangkok();
 if(typeof from!=='string'||!validDate(date)||date>today)return json({error:'ตรวจสอบสาขาต้นทางและวันที่รายงาน'},400);
 if(req.method==='POST'&&(office&&(!validDate(plannedDate)||plannedDate<today)||typeof to!=='string'||from===to||typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId)||
  !Array.isArray(items)||!items.length||items.length>MAX_ITEMS||
  items.some(item=>!item||!['central','local'].includes(item.kind)||typeof item.id!=='string'||!Number.isFinite(item.qty)||item.qty<=0||item.qty>1000000)||
  new Set(items.map(key)).size!==items.length))return json({error:'ตรวจสอบปลายทางและจำนวนที่ต้องการโอน'},400);

 for(let attempt=0;attempt<4;attempt++){
  const row=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();
  if(!row)return json({error:'ไม่พบข้อมูลหลัก'},503);
  const state=JSON.parse(row.body);
  const id=(office?'OR-LF-':'BT-LF-')+requestId;
  const previous=[...(state.officeReturns||[]),...(state.branchTransfers||[])].find(t=>t.id==='OR-LF-'+requestId||t.id==='BT-LF-'+requestId);
  if(req.method==='POST'&&previous){
   const same=previous.id===id&&previous.from===from&&(office?previous.plannedDate===plannedDate:previous.to===to)&&previous.leftoverReportDate===date&&previous.items.length===items.length&&
    previous.items.every(i=>items.some(j=>j.id===i.id&&j.kind===i.leftoverKind&&j.qty===i.qty));
   return same?json({ok:true,id,movement:previous,office}):json({error:'รายการโอนนี้เคยบันทึกแล้ว กรุณาเปิดใหม่เพื่อตรวจสอบยอด'},409);
  }
  const branches=state.branches.filter(b=>b.active!==false);
  if(!branches.some(b=>b.id===from))return json({error:'สาขาต้นทางไม่ได้เปิดใช้งาน'},404);
  const available=availableRows(state,from,date,branchUser);
  if(req.method==='GET')return json({items:available,maxItems:MAX_ITEMS,branches:branches.filter(b=>b.id!==from).map(({id,name})=>({id,name}))});
  if(!office&&!branches.some(b=>b.id===to))return json({error:'สาขาปลายทางไม่ได้เปิดใช้งาน'},400);
  const byKey=new Map(available.map(item=>[key(item),item]));
  const selected=items.map(item=>({item,row:byKey.get(key(item))}));
  if(selected.some(({item,row})=>!row||item.qty>row.available))return json({error:'ของเหลือพร้อมโอนเปลี่ยนแล้ว กรุณาเปิดรายการใหม่เพื่อตรวจยอดล่าสุด'},409);
  const at=Date.now();
  const selectedItems=selected.map(({item,row})=>({id:row.id,name:row.name,unit:row.unit,qty:item.qty,receivedQty:null,leftoverKind:row.kind,
   unitCost:row.kind==='local'?0:row.unitCost,costBasis:row.kind==='local'?'branch-made':'leftover-report'}));
  const common={id,from,date:today,leftoverReportDate:date,status:'sent',items:selectedItems,
   note:String(note||'').trim().slice(0,200)||'จัดโอนจากรายงานของเหลือ '+date};
  const movement=office?{...common,plannedDate,createdAt:at,sourceBranch:from,costShare:1,createdBy:{id:user.id,name:user.email}}:
   {...common,to,created:at,recordedBy:user.id,recordedByName:user.email};
  const field=office?'officeReturns':'branchTransfers';
  const next={...state,[field]:[...(state[field]||[]),movement]};
  const result=await commitOrderState(db,state,next,row.version,user.id,{action:office?'leftover-office-return':'leftover-transfer',id,before:null,after:movement});
  if(result.meta.changes===1)return json({ok:true,id,movement,office});
 }
 return json({error:'มีข้อมูลเปลี่ยนพร้อมกัน กรุณาลองอีกครั้ง'},409);
}
