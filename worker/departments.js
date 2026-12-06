import {syncSubdepartmentParent} from './subdepartments.js';
import {catalogGroup} from './catalog-groups.js';
export const DEPARTMENTS=['ห้องอาหาร','ห้องของหวาน','ห้องสลัด','ห้องผลไม้','ครัวกลาง','คลังเดอะแกรนส์'];
export const INGREDIENT_SOURCES={market:'สั่งจากตลาด','the-grands':'จากเดอะแกรนส์'};
export function resolveDepartment(p={}){if(typeof p.department==='string'&&p.department.trim())return p.department;const sheet={FOOD:'ห้องอาหาร',DESSERT:'ห้องของหวาน',SALAD:'ห้องสลัด',FRUITS:'ห้องผลไม้','CENTRAL KITCHEN':'ครัวกลาง'};const category={อาหาร:'ห้องอาหาร',ของหวาน:'ห้องของหวาน',สลัด:'ห้องสลัด',ผลไม้:'ห้องผลไม้',ครัวกลาง:'ครัวกลาง'};return category[p.category]||sheet[p.excelSheet]||'คลังเดอะแกรนส์'}
export function ingredientSource(p){return catalogGroup(p)==='วัตถุดิบ'&&Object.hasOwn(INGREDIENT_SOURCES,p.ingredientSource)?p.ingredientSource:null}
export function departmentList(state){return state.departments||DEPARTMENTS}
export function initializeDepartments(state){let changed=false;if(!state.departmentLayoutV1){for(const p of state.products){p.department=resolveDepartment(p);p.ingredientSource=ingredientSource(p)}state.departmentLayoutV1=true;changed=true}if(!state.departments){state.departments=[...new Set([...DEPARTMENTS,...state.products.map(p=>resolveDepartment(p))])];changed=true}return changed}
const normalized=name=>name.trim().replace(/\s+/g,' ').toLocaleLowerCase();
export function validateDepartments(state){const deps=departmentList(state);if(!Array.isArray(deps)||!deps.length||deps.length>50||deps.some(d=>typeof d!=='string'||!d.trim()||d!==d.trim()||d.length>80)||new Set(deps.map(normalized)).size!==deps.length)throw Error('ชื่อแผนกต้องไม่ซ้ำ มี 1–50 แผนก และไม่เกิน 80 ตัวอักษร');for(const p of state.products){if(p.department!==undefined&&!deps.includes(p.department))throw Error('แผนกไม่ถูกต้อง');if(p.ingredientSource!==undefined&&p.ingredientSource!==null&&!Object.hasOwn(INGREDIENT_SOURCES,p.ingredientSource))throw Error('แหล่งวัตถุดิบไม่ถูกต้อง')}}
export function changeDepartment(state,action,from,value){const deps=[...departmentList(state)],name=String(value||'').trim().replace(/\s+/g,' ');if(!['add','rename','delete'].includes(action))throw Error('คำสั่งแผนกไม่ถูกต้อง');if(action!=='add'&&!deps.includes(from))throw Error('ไม่พบแผนก');if(action==='delete'){if(deps.length===1)throw Error('ต้องเหลืออย่างน้อย 1 แผนก');if(name===from||!deps.includes(name))throw Error('เลือกแผนกสำหรับย้ายสินค้า')}else if(!name||name.length>80||deps.some(d=>d!==from&&normalized(d)===normalized(name))||(action==='add'&&deps.length>=50))throw Error('ชื่อแผนกว่าง ซ้ำ หรือยาวเกินไป');
 if(action==='add'){state.departments=[...deps,name];return}
 const affected=state.products.filter(p=>resolveDepartment(p)===from);for(const p of affected){for(const o of state.orders||[])for(const i of o.items||[])if(i.id===p.id&&!i.department)i.department=from;p.department=name}
 syncSubdepartmentParent(state,action,from,name);
 state.departments=action==='rename'?deps.map(d=>d===from?name:d):deps.filter(d=>d!==from);
}
