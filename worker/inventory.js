import {requisitionCostOnly} from './requisition-units.js';
export function itemWarehouse(order,item,p={}){
 if(requisitionCostOnly(item.id))return 'central';
 const material=Object.hasOwn(p,'ingredientSource')?p.ingredientSource:item.ingredientSource;
 if(material==='market')return 'central';
 if(material==='the-grands')return 'main-branch';
 const department=p.department||item.department;
 if(department==='คลังเดอะแกรนส์')return 'main-branch';
 if(department==='คลังกลาง')return 'central';
 return order.source==='main-branch'?'main-branch':'central';
}
const num=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e9;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const norm=x=>String(x||'').trim().replace(/\s+/g,' ').toLowerCase();
export function initializeInventory(state,rows){
 if(state.inventory?.version)return false;
 const items=structuredClone(rows),links={};
 for(const item of items){
  const matches=state.products.filter(p=>p.active!==false&&norm(p.name)===norm(item.name)&&norm(p.unit)===norm(item.unit));
  let p=matches.length===1?matches[0]:state.products.find(p=>p.id===item.id);
  if(!p){p={id:item.id,name:item.name,unit:item.unit,category:'วัตถุดิบคลัง',excelSheet:'STOCK',cost:item.cost,active:true};state.products.push(p)}
  links[p.id]=item.id;
 }
 state.inventory={version:'stock-workbook-20261103-v1',source:'สต๊อกสินค้าแกรนด์เฮ้าส์(ใหม่).xlsx',items,links,movements:[],initializedAt:new Date().toISOString()};
 return true;
}
export function inventoryBalance(inventory,id){const p=inventory?.items.find(x=>x.id===id);if(!p)return null;let value=p.opening;for(const m of inventory.movements||[])if(m.stockId===id){if(m.type==='count')value=m.qty;else if(value!==null)value+=m.qty}return value===null?null:Math.round(value*1e6)/1e6}
export function stockItemFromProduct(p){
 return {id:'manual-stock:'+p.id,code:'',name:p.name,unit:p.unit,cost:num(p.cost)&&p.cost>=0?p.cost:null,opening:null,target:0,note:'สร้างจากรายการเบิก'};
}
export function reconcileInventory(old,next){
 if(!old.inventory)return;
 let source=old.inventory;const input=next.inventory;
 if(!input||!Array.isArray(input.items)||input.items.length<source.items.length||source.items.some((p,i)=>!equal({...p,target:0},{...input.items[i],target:0}))||input.version!==source.version)throw Error('แก้ยอดตั้งต้นหรือทะเบียนสต็อกไม่ได้ ให้ใช้รับเข้า / ตรวจนับ');
 const stockIds=new Set(source.items.map(p=>p.id)),added=input.items.slice(source.items.length);
 for(const item of added){
  const p=next.products.find(p=>item.id==='manual-stock:'+p.id&&p.active!==false);
  if(!p||stockIds.has(item.id)||!equal(item,stockItemFromProduct(p))||input.links?.[p.id]!==item.id)throw Error('ทะเบียนสต็อกใหม่ต้องสร้างจากสินค้าและยังไม่ระบุยอดตั้งต้น');
  stockIds.add(item.id);
 }
 source={...source,items:[...source.items,...added]};
 for(const p of input.items)if(!Number.isFinite(p.target)||p.target<0||p.target>1000000)throw Error('Target ต้องเป็นตัวเลขตั้งแต่ 0 ถึง 1,000,000');
 const movements=[...(source.movements||[])],byId=new Map(movements.map(m=>[m.id,m]));
 if(!Array.isArray(input.movements))throw Error('ประวัติสต็อกไม่ถูกต้อง');
 for(const m of movements)if(!equal({...m,at:0},{...input.movements.find(x=>x.id===m.id),at:0}))throw Error('ลบหรือแก้ประวัติสต็อกไม่ได้');
 const links=input.links||{};for(const [pid,sid] of Object.entries(links)){const p=next.products.find(p=>p.id===pid),s=source.items.find(s=>s.id===sid);if(!p||!s||norm(p.unit)!==norm(s.unit))throw Error('เชื่อมสต็อกได้เมื่อหน่วยตรงกันเท่านั้น')}
 const purchaseSuppliers=input.purchaseSuppliers||source.purchaseSuppliers||{};for(const [sid,v] of Object.entries(purchaseSuppliers)){if(!source.items.some(i=>i.id===sid)||!v||!['makro','other'].includes(v.kind)||typeof v.code!=='string'||v.code.length>32||v.kind==='makro'&&!/^\d{5,8}$/.test(v.code))throw Error('ผู้ขายหรือรหัสแม็คโครไม่ถูกต้อง')}const working={...source,links,movements,purchaseSuppliers};
 const seen=new Set();for(const m of input.movements){if(typeof m.id!=='string'||seen.has(m.id))throw Error('รหัสประวัติสต็อกซ้ำ');seen.add(m.id);if(byId.has(m.id)||m.type==='shipment')continue;
 if(!source.items.some(s=>s.id===m.stockId)||!['receipt','count','manual-issue'].includes(m.type)||!num(m.qty)||(m.type==='manual-issue'?m.qty>=0:m.qty<0)||(m.type==='receipt'&&m.qty===0)||!/^\d{4}-\d{2}-\d{2}$/.test(m.date||'')||!m.reason?.trim())throw Error('ข้อมูลรับเข้า / ตรวจนับไม่ถูกต้อง');
 if(m.type==='manual-issue'){const balance=inventoryBalance(working,m.stockId);if(balance===null||balance+m.qty<0)throw Error('สต็อกไม่พอสำหรับคีย์ออก')}movements.push({...m,at:Date.now()});}
 for(const o of next.orders){if(o.source!==undefined&&!['central','main-branch'].includes(o.source))throw Error('แหล่งเบิกไม่ถูกต้อง');const prior=old.orders.find(x=>x.id===o.id);if(o.originalSource!==prior?.originalSource)throw Error('แก้ประวัติแหล่งเบิกเดิมไม่ได้');if(prior&&(prior.shipments||[]).length&&(prior.source||'central')!==(o.source||'central'))throw Error('เปลี่ยนแหล่งเบิกของใบเดิมไม่ได้ ให้สร้างใบใหม่')}
 const batches=new Set();for(const o of next.orders)for(const b of o.shipments||[]){if(!b.id||batches.has(b.id))throw Error('รหัสรอบส่งซ้ำ');batches.add(b.id);const prior=old.orders.find(x=>x.id===o.id)?.shipments?.find(x=>x.id===b.id);if(b.originalSource!==prior?.originalSource)throw Error('แก้ประวัติแหล่งส่งเดิมไม่ได้');if(prior){if(!equal(prior,b)){
 // Existing batches retain their quantities, except completed backdated corrections without stock movements.
 const shape=x=>({id:x.id,date:x.date,items:x.items.map(i=>({id:i.id,qty:i.qty,unit:i.unit}))});if(!equal(shape(prior),shape(b))&&!(o.backdated&&o.status==='done'&&old.orders.find(x=>x.id===o.id)?.backdated&&['done','shipped'].includes(old.orders.find(x=>x.id===o.id)?.status)&&!movements.some(m=>m.orderId===o.id)))throw Error('แก้จำนวนรอบส่งเก่าไม่ได้');}continue}
 const quantities=new Map();for(const i of b.items||[]){if(!num(i.qty)||i.qty<=0)throw Error('จำนวนส่งจริงไม่ถูกต้อง');const warehouse=itemWarehouse(o,i,next.products.find(p=>p.id===i.id));if(i.source!==undefined&&i.source!==warehouse)throw Error('คลังของสินค้าไม่ตรงกับทะเบียน');i.source=warehouse;if(warehouse==='main-branch'){i.unitCost=null;i.costBasis='excluded-source';continue}if(o.historicalFulfilled){i.costBasis='historical-reference';continue}const p=next.products.find(p=>p.id===i.id),material=p&&Object.hasOwn(p,'ingredientSource')?p.ingredientSource:i.ingredientSource;const factor=o.items.find(item=>item.id===i.id)?.stockFactor;
 if(material==='market'||requisitionCostOnly(i.id))continue;
 const sid=links[i.id];if(sid)quantities.set(sid,(quantities.get(sid)||0)+i.qty*(factor??1))}
 for(const [sid,q] of quantities){const balance=inventoryBalance(working,sid),s=source.items.find(x=>x.id===sid);if(balance===null||balance+1e-6<q)throw Error('สต็อกไม่พอหรือยังไม่ทราบยอด: '+s.name);movements.push({id:'ship:'+b.id+':'+sid,stockId:sid,type:'shipment',qty:-q,date:b.date,branch:o.branch,orderId:o.id,reason:'ส่งจริง '+o.id,at:Date.now()})}}
 // Incoming shipment rows are never trusted; generated once from newly committed batches.
 next.inventory={...source,items:input.items.map(p=>({...p})),links,movements,...(Object.keys(purchaseSuppliers).length?{purchaseSuppliers}:{})};
}

export function stockSupplier(inventory,item){return inventory?.purchaseSuppliers?.[item.id]||{kind:/^\d{5,6}$/.test(String(item.code))?'makro':'other',code:String(item.code||'')}}
