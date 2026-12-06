export function validateHistoricalTransfers(old,next,user){
 const known=new Set((old.branchTransfers||[]).map(t=>t.id));
 for(const t of next.branchTransfers||[]){if(known.has(t.id)||!t.backdated)continue;
 if(!['admin','manager'].includes(user.role))throw Error('เฉพาะส่วนกลางที่บันทึกการโอนย้อนหลัง');
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
 if(typeof t.id!=='string'||!t.id||known.has(t.id)||t.from===t.to||![t.from,t.to].every(id=>next.branches.some(b=>b.id===id))||!/^\d{4}-\d{2}-\d{2}$/.test(t.date)||Number.isNaN(Date.parse(t.date))||new Date(t.date).toISOString().slice(0,10)!==t.date||t.date>today||t.status!=='received'||!Array.isArray(t.items)||!t.items.length||t.items.length>100)throw Error('ตรวจสอบสาขา วันที่ และรายการโอนย้อนหลัง');
 const ids=new Set();for(const i of t.items){const p=next.products.find(p=>p.id===i.id);if(!p||ids.has(i.id)||!Number.isFinite(i.qty)||i.qty<=0||i.qty>1000000||!Number.isFinite(i.receivedQty)||i.receivedQty<0||i.receivedQty>1000000)throw Error('จำนวนโอนหรือยอดรับจริงไม่ถูกต้อง');ids.add(i.id);i.name=p.name;i.unit=p.unit;i.unitCost=typeof p.cost==='number'&&Number.isFinite(p.cost)&&p.cost>=0?p.cost:null;i.costBasis='historical-reference'}
 t.note=String(t.note||'').slice(0,500);t.created=Date.now();t.receivedAt=t.created;t.recordedBy=user.id;t.recordedByName=user.email;t.logs=[{at:t.created,actor:user.id,message:'ส่วนกลางบันทึกส่งและรับจริงย้อนหลัง วันที่ '+t.date}];known.add(t.id);
 }
}
