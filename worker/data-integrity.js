import {alternativeRequisitionUnit} from './requisition-units.js';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a,b)=>Math.abs(a-b)<1e-6;
export function validateOrderChanges(old,next){
 for(const o of next.orders){const prior=old.orders.find(p=>p.id===o.id);if(prior&&equal(prior,o))continue;
  if(!prior||!equal(prior.items,o.items))for(const item of o.items){
   const before=prior?.items.find(line=>line.id===item.id);
   if(before){
    if(item.stockFactor!==before.stockFactor||
       before.stockFactor!==undefined&&item.productUnit!==before.productUnit)throw Error('เปลี่ยนหน่วยของรายการที่ส่งใบเบิกแล้วไม่ได้');
    continue;
   }
   const p=next.products.find(product=>product.id===item.id);
   const alternate=alternativeRequisitionUnit(p);
   if(item.stockFactor!==undefined){
    if(!alternate||item.stockFactor!==alternate.factor||item.productUnit!==alternate.unit)
     throw Error('หน่วยเบิกหรืออัตราแปลงไม่ตรงกับทะเบียนสินค้า');
   }else if(alternate&&item.productUnit!==undefined&&item.productUnit!==p.unit){
    throw Error('หน่วยเบิกไม่ตรงกับทะเบียนสินค้า');
   }
  }
  if(!prior||!equal(prior.items,o.items)){const seen=new Set();for(const i of o.items){if(seen.has(i.id))throw Error('สินค้าในใบเบิกซ้ำ กรุณารวมเป็นรายการเดียว');seen.add(i.id);if(!Number.isFinite(i.received??0)||(i.received??0)<0||(i.received??0)>(i.shipped||0))throw Error('ยอดรับต้องไม่เกินยอดส่งจริง')}}
  const batches=o.shipments||[],oldBatches=prior?.shipments||[];
  for(const batch of batches){
   if(oldBatches.some(previous=>equal(previous,batch)))continue;
   const ids=new Set();
   for(const shipment of batch.items||[]){
    const product=next.products.find(p=>p.id===shipment.id);
    const item=o.items.find(item=>item.id===shipment.id);
    if(item?.requestRemovedAt)throw Error('รายการนี้ยกเลิกยอดเบิกแล้ว');
    const unit=item?.stockFactor===undefined?product?.unit:item.productUnit;
    if(!product||shipment.unit!==unit)throw Error('หน่วยส่งจริงต้องตรงกับหน่วยใบเบิก');
    if(ids.has(shipment.id))throw Error('สินค้าในรอบส่งซ้ำ');
    ids.add(shipment.id);
    if(item?.stockFactor!==undefined&&!oldBatches.some(previous=>previous.id===batch.id)&&shipment.source!=='main-branch'){
     shipment.unitCost=Number.isFinite(product.cost)&&product.cost>=0?product.cost*item.stockFactor:null;
    }
   }
  }
  if(batches.length&&(!prior||!equal(oldBatches,batches)||!equal(prior.items,o.items))){
   const sums=new Map();for(const b of batches)for(const i of b.items||[])sums.set(i.id,(sums.get(i.id)||0)+i.qty);
   for(const i of o.items)if(!close(i.shipped||0,sums.get(i.id)||0))throw Error('ยอดส่งสะสมไม่ตรงกับรายละเอียดรอบส่ง');
   for(const id of sums.keys())if(!o.items.some(i=>i.id===id))throw Error('มีรอบส่งที่ไม่มีสินค้าในใบเบิก');
  }
 }
}
export function preventLeftoverRemoval(old,next,user){if(user.role!=='branch')return;const b=user.branch;for(const [day,r] of Object.entries(old.dailyLeftovers?.[b]||{}))for(const id of Object.keys(r.items||{}))if(!next.dailyLeftovers?.[b]?.[day]?.items?.[id])throw Error('ไม่สามารถลบประวัติของเหลือเดิม กรอก 0 หรือแก้จำนวนแทน');}
