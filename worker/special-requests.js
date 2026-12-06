const statuses=new Set(['pending','accepted','done','declined']);
const fields=['id','branch','name','qty','unit','date','note','status','department','response'];
const safeDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v));
function validText(value,max,required=false){return typeof value==='string'&&value.length<=max&&(!required||value.trim().length>0)}
export function validateSpecialRequests(state){
 const rows=state.specialRequests||[];if(!Array.isArray(rows)||rows.length>20000)throw Error('ข้อมูลคำขอสินค้านอกทะเบียนไม่ถูกต้อง');
 const ids=new Set();for(const r of rows){if(!r||!validText(r.id,100,true)||ids.has(r.id)||!state.branches.some(b=>b.id===r.branch)||!validText(r.name,200,true)||!validText(r.unit,40,true)||!Number.isFinite(r.qty)||r.qty<=0||r.qty>1000000||!safeDate(r.date)||!statuses.has(r.status)||!validText(r.note||'',1000)||!validText(r.department||'',100)||!validText(r.response||'',2000))throw Error('ชื่อ จำนวน หน่วย หรือสถานะคำขอสินค้าไม่ถูกต้อง');ids.add(r.id)}
}
export function mergeBranchSpecialRequests(old,incoming,branch,now=Date.now()){
 const rows=incoming.specialRequests||[];if(!Array.isArray(rows)||rows.some(r=>!r||r.branch!==branch))throw Error('ไม่มีสิทธิ์แก้คำขอของสาขาอื่น');
 const ids=new Set(),own=[];for(const r of rows){if(ids.has(r.id))throw Error('รหัสคำขอสินค้าซ้ำ');ids.add(r.id);const prior=(old.specialRequests||[]).find(x=>x.id===r.id);if(prior){if(prior.branch!==branch||fields.some(k=>JSON.stringify(r[k]??'')!==JSON.stringify(prior[k]??'')))throw Error('คำขอที่ส่งแล้วแก้ไขไม่ได้ กรุณาแจ้งผู้รับผิดชอบ');own.push(prior)}else{if(r.status!=='pending'||r.department||r.response)throw Error('สาขาเปลี่ยนสถานะคำขอไม่ได้');own.push({id:r.id,branch,name:String(r.name||'').trim(),qty:r.qty,unit:String(r.unit||'').trim(),date:r.date,note:String(r.note||'').trim(),status:'pending',department:'',response:'',created:now,updatedAt:now})}}
 if((old.specialRequests||[]).some(r=>r.branch===branch&&!ids.has(r.id)))throw Error('ลบประวัติคำขอสินค้าไม่ได้');
 return [...(old.specialRequests||[]).filter(r=>r.branch!==branch),...own];
}
