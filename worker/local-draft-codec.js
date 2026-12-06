// Device drafts contain only changed records, never two copies of the entire database.
export const LOCAL_DRAFT_FORMAT='grand-house-local-delta-v1';
const draftEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const draftEntities=a=>Array.isArray(a)&&a.every(x=>x&&typeof x==='object'&&typeof x.id==='string')&&new Set(a.map(x=>x.id)).size===a.length;
const draftSafeKey=k=>!['__proto__','constructor','prototype'].includes(k);
export function packLocalDraft(base,state,extra={}){
 if(!base||!state||typeof base!=='object'||typeof state!=='object')throw Error('ร่างไม่มีข้อมูลต้นฉบับ');
 const changes={};
 for(const key of new Set([...Object.keys(base),...Object.keys(state)])){
  if(!draftSafeKey(key))throw Error('ชื่อข้อมูลร่างไม่ถูกต้อง');if(draftEqual(base[key],state[key]))continue;
  if(draftEntities(base[key])&&draftEntities(state[key])){const maps=[base[key],state[key]].map(a=>new Map(a.map(v=>[v.id,v]))),rows=[];for(const id of new Set([...maps[0].keys(),...maps[1].keys()])){if(draftEqual(maps[0].get(id),maps[1].get(id)))continue;rows.push({id,hadBefore:maps[0].has(id),hadAfter:maps[1].has(id),...(maps[0].has(id)?{before:maps[0].get(id)}:{}),...(maps[1].has(id)?{after:maps[1].get(id)}:{})})}changes[key]={kind:'entities',beforeOrder:base[key].map(v=>v.id),afterOrder:state[key].map(v=>v.id),rows};}
  else changes[key]={kind:'value',hadBefore:Object.hasOwn(base,key),hadAfter:Object.hasOwn(state,key),...(Object.hasOwn(base,key)?{before:base[key]}:{}),...(Object.hasOwn(state,key)?{after:state[key]}:{})};
 }
 const {base:ignoredBase,state:ignoredState,format:ignoredFormat,changes:ignoredChanges,...metadata}=extra;
 return JSON.parse(JSON.stringify({...metadata,format:LOCAL_DRAFT_FORMAT,changes}));
}
export function unpackLocalDraft(saved,latest){
 if(!saved||saved.format!==LOCAL_DRAFT_FORMAT)return saved;
 if(!saved.changes||typeof saved.changes!=='object'||Array.isArray(saved.changes))throw Error('ร่างไม่สมบูรณ์');
 function side(name){const result=structuredClone(latest);for(const [key,c] of Object.entries(saved.changes)){
  if(!draftSafeKey(key))throw Error('ชื่อข้อมูลร่างไม่ถูกต้อง');
  if(c.kind==='entities'){if(!Array.isArray(c.rows)||!Array.isArray(c[name+'Order']))throw Error('รายการร่างไม่สมบูรณ์');const map=new Map((draftEntities(result[key])?result[key]:[]).map(v=>[v.id,v]));for(const row of c.rows){const present=row[name==='before'?'hadBefore':'hadAfter'];if(present){if(row[name]?.id!==row.id)throw Error('รหัสในร่างไม่ตรงกัน');map.set(row.id,structuredClone(row[name]))}else map.delete(row.id)}const ids=[...new Set([...c[name+'Order'],...map.keys()])];result[key]=ids.filter(id=>map.has(id)).map(id=>map.get(id));}
  else if(c.kind==='value'){if(c[name==='before'?'hadBefore':'hadAfter'])result[key]=structuredClone(c[name]);else delete result[key]}
  else throw Error('รูปแบบร่างไม่ถูกต้อง');
 }return result}
 const {format,changes,...metadata}=saved;return {...metadata,base:side('before'),state:side('after')};
}
export function storeLocalDraft(storage,key,base,state,extra={}){
 const text=JSON.stringify(packLocalDraft(base,state,extra));storage.setItem(key,text);if(storage.getItem(key)!==text)throw Error('ตรวจฉบับร่างหลังบันทึกไม่ผ่าน');return true;
}
export function readLocalDraft(storage,key,latest){
 const raw=storage.getItem(key);if(!raw)return null;let saved=JSON.parse(raw);
 // Replace only this legacy copy after an exact roundtrip; a quota error leaves the original intact.
 if(saved.format!==LOCAL_DRAFT_FORMAT&&saved.base&&saved.state){try{const packed=packLocalDraft(saved.base,saved.state,saved),restored=unpackLocalDraft(packed,saved.base);if(!draftEqual(restored.base,saved.base)||!draftEqual(restored.state,saved.state))throw Error('ทดสอบกู้คืนร่างไม่ผ่าน');const text=JSON.stringify(packed);storage.setItem(key,text);if(storage.getItem(key)!==text){storage.setItem(key,raw);throw Error('ตรวจร่างที่ย่อไม่ผ่าน')}saved=packed}catch{/* Keep and restore the original legacy copy. */}}
 return unpackLocalDraft(saved,latest);
}
