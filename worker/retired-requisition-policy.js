// Only new requisitions are blocked. Keep historical routing and stock rules intact.
export function validateNewRequisitionSources(old,next,itemWarehouse){
 const prior=new Map((old.orders||[]).map(o=>[o.id,o]));
 const products=new Map((next.products||[]).map(p=>[p.id,p]));
 for(const order of next.orders||[]){
  const existing=prior.get(order.id);
  if(existing){
   if(existing.source!=='main-branch'&&order.source==='main-branch')throw Error('ปิดการเปลี่ยนใบเบิกไปคลังเดอะแกรนส์แล้ว');
   continue;
  }
  if(order.source==='main-branch'||(order.items||[]).some(item=>itemWarehouse(order,item,products.get(item.id)||{})==='main-branch'))
   throw Error('ปิดการเบิกใหม่จากคลังเดอะแกรนส์แล้ว กรุณาตรวจสอบทะเบียนสินค้าและเลือกแหล่งเบิกที่ถูกต้อง');
 }
}
