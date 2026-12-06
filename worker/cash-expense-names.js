const ID='cash-expense-names:v1';
export const defaultExpenseNames=['ข้าว','น้ำดื่ม','ถุงบรรจุอาหาร','น้ำมัน','แก๊ส','ค่าขนส่ง','อุปกรณ์ทำความสะอาด'];
export function mergeExpenseNames(existing,lines){
 const result=[],seen=new Set();
 for(const raw of [...existing,...lines.map(l=>l?.ref)]){
  if(typeof raw!=='string')continue;
  const value=raw.normalize('NFC').replace(/\s+/g,' ').trim().slice(0,160),key=value.toLocaleLowerCase();
  if(!value||seen.has(key))continue;seen.add(key);result.push(value);
 }
 return result.slice(0,500).sort((a,b)=>a.localeCompare(b,'th'));
}
export async function readExpenseNames(db){
 const row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(ID).first();
 const state=row?JSON.parse(row.body):{};return visibleExpenseNames(mergeExpenseNames(state.names||defaultExpenseNames,[]),state.retired||[]);
}
export async function rememberExpenseNames(db,lines,user){
 if(!lines?.length)return true;
 for(let attempt=0;attempt<3;attempt++){
  const row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(ID).first();
  const state=row?JSON.parse(row.body):{},old=state.names||defaultExpenseNames,names=visibleExpenseNames(mergeExpenseNames(old,lines),state.retired||[]);
  if(JSON.stringify(names)===JSON.stringify(mergeExpenseNames(old,[])))return true;
  const body=JSON.stringify({...state,names,updatedAt:Date.now(),updatedBy:user.id});
  const result=row?await db.prepare('UPDATE documents SET body=?,version=version+1 WHERE id=? AND version=?').bind(body,ID,row.version).run():await db.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(ID,body).run();
  if(result.meta.changes===1)return true;
 }
 return false;
}

const expenseNameKey=s=>String(s||'').normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase();
export function visibleExpenseNames(names,retired){const hidden=new Set(retired.map(expenseNameKey));return names.filter(n=>!hidden.has(expenseNameKey(n)))}
export async function expenseChoices(db,lines=[]){const row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(ID).first(),state=row?JSON.parse(row.body):{};return visibleExpenseNames(mergeExpenseNames(state.names||defaultExpenseNames,lines),state.retired||[])}
export async function manageExpenseNames(req,db,user){
 const json=(v,s=200)=>Response.json(v,{status:s,headers:{'cache-control':'no-store'}});
 if(!['admin','manager'].includes(user.role)||user.trial)return json({error:'เฉพาะส่วนกลาง'},403);
 const row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(ID).first(),state=row?JSON.parse(row.body):{};
 const records=await db.prepare('SELECT id,body FROM documents WHERE id LIKE ?').bind('cash-close:%').all();
 const lines=(records.results||[]).flatMap(r=>JSON.parse(r.body).events?.at(-1)?.values?.expenseLines||[]),names=visibleExpenseNames(mergeExpenseNames(state.names||defaultExpenseNames,lines),state.retired||[]);
 if(req.method==='GET')return json({names,version:row?.version||0});
 if(req.method!=='POST')return json({},405);if(user.centralEditsLocked)return json({error:'บัญชีนี้ดูข้อมูลอย่างเดียว'},403);
 let input;try{const text=await req.text();if(text.length>2000)throw Error();input=JSON.parse(text)}catch{return json({error:'ข้อมูลไม่ถูกต้อง'},400)}
 if(input.version!==(row?.version||0))return json({error:'รายชื่อเปลี่ยนจากอีกเครื่อง กรุณาเปิดจัดการใหม่'},409);
 const old=names.find(n=>expenseNameKey(n)===expenseNameKey(input.name));if(!old)return json({error:'ไม่พบชื่อค่าใช้จ่าย'},400);
 let next=names.filter(n=>expenseNameKey(n)!==expenseNameKey(old)),retired=mergeExpenseNames(state.retired||[],[{ref:old}]);
 if(input.action==='rename'){const value=String(input.newName||'').normalize('NFC').replace(/\s+/g,' ').trim();if(!value||value.length>160)return json({error:'ระบุชื่อใหม่ไม่เกิน 160 ตัวอักษร'},400);next=mergeExpenseNames(next,[{ref:value}]);retired=retired.filter(n=>expenseNameKey(n)!==expenseNameKey(value))}else if(input.action!=='delete')return json({error:'คำสั่งไม่ถูกต้อง'},400);
 const body=JSON.stringify({...state,names:next,retired,history:[...(state.history||[]),{action:input.action,name:old,newName:input.newName||'',actor:user.id,at:Date.now()}],updatedAt:Date.now(),updatedBy:user.id});
 const result=row?await db.prepare('UPDATE documents SET body=?,version=version+1 WHERE id=? AND version=?').bind(body,ID,row.version).run():await db.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(ID,body).run();
 if(result.meta.changes!==1)return json({error:'รายชื่อเปลี่ยนจากอีกเครื่อง กรุณาเปิดจัดการใหม่'},409);return json({names:next,version:(row?.version||0)+1});
}
