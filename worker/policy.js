import {leftoverDispatchIndex,leftoverMovementKey} from './leftover-transfer-balances.js';
import {protectCancelledReports} from './leftover-clear.js';
import {validateOrderChanges,preventLeftoverRemoval} from './data-integrity.js';
import {validateHistoricalTransfers} from './historical-transfers.js';
import {validateSubdepartments} from './subdepartments.js';
import {canEditRequest,editedRequestItems} from './request-edits.js';
import {validateDepartments} from './departments.js';
import {validatePurchaseWeeks} from './purchase-weeks.js';
import {reconcileInventory,itemWarehouse} from './inventory.js';
import {validateNewRequisitionSources} from './retired-requisition-policy.js';
import {mergeBranchSpecialRequests,validateSpecialRequests} from './special-requests.js';
export class Denied extends Error {}
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const safeDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x));
const qty=x=>Number.isFinite(x)&&x>=0&&x<=1000000;
export function visibleState(state,user){if(user.role!=='branch')return state;const b=user.branch;const discontinued=new Set((state.subdepartments||[]).filter(sub=>String(sub.name||'').trim()==='เลิกผลิต').map(sub=>sub.id));return {...state,products:(state.products||[]).filter(p=>p.active!==false&&!discontinued.has(state.productSubdepartments?.[p.id])),inventory:undefined,purchaseWeeks:undefined,orderNoticeReads:undefined,specialRequests:(state.specialRequests||[]).filter(r=>r.branch===b),branchTransfers:(state.branchTransfers||[]).filter(t=>t.from===b||t.to===b),officeReturns:(state.officeReturns||[]).filter(entry=>entry.from===b),branchMade:{[b]:state.branchMade?.[b]||{}},branch:b,branches:state.branches,staff:[],orders:state.orders.filter(o=>o.branch===b),drafts:{[b]:state.drafts?.[b]||{}},cart:state.drafts?.[b]||{},orderPrefs:{[b]:state.orderPrefs?.[b]},dailyLeftovers:{[b]:state.dailyLeftovers?.[b]||{}},dailyProduction:{[b]:state.dailyProduction?.[b]||{}}}}
function checkDaily(state){for(const branch of Object.values(state.dailyLeftovers||{}))for(const [day,record] of Object.entries(branch)){if(!safeDate(day)||!record.items)throw new Denied('วันที่หรือข้อมูลของเหลือไม่ถูกต้อง');for(const item of Object.values(record.items)){if(!qty(item.qty))throw new Denied('จำนวนของเหลือไม่ถูกต้อง');if(item.unit!==undefined&&(typeof item.unit!=='string'||!item.unit.trim()||item.unit.length>40))throw new Denied('หน่วยของเหลือไม่ถูกต้อง');if(item.custom&&(typeof item.name!=='string'||!item.name.trim()||item.name.length>160||typeof item.unit!=='string'||!item.unit.trim()||item.unit.length>40))throw new Denied('ชื่อหรือหน่วยของเหลือไม่ถูกต้อง')}}
for(const branch of Object.values(state.dailyProduction||{}))for(const [day,items] of Object.entries(branch)){if(!safeDate(day))throw new Denied('วันที่ไม่ถูกต้อง');for(const item of Object.values(items)){if(!['unrecorded','none','known','unknown'].includes(item.status))throw new Denied('สถานะทำเพิ่มไม่ถูกต้อง');if(item.status==='known'&&item.qty!==null&&!qty(item.qty))throw new Denied('จำนวนทำเพิ่มไม่ถูกต้อง');if(item.status==='unknown'&&item.qty!==null)throw new Denied('จำนวนที่ไม่ทราบต้องไม่ถูกแทนเป็นตัวเลข')}}}
export function applyState(old,incoming,user){if(!incoming||!Array.isArray(incoming.orders)||!Array.isArray(incoming.products)||!Array.isArray(incoming.branches))throw new Denied('โครงสร้างข้อมูลไม่ถูกต้อง');let next;if(user.role==='admin'||user.role==='manager')next={...incoming};else if(user.role==='branch'){
if(incoming.purchaseWeeks!==undefined)throw new Denied('สาขาแก้แผนจัดซื้อไม่ได้');const b=user.branch;if(!old.branches.some(x=>x.id===b&&x.active!==false))throw new Denied('ไม่มีสาขาที่ได้รับสิทธิ์');const view=visibleState(old,user);for(const k of ['products','branches','staff','scheduleRules','receivingHolidays','departments','subdepartments','productSubdepartments'])if(!eq(incoming[k],view[k]))throw new Denied('ไม่มีสิทธิ์แก้ข้อมูลกลาง');
for(const k of ['drafts','orderPrefs','dailyLeftovers','dailyProduction','branchMade'])if(Object.keys(incoming[k]||{}).some(x=>x!==b))throw new Denied('ไม่มีสิทธิ์แก้สาขาอื่น');
const seen=new Set(),orders=[];for(const o of incoming.orders){if(o.branch!==b||seen.has(o.id))throw new Denied('ใบสั่งไม่ถูกต้อง');seen.add(o.id);const prior=old.orders.find(x=>x.id===o.id);if(prior){if(prior.branch!==b)throw new Denied('ไม่มีสิทธิ์');if(eq(prior,o)){orders.push(prior);continue}if(!canEditRequest(prior))throw new Denied('ใบสั่งเริ่มจัดแล้ว แก้ไขไม่ได้');const allowed=new Set(['items','note','deliveryDate','deliverySlot','logs']);for(const key of new Set([...Object.keys(o),...Object.keys(prior)]))if(!allowed.has(key)&&!eq(o[key],prior[key]))throw new Denied('ไม่มีสิทธิ์แก้สถานะหรือยอดส่ง');if(!safeDate(o.deliveryDate)||typeof o.note!=='string')throw new Denied('กำหนดรับไม่ถูกต้อง');let editedItems;try{editedItems=editedRequestItems(old,prior,o.items)}catch(e){throw new Denied(e.message)};orders.push({...prior,items:editedItems,note:o.note,deliveryDate:o.deliveryDate,deliverySlot:o.deliverySlot,logs:[...(prior.logs||[]),{at:Date.now(),message:'สาขาแก้ใบเบิกก่อนคลังรับงาน: '+prior.items.length+' → '+editedItems.length+' รายการ',beforeItems:prior.items,afterItems:editedItems}]})}else{if(old.orders.some(x=>x.id===o.id)||!['pending','scheduled'].includes(o.status)||!safeDate(o.deliveryDate))throw new Denied('ใบสั่งใหม่ไม่ถูกต้อง');for(const i of o.items){if(!old.products.some(p=>p.id===i.id&&p.active!==false)||i.packed||i.shipped||i.received)throw new Denied('สินค้าใหม่หรือยอดส่งไม่ถูกต้อง')}if(o.source==='main-branch')throw new Denied('ปิดการเบิกใหม่จากคลังเดอะแกรนส์แล้ว');orders.push({...o,source:'central',created:Date.now(),shipments:[],logs:[{at:Date.now(),message:o.backdated?'บันทึกเบิกย้อนหลัง วันที่เบิก '+o.deliveryDate:'สาขาส่งใบเบิก'}]})}}
if(old.orders.some(o=>o.branch===b&&!seen.has(o.id)))throw new Denied('ลบประวัติใบเบิกไม่ได้');next={...old,orders:[...old.orders.filter(o=>o.branch!==b),...orders],nextSeq:Math.max(old.nextSeq||1,incoming.nextSeq||1)};for(const k of ['drafts','orderPrefs','dailyLeftovers','dailyProduction','branchMade'])next[k]={...(old[k]||{}),[b]:incoming[k]?.[b]||{}};next.drafts[b]=incoming.cart||{};try{next.specialRequests=mergeBranchSpecialRequests(old,incoming,b)}catch(e){throw new Denied(e.message)};
next.branchTransfers=mergeBranchTransfers(old,incoming,b,user.centralBranchView?user:null);
}else throw new Denied('ยังไม่ได้รับสิทธิ์');
// Write office returns and linked receipt corrections only through the dedicated transaction.
if(old.officeReturns!==undefined)next.officeReturns=old.officeReturns;
else delete next.officeReturns;
const linked=new Set((old.officeReturns||[]).map(entry=>entry.transferId));
const protectedReceipts=new Map((old.branchTransfers||[]).filter(t=>t.receiptRevision||linked.has(t.id)).map(t=>[t.id,t]));
if(protectedReceipts.size){
 next.branchTransfers=(next.branchTransfers||[]).map(t=>{
  const canonical=protectedReceipts.get(t.id);
  if(canonical)protectedReceipts.delete(t.id);
  return canonical||t;
 });
 next.branchTransfers.push(...protectedReceipts.values());
}

// Archived report ledgers and purged IDs cannot be overwritten by old browser drafts.
next.orderTombstones=old.orderTombstones;
for(const o of next.orders){
 if(old.orderTombstones?.[o.id])throw new Denied('ใบเบิกนี้ล้างจากงานปัจจุบันแล้ว กรุณาดูไฟล์สำรอง');
 const prior=old.orders.find(p=>p.id===o.id);if(!prior?.archiveRef)continue;
 const signature=x=>{const copy={...x};for(const key of ['logs','hiddenFromSummary','deletedAt','historyClearedAt'])delete copy[key];return JSON.stringify(copy)};
 if(signature(prior)!==signature(o))throw new Denied('ใบเบิกอยู่ในคลังรายเดือน ให้นำออกจากคลังก่อนแก้ไข');
}
protectDispatchedCounts(old,next);
if(next.foodAnalysisMenus!==undefined&&(!next.foodAnalysisMenus||typeof next.foodAnalysisMenus!=='object'||Array.isArray(next.foodAnalysisMenus)))throw new Denied('การเลือกเมนูวิเคราะห์ไม่ถูกต้อง');for(const [id,selected] of Object.entries(next.foodAnalysisMenus||{}))if(typeof selected!=='boolean'||!next.products.some(p=>p.id===id))throw new Denied('เมนูวิเคราะห์ไม่ถูกต้อง');for(const [id,price] of Object.entries(next.foodSalePrices||{}))if(!next.products.some(p=>p.id===id)||!qty(price))throw new Denied('ราคาขายไม่ถูกต้อง');next.warehouseTransferV1=old.warehouseTransferV1;const ids=new Set();for(const o of next.orders){if(typeof o.id!=='string'||ids.has(o.id)||!next.branches.some(b=>b.id===o.branch)||!Array.isArray(o.items)||!o.items.length)throw new Denied('ใบสั่งไม่ถูกต้อง');ids.add(o.id);if(o.historicalFulfilled){const prior=old.orders.find(p=>p.id===o.id);if(user.role==='branch'&&!prior)throw new Denied('เฉพาะส่วนกลางที่บันทึกส่งจริงย้อนหลัง');if(!o.backdated||o.status!=='done'||o.items.some(i=>i.shipped!==i.qty||i.received!==i.qty)||o.shipments?.length!==1||o.shipments[0].date!==o.deliveryDate)throw new Denied('ข้อมูลส่งจริงย้อนหลังไม่ถูกต้อง')}if(old.orders.some(p=>p.id===o.id&&p.historicalFulfilled!==o.historicalFulfilled))throw new Denied('เปลี่ยนประเภทประวัติส่งจริงไม่ได้');if(o.backdated!==undefined&&typeof o.backdated!=='boolean')throw new Denied('ประเภทใบเบิกไม่ถูกต้อง');if(o.backdated&&(o.advance||!safeDate(o.deliveryDate)||new Date(o.deliveryDate).toISOString().slice(0,10)!==o.deliveryDate||(o.deliveryDate>=new Date(o.created).toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'})&&!(user.role!=='branch'&&o.status==='done'&&old.orders.some(p=>p.id===o.id&&p.backdated&&['done','shipped'].includes(p.status))&&o.deliveryDate<new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'})))))throw new Denied('วันที่เบิกย้อนหลังต้องก่อนวันที่บันทึก');for(const i of o.items)if(!qty(i.qty)||i.qty===0||!qty(i.shipped||0)||!qty(i.packed||0))throw new Denied('จำนวนสินค้าไม่ถูกต้อง')}
for(const p of next.products)if(p.cost!==null&&p.cost!==undefined&&!qty(p.cost))throw new Denied('ต้นทุนไม่ถูกต้อง');protectCancelledReports(old,next);checkDaily(next);checkBranchMade(next);validateOrderChanges(old,next);preventLeftoverRemoval(old,next,user);try{validateNewRequisitionSources(old,next,itemWarehouse);validateHistoricalTransfers(old,next,user);validateSpecialRequests(next);validateDepartments(next);validateSubdepartments(next,next.departments||['ห้องอาหาร','ห้องของหวาน','ห้องสลัด','ห้องผลไม้','ครัวกลาง','คลังเดอะแกรนส์']);validatePurchaseWeeks(next.purchaseWeeks,next.inventory);reconcileInventory(old,next)}catch(e){throw new Denied(e.message)}return next}

function protectDispatchedCounts(old,next){
 const reportDays=new Map();
 for(const entry of [...(old.branchTransfers||[]),...(old.officeReturns||[])]){
  if(!entry.leftoverReportDate)continue;
  reportDays.set(JSON.stringify([entry.from,entry.leftoverReportDate]),entry);
 }
 for(const {from,leftoverReportDate:date} of reportDays.values()){
  const sent=leftoverDispatchIndex(old,from,date);
  const prior=old.dailyLeftovers?.[from]?.[date]?.items||{}, current=next.dailyLeftovers?.[from]?.[date]?.items||{};
  for(const [id,item] of Object.entries(prior)){
   const amount=sent.get(leftoverMovementKey('central',id))?.sent;
   const updated=current[id];
   if(amount>0&&!eq(item,updated)&&(!updated||updated.qty<amount||updated.unit!==item.unit))throw new Denied('ยอดนับก่อนย้ายต้องไม่น้อยกว่ายอดที่โอน และต้องใช้หน่วยเดิม');
  }
  const nextLocal=new Map((next.branchMade?.[from]?.[date]||[]).map(row=>[row.id,row]));
  for(const item of old.branchMade?.[from]?.[date]||[]){
   const amount=sent.get(leftoverMovementKey('local',item.id))?.sent;
   const updated=nextLocal.get(item.id);
   if(amount>0&&!eq(item,updated)&&(!updated||updated.left<amount||updated.unit!==item.unit))throw new Denied('ยอดนับก่อนย้ายต้องไม่น้อยกว่ายอดที่โอน และต้องใช้หน่วยเดิม');
  }
 }
}

function checkBranchMade(state){for(const [bid,days] of Object.entries(state.branchMade||{})){if(!state.branches.some(b=>b.id===bid))throw new Denied('สาขาไม่ถูกต้อง');for(const [day,rows] of Object.entries(days)){if(!safeDate(day)||!Array.isArray(rows)||rows.length>500)throw new Denied('ข้อมูลเมนูสาขาไม่ถูกต้อง');const ids=new Set();for(const r of rows){if(typeof r.id!=='string'||ids.has(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>200||typeof r.unit!=='string'||!r.unit.trim()||r.unit.length>40||r.made!==null&&!qty(r.made)||r.left!==null&&!qty(r.left))throw new Denied('ชื่อหรือจำนวนเมนูสาขาไม่ถูกต้อง');ids.add(r.id)}}}}

function mergeBranchTransfers(old,incoming,branch,operator){
 const all=old.branchTransfers||[];
 const own=all.filter(t=>t.from===branch||t.to===branch);
 const existing=new Map(own.map(t=>[t.id,t]));
 const knownIds=new Set(all.map(t=>t.id));
 const requested=incoming.branchTransfers||[];
 if(!Array.isArray(requested))throw new Denied('รายการโอนไม่ถูกต้อง');
 const seen=new Set(),merged=[];
 for(const transfer of requested){
  if(!transfer||typeof transfer.id!=='string'||seen.has(transfer.id)||(transfer.from!==branch&&transfer.to!==branch))throw new Denied('ไม่มีสิทธิ์แก้รายการโอนนี้');
  seen.add(transfer.id);
  const prior=existing.get(transfer.id);
  if(prior){
   if(eq(prior,transfer)){merged.push(prior);continue}
   const sameDetails=transfer.from===prior.from&&transfer.to===prior.to&&transfer.date===prior.date&&transfer.note===prior.note;
   const validReceipt=Array.isArray(transfer.items)&&transfer.items.length===prior.items.length&&transfer.items.every((item,n)=>
    item&&item.id===prior.items[n].id&&item.qty===prior.items[n].qty&&qty(item.receivedQty)&&(!prior.leftoverReportDate||item.receivedQty<=item.qty));
   if(!sameDetails||prior.to!==branch||prior.status!=='sent'||transfer.status!=='received'||!validReceipt)throw new Denied('ตรวจสอบยอดรับจริงหรือสิทธิ์แก้รายการโอน');
   merged.push({...prior,status:'received',receivedAt:Date.now(),...(operator?{receivedBy:operator.id,receivedByName:operator.email}:{}),items:prior.items.map((item,n)=>({...item,receivedQty:transfer.items[n].receivedQty}))});
   continue;
  }
  if(knownIds.has(transfer.id)||transfer.from!==branch||transfer.to===branch||transfer.status!=='sent'||
   !old.branches.some(b=>b.id===transfer.to&&b.active!==false)||!safeDate(transfer.date)||
   !Array.isArray(transfer.items)||!transfer.items.length||transfer.items.length>100)throw new Denied('สร้างรายการโอนได้เฉพาะสาขาต้นทาง');
  const items=transfer.items.map(item=>{
   const product=old.products.find(p=>p.id===item?.id&&p.active!==false);
   if(!product||!qty(item.qty)||item.qty===0||typeof item.name!=='string'||typeof item.unit!=='string'||!item.unit.trim()||
    (item.receivedQty!=null&&!qty(item.receivedQty)))throw new Denied('สินค้าในรายการโอนไม่ถูกต้อง');
   return {id:product.id,name:product.name,unit:product.unit,qty:item.qty,unitCost:qty(product.cost)?product.cost:null,receivedQty:null};
  });
  merged.push({id:transfer.id,from:branch,to:transfer.to,date:transfer.date,note:String(transfer.note||'').slice(0,200),created:Date.now(),status:'sent',...(operator?{recordedBy:operator.id,recordedByName:operator.email}:{}),items});
 }
 if(own.some(t=>!seen.has(t.id)))throw new Denied('ลบประวัติการโอนไม่ได้');
 return [...all.filter(t=>t.from!==branch&&t.to!==branch),...merged];
}
