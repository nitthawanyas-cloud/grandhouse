import {validateDepartments,resolveDepartment} from './departments.js';
import {alternativeRequisitionUnit} from './requisition-units.js';
export const editableProductFields=['name','category','unit','cost','department','ingredientSource','note','alternateUnit','unitsPerBase'];
function updateCatalogStatus(state,{id,expected,action}){
 if(!['delete-duplicate','restore-duplicate','activate-product'].includes(action))throw Error('คำสั่งจัดการสินค้าไม่ถูกต้อง');
 const next=structuredClone(state),product=next.products.find(p=>p.id===id);
 if(!product)throw Error('ไม่พบสินค้า');
 if(!expected||[...editableProductFields,'active','duplicateDeletedAt'].some(key=>JSON.stringify(product[key]??null)!==JSON.stringify(expected[key]??null)))
  throw Error('สินค้านี้ถูกแก้จากอีกหน้าต่างแล้ว กรุณาเปิดรายการใหม่');
 if(action==='activate-product'){
  if(product.duplicateDeletedAt)throw Error('กู้คืนรายการก่อนเปิดใช้งาน');
  if(next.products.some(p=>p.id!==id&&p.active!==false&&p.category===product.category&&p.name.trim().toLowerCase()===product.name.trim().toLowerCase()))
   throw Error('มีสินค้าชื่อนี้ที่เปิดใช้งานอยู่แล้ว');
  product.active=true;
  return next;
 }
 if(action==='restore-duplicate'){
  if(!product.duplicateDeletedAt)throw Error('รายการนี้ไม่ได้ถูกลบ');
  delete product.duplicateDeletedAt;
 }else{
  if(product.duplicateDeletedAt)throw Error('รายการนี้ถูกลบแล้ว');
  product.duplicateDeletedAt=new Date().toISOString();
  if(next.cart)delete next.cart[id];
  for(const draft of Object.values(next.drafts||{}))if(draft)delete draft[id];
 }
 product.active=false;
 return next;
}
export function updateOneProduct(state,input){if(input.action!==undefined)return updateCatalogStatus(state,input);const {id,expected,values}=input;if(typeof id!=='string'||!id||!values)throw Error('ข้อมูลสินค้าไม่ถูกต้อง');const next=structuredClone(state),p=next.products.find(p=>p.id===id);if(p){if(p.duplicateDeletedAt)throw Error('กู้คืนรายการก่อนแก้ไข');if(!expected||[...editableProductFields,'active','duplicateDeletedAt'].some(k=>JSON.stringify(p[k]??null)!==JSON.stringify(expected[k]??null)))throw Error('สินค้านี้ถูกแก้จากอีกหน้าต่างแล้ว กรุณาเปิดรายการใหม่เพื่อตรวจสอบก่อนบันทึก');for(const o of next.orders)for(const i of o.items)if(i.id===id){if(!i.department)i.department=resolveDepartment(p);if(!i.productName){i.productName=p.name;i.productUnit=p.unit;if(!i.productCategory)i.productCategory=p.category}}}else if(expected)throw Error('ไม่พบสินค้า');
 const v={};for(const k of editableProductFields)v[k]=values[k];for(const [k,max] of [['name',160],['category',80],['unit',40]])if(typeof v[k]!=='string'||!v[k].trim()||v[k].length>max)throw Error('ชื่อ หมวดหมู่ หรือหน่วยสินค้าไม่ถูกต้อง');if(v.alternateUnit||v.unitsPerBase!=null){
 if(typeof v.alternateUnit!=='string'||v.alternateUnit.length>40||!alternativeRequisitionUnit(v))throw Error('ระบุหน่วยเบิกเพิ่มเติมและจำนวนต่อหน่วยหลักให้ถูกต้อง');
 v.alternateUnit=v.alternateUnit.trim();
}else if(Object.hasOwn(values,'alternateUnit')||Object.hasOwn(values,'unitsPerBase')){v.alternateUnit=null;v.unitsPerBase=null}
else{delete v.alternateUnit;delete v.unitsPerBase}
if(v.cost!==null&&(!Number.isFinite(v.cost)||v.cost<0||v.cost>1000000))throw Error('ต้นทุนไม่ถูกต้อง');if(typeof v.note!=='string'||v.note.length>2000)throw Error('หมายเหตุยาวเกินไป');if((!p||p.active!==false&&(p.name!==v.name||p.category!==v.category))&&next.products.some(x=>x.id!==id&&x.active!==false&&x.name.trim().toLowerCase()===v.name.trim().toLowerCase()&&x.category===v.category))throw Error('มีสินค้าชื่อนี้ในหมวดเดียวกันแล้ว');validateDepartments({...next,products:[v]});if(p)Object.assign(p,v);else next.products.push({id,...v,active:true});const sid=next.productSubdepartments?.[id];if(sid&&!next.subdepartments?.some(s=>s.id===sid&&s.department===v.department))delete next.productSubdepartments[id];return next}
