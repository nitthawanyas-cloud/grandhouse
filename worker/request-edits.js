import {resolveDepartment,ingredientSource} from './departments.js';
export function canEditRequest(order){return !!order&&['pending','scheduled'].includes(order.status)&&!(order.shipments||[]).length&&(order.items||[]).every(i=>!i.packed&&!i.shipped&&!i.received)}
export function editedRequestItems(state,prior,items){
 if(!canEditRequest(prior))throw Error('คลังรับงานแล้ว ไม่สามารถแก้ไขใบเบิกได้');
 if(!Array.isArray(items)||!items.length)throw Error('ต้องมีสินค้าอย่างน้อย 1 รายการ');
 const seen=new Set();return items.map(i=>{if(seen.has(i.id)||!Number.isFinite(i.qty)||i.qty<=0||i.qty>1000000)throw Error('สินค้าซ้ำหรือจำนวนไม่ถูกต้อง');seen.add(i.id);const prev=prior.items.find(p=>p.id===i.id);
 if(prev){for(const key of new Set([...Object.keys(prev),...Object.keys(i)]))if(key!=='qty'&&JSON.stringify(prev[key])!==JSON.stringify(i[key]))throw Error('ไม่มีสิทธิ์แก้ยอดจัดและต้นทุน');return {...prev,qty:i.qty}}
 const p=state.products.find(p=>p.id===i.id&&p.active!==false);if(!p||i.packed||i.shipped||i.received)throw Error('สินค้าใหม่หรือยอดส่งไม่ถูกต้อง');
 return {id:p.id,productName:p.name,productUnit:p.unit,productCategory:p.category,department:resolveDepartment(p),ingredientSource:ingredientSource(p),qty:i.qty,packed:0,shipped:0,received:0};
 });
}
