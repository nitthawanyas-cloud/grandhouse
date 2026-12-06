// One-time owner-requested consolidation. Never replay historic shipments into stock.
export function consolidateGrandsIntoCentral(state,at=new Date().toISOString()){
 if(state.warehouseTransferV1)return false;
 let products=0,orders=0,shipments=0;
 for(const p of state.products||[])if(p.department==='คลังเดอะแกรนส์'){p.department='คลังกลาง';products++}
 const departments=state.departments||[];if(!departments.includes('คลังกลาง'))state.departments=[...departments,'คลังกลาง'];
 for(const o of state.orders||[]){
  // Department responsibility and fulfillment source are separate dimensions.
  for(const i of o.items||[])if(i.department==='คลังเดอะแกรนส์'){i.originalDepartment=i.originalDepartment||i.department;i.department='คลังกลาง'}
  if(o.source!=='main-branch')continue;
  o.originalSource='main-branch';o.source='central';orders++;
  for(const b of o.shipments||[]){b.originalSource='main-branch';shipments++}
  (o.logs||(o.logs=[])).push({at:Date.parse(at),message:'ย้ายใบเบิกจากคลังเดอะแกรนส์มาคลังกลาง · ยอดส่งเดิมไม่หักสต็อกหรือคิดต้นทุนย้อนหลัง'});
 }
 for(const pref of Object.values(state.orderPrefs||{}))if(pref?.source==='main-branch')pref.source='central';
 // Existing inventory already belongs to central: retain IDs, balances, links, ledgers and plans exactly.
 state.warehouseTransferV1={at,from:'main-branch',to:'central',products,orders,shipments,historyPolicy:'preserve-no-retroactive-stock-or-cost'};
 return true;
}
