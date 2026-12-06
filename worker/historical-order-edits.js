import {resolveDepartment,ingredientSource} from './departments.js';
import {itemWarehouse} from './inventory.js';
function correctedBranch(state,old,input){
 const branch=input.branch===undefined?old.branch:input.branch;
 if(typeof branch!=='string'||!(state.branches||[]).some(b=>b.id===branch))throw Error('เลือกสาขาของใบเบิกให้ถูกต้อง');
 const name=id=>state.branches.find(b=>b.id===id)?.name||id;
 return {branch,message:branch===old.branch?'':' · เปลี่ยนสาขาจาก '+name(old.branch)+' เป็น '+name(branch)};
}
export function editHistoricalOrder(state,input,user){
 if(!['admin','manager'].includes(user.role)||user.centralEditsLocked)throw Error('เฉพาะเว็บกลางที่มีสิทธิ์แก้ไข');
 const old=state.orders.find(o=>o.id===input.id);
 if(old?.archiveRef)throw Error('ให้นำใบเบิกออกจากคลังรายเดือนก่อนแก้ไข');
 if(!old||!old.backdated||!['done','shipped'].includes(old.status)||!old.items?.every(i=>Number(i.shipped||0)>=i.qty)||old.shipments?.length!==1)throw Error('แก้ได้เฉพาะใบเบิกย้อนหลังที่ส่วนกลางบันทึกส่งครบแล้ว');
 if((state.inventory?.movements||[]).some(m=>m.orderId===old.id))throw Error('ใบนี้มีการตัดสต็อกจริง ต้องปรับผ่านรายการสต็อก');
 if(JSON.stringify({...input.expected,status:'done'})!==JSON.stringify({...old,status:'done'}))throw Error('ใบเบิกถูกแก้จากอีกเครื่อง กรุณาเปิดข้อมูลล่าสุดก่อน');
 const correction=correctedBranch(state,old,input);
 const date=input.date;if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'}))throw Error('เลือกวันที่เบิกย้อนหลังซึ่งต้องก่อนวันนี้');
 if(typeof input.note!=='string'||input.note.length>2000||!Array.isArray(input.items)||!input.items.length||input.items.length>1000)throw Error('ตรวจสอบรายการและหมายเหตุ');
 const seen=new Set(),items=input.items.map(row=>{if(!row||typeof row.id!=='string'||seen.has(row.id)||!Number.isFinite(row.qty)||row.qty<=0||row.qty>1000000)throw Error('สินค้าซ้ำหรือจำนวนไม่ถูกต้อง');seen.add(row.id);const prior=old.items.find(i=>i.id===row.id),p=state.products.find(p=>p.id===row.id&&p.active!==false);if(!prior&&!p)throw Error('ไม่พบสินค้าที่เปิดใช้งาน');return {...(prior||{id:p.id,productName:p.name,productUnit:p.unit,productCategory:p.category,department:resolveDepartment(p),ingredientSource:ingredientSource(p)}),qty:row.qty,packed:row.qty,shipped:row.qty,received:row.qty}});
 const batch=old.shipments[0],shipment={...batch,date,items:items.map(i=>{const existing=batch.items.find(x=>x.id===i.id);if(existing)return {...existing,qty:i.qty};const p=state.products.find(p=>p.id===i.id),source=itemWarehouse(old,i,p),cost=source==='central'&&Number.isFinite(p?.cost)?p.cost:null;return {id:i.id,name:i.productName,unit:i.productUnit,qty:i.qty,source,unitCost:cost,costBasis:'historical-reference'}})};
 const at=Date.now(),updated={...old,branch:correction.branch,status:'done',deliveryDate:date,note:input.note,items,shipments:[shipment],logs:[...(old.logs||[]),{at,actor:user.id,message:'เว็บกลางแก้ไขใบเบิกย้อนหลัง · '+(user.email||user.id)+correction.message,beforeBranch:old.branch,afterBranch:correction.branch,beforeItems:old.items,afterItems:items,beforeStatus:old.status,afterStatus:'done',beforeDate:old.deliveryDate,afterDate:date,beforeNote:old.note||'',afterNote:input.note}]};
 return {...state,orders:state.orders.map(o=>o.id===old.id?updated:o)};
}

// Central corrections change the request while retaining every recorded shipment.
export function editCentralRequisition(state,input,user){
 if(!['admin','manager'].includes(user.role)||user.centralEditsLocked)throw Error('เฉพาะเว็บกลางที่มีสิทธิ์แก้ไข');
 const old=state.orders.find(order=>order.id===input.id);
 if(old?.archiveRef)throw Error('ให้นำใบเบิกออกจากคลังรายเดือนก่อนแก้ไข');
 if(!old||old.hiddenFromSummary||old.deletedAt||old.status==='canceled'||old.historicalFulfilled)throw Error('ใบเบิกนี้แก้ไขไม่ได้');
 const normalize=order=>['shipped','issue','done'].includes(order?.status)
  ?{...order,status:order.closedShort||order.items.every(i=>(i.shipped||0)>=i.qty)?'done':'issue'}:order;
 if(JSON.stringify(normalize(input.expected))!==JSON.stringify(normalize(old)))throw Error('ใบเบิกถูกแก้จากอีกเครื่อง กรุณาเปิดข้อมูลล่าสุดก่อน');
 if(typeof input.note!=='string'||input.note.length>2000||!Array.isArray(input.items)||input.items.length>1000)throw Error('ตรวจสอบรายการและหมายเหตุ');
 const correction=correctedBranch(state,old,input);
 const date=input.date===undefined?old.deliveryDate:input.date;
 if(input.date!==undefined&&(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))throw Error('เลือกวันที่รับสินค้าให้ถูกต้อง');
 const prior=new Map(old.items.map(item=>[item.id,item]));
 const seen=new Set();
 const items=input.items.map(row=>{
  if(!row||typeof row.id!=='string'||seen.has(row.id)||!Number.isFinite(row.qty)||row.qty<=0||row.qty>1000000)throw Error('สินค้าซ้ำหรือจำนวนไม่ถูกต้อง');
  seen.add(row.id);
  const item=prior.get(row.id);
  if(item){
   if(row.qty===item.qty&&!item.requestRemovedAt)return item;
   const updated={...item,qty:row.qty,packed:Math.min(item.packed||0,Math.max(0,row.qty-(item.shipped||0)))};
   delete updated.requestRemovedAt;
   return updated;
  }
  const p=state.products.find(product=>product.id===row.id&&product.active!==false&&!product.duplicateDeletedAt);
  if(!p)throw Error('ไม่พบสินค้าที่เปิดใช้งาน');
  return {id:p.id,productName:p.name,productUnit:p.unit,productCategory:p.category,department:resolveDepartment(p),ingredientSource:ingredientSource(p),qty:row.qty,packed:0,shipped:0,received:0};
 });
 const dispatched=new Set((old.shipments||[]).flatMap(batch=>batch.items.map(item=>item.id)));
 for(const item of old.items){
  if(seen.has(item.id)||!(item.shipped||item.received||dispatched.has(item.id)))continue;
  items.push({...item,qty:item.shipped||item.qty,packed:0,requestRemovedAt:item.requestRemovedAt||Date.now()});
 }
 if(!items.length)throw Error('ใบเบิกต้องมีสินค้าอย่างน้อย 1 รายการ หากต้องการลบทั้งหมดให้ใช้ปุ่มลบใบเบิก');
 let status=normalize({...old,items}).status;
 if(date!==old.deliveryDate&&['pending','scheduled'].includes(status)){
  const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
  status=date>today?'scheduled':'pending';
 }
 if(['ready','packing'].includes(status)){
  if(items.every(item=>(item.shipped||0)>=item.qty))status='done';
  else if(status==='ready'&&!items.some(item=>item.packed>0))status='packing';
 }
 const updated={...old,branch:correction.branch,items,status,deliveryDate:date,note:input.note,logs:[...(old.logs||[]),{
  at:Date.now(),actor:user.id,message:(date===old.deliveryDate?'เว็บกลางแก้ไขใบเบิก':'เว็บกลางเปลี่ยนวันที่รับจาก '+(old.deliveryDate||'ไม่ระบุ')+' เป็น '+date)+correction.message,
  beforeBranch:old.branch,afterBranch:correction.branch,
  beforeDate:old.deliveryDate,afterDate:date,
  beforeItems:old.items,afterItems:items,beforeStatus:old.status,afterStatus:status,beforeNote:old.note||'',afterNote:input.note,
 }]};
 return {...state,orders:state.orders.map(order=>order.id===old.id?updated:order)};
}
