import {leftoverDispatchIndex,leftoverMovementKey} from './leftover-transfer-balances.js';
import {commitOrderState} from './order-durability.js';
export const CLEAR_DATE='2026-11-18';
const json=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}});
function authorize(user){if(user.role!=='admin'||user.trial||String(user.id).startsWith('trial-')||user.centralEditsLocked)throw Error('เฉพาะบัญชีเจ้าของระบบ');}
export function leftoverClearPreview(state,user){authorize(user);return state.branches.map(b=>({branch:b.id,name:b.name,items:Object.keys(state.dailyLeftovers?.[b.id]?.[CLEAR_DATE]?.items||{}).length,local:(state.branchMade?.[b.id]?.[CLEAR_DATE]||[]).length,production:Object.keys(state.dailyProduction?.[b.id]?.[CLEAR_DATE]||{}).length})).filter(b=>b.items||b.local||b.production)}
export function cancelLeftoverReports(state,user,at=Date.now()){
 const rows=leftoverClearPreview(state,user),next=structuredClone(state);
 for(const b of rows){const old=state.dailyLeftovers?.[b.branch]?.[CLEAR_DATE]||{items:{}};next.dailyLeftovers||={};next.dailyLeftovers[b.branch]||={};next.dailyLeftovers[b.branch][CLEAR_DATE]={...old,items:{},updatedAt:at,cancelledReports:[...(old.cancelledReports||[]),{at,actor:user.id,reason:'เจ้าของยกเลิกรายงานข้อมูลไม่ถูกต้อง',before:{items:structuredClone(old.items),production:structuredClone(state.dailyProduction?.[b.branch]?.[CLEAR_DATE]||{}),branchMade:structuredClone(state.branchMade?.[b.branch]?.[CLEAR_DATE]||[])}}]};if(next.dailyProduction?.[b.branch]?.[CLEAR_DATE])next.dailyProduction[b.branch][CLEAR_DATE]={};if(next.branchMade?.[b.branch]?.[CLEAR_DATE])next.branchMade[b.branch][CLEAR_DATE]=[];}
 return {next,rows};
}
export function protectCancelledReports(old,next){for(const [bid,days] of Object.entries(old.dailyLeftovers||{}))for(const [day,r]of Object.entries(days)){const archive=r.cancelledReports||[];if(archive.length&&JSON.stringify(next.dailyLeftovers?.[bid]?.[day]?.cancelledReports?.slice(0,archive.length))!==JSON.stringify(archive))throw Error('ห้ามลบประวัติรายงานที่ยกเลิก กรุณาโหลดข้อมูลล่าสุด');const incoming=next.dailyLeftovers?.[bid]?.[day]?.items||{};for(const last of archive){for(const [id,item] of Object.entries(last.before.items||{}))if(!r.items?.[id]&&JSON.stringify(incoming[id])===JSON.stringify(item))throw Error('พบข้อมูลเก่าที่ถูกยกเลิก กรุณาโหลดล่าสุดแล้วกรอกยอดที่ถูกต้องใหม่');for(const item of last.before.branchMade||[])if(!(old.branchMade?.[bid]?.[day]||[]).some(x=>JSON.stringify(x)===JSON.stringify(item))&&(next.branchMade?.[bid]?.[day]||[]).some(x=>JSON.stringify(x)===JSON.stringify(item)))throw Error('พบเมนูทำเองเก่าที่ถูกยกเลิก กรุณาโหลดล่าสุด');}}}
export async function leftoverClearApi(req,db,user){try{authorize(user)}catch(e){return json({error:e.message},403)}if(!['GET','POST'].includes(req.method))return json({},405);const row=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();if(!row)return json({error:'ไม่พบข้อมูลหลัก'},503);const state=JSON.parse(row.body),rows=leftoverClearPreview(state,user);if(req.method==='GET')return json({date:CLEAR_DATE,version:row.version,rows});let input;try{const raw=await req.text();if(raw.length>2000)return json({error:'ข้อมูลใหญ่เกินไป'},413);input=JSON.parse(raw)}catch{return json({error:'ข้อมูลไม่ถูกต้อง'},400)}if(input.date!==CLEAR_DATE||input.confirm!=='CANCEL_2026_11_18')return json({error:'ต้องยืนยันวันที่ 18 พ.ย. 2569'},400);if(input.version!==row.version)return json({error:'มีข้อมูลใหม่ กรุณาตรวจรายการอีกครั้งก่อนยืนยัน'},409);if(!rows.length)return json({ok:true,alreadyEmpty:true,rows:[]});const {next}=cancelLeftoverReports(state,user);const result=await commitOrderState(db,state,next,row.version,user.id);if(result.meta.changes!==1)return json({error:'มีข้อมูลเปลี่ยนพร้อมกัน ยังไม่ยกเลิก กรุณาตรวจใหม่'},409);return json({ok:true,rows,version:row.version+1});}

export async function leftoverItemApi(req,db,user,branchView){
 const branchEdit=Boolean(branchView);
 if((branchEdit?user.role!=='branch':!['admin','manager'].includes(user.role))||user.trial||String(user.id).startsWith('trial-')||user.centralEditsLocked)return json({error:'บัญชีนี้ไม่มีสิทธิ์แก้รายการของเหลือ'},403);
 if(req.method!=='POST')return json({},405);
 let input;
 try{
  const raw=await req.text();
  if(raw.length>4000)return json({error:'ข้อมูลใหญ่เกินไป'},413);
  input=JSON.parse(raw);
 }catch{return json({error:'ข้อมูลไม่ถูกต้อง'},400)}
 const {action,kind,date,branch,id,quantity,version}=input||{};
 if(branchEdit&&(!user.branch||branch!==user.branch))return json({error:'แก้ไขได้เฉพาะรายงานของสาขาตัวเอง'},403);
 if(!['edit','delete'].includes(action)||!['central','local'].includes(kind)||typeof id!=='string'||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isInteger(version)
  ||(action==='edit'&&(!Number.isFinite(quantity)||quantity<0||quantity>1000000)))return json({error:'ตรวจสอบรายการ วันที่ และจำนวนของเหลือ'},400);
 const row=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();
 if(!row||row.version!==version)return json({error:'ข้อมูลเปลี่ยนแล้ว กรุณาโหลดล่าสุดและตรวจรายการอีกครั้ง'},409);
 const old=JSON.parse(row.body);
 if(!old.branches.some(b=>b.id===branch&&(!branchEdit||b.active!==false)))return json({error:'ไม่พบสาขา'},404);
 const next=structuredClone(old),local=kind==='local';
 const record=Object.hasOwn(next.dailyLeftovers?.[branch]||{},date)?next.dailyLeftovers[branch][date]:null;
 const localRows=next.branchMade?.[branch]?.[date]||[];
 const index=localRows.findIndex(item=>item.id===id);
 const item=local?localRows[index]:Object.hasOwn(record?.items||{},id)?record.items[id]:null;
 if(!item)return json({error:'ไม่พบรายการของเหลือ'},404);
 if(branchEdit){
  if(!local&&!(Number(item.confirmedAt||record.confirmedAt||0)>=Number(item.updatedAt||1)))return json({error:'รายการนี้ยังไม่ได้ยืนยันส่ง'},409);
 }
 const reserved=leftoverDispatchIndex(old,branch,date).get(leftoverMovementKey(kind,id))?.sent||0;
 if(reserved>0&&(action==='delete'||quantity<reserved))return json({error:'รายการนี้มียอดย้ายออกแล้ว ยอดนับต้องไม่น้อยกว่าจำนวนที่ส่งออก'},409);
 const before=structuredClone(item),at=Date.now();
 if(action==='edit'){
  if(local)item.left=quantity;
  else Object.assign(item,{qty:quantity,updatedAt:at,confirmedAt:at});
 }else{
  next.dailyLeftovers??={};
  next.dailyLeftovers[branch]??={};
  const day=next.dailyLeftovers[branch][date]??={items:{}};
  (day.cancelledReports??=[]).push({at,actor:user.id,reason:branchEdit?'สาขาลบรายการของเหลือ':'เว็บกลางลบรายการของเหลือ',before:local?{branchMade:[item]}:{items:{[id]:item}}});
  if(local)localRows.splice(index,1);
  else delete day.items[id];
 }
 const result=await commitOrderState(db,old,next,version,user.id,{action:'leftover-'+action,branch,date,kind,id,before,after:action==='edit'?item:null});
 if(result.meta.changes!==1)return json({error:'มีข้อมูลเปลี่ยนพร้อมกัน กรุณาโหลดล่าสุดแล้วลองใหม่'},409);
 return json({ok:true,version:version+1,state:branchEdit?branchView(next,user):next});
}
