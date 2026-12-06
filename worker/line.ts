import {recentOrderAlerts,recentCashAlerts,flushCashAlerts,sendMarketLineReport,requisitionImageSource,setRequisitionImagesSaved} from './line-delivery.js';
import {flushOrderAlerts,listLineDeliveries,confirmLineDelivery,requisitionLineStatus,requisitionSharing} from './requisition-sharing.js';
import {lineFailure} from './line-errors.js';
import {sessionUser} from './auth';
import {canManageCentralEditAccess} from './central-edit-access';
import {sealLineConfig,openLineConfig,verifyLineSignature,linePairTarget} from './line-security.js';
const ID='line-connection-v1';
const json=(data:any,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
async function load(env:any){const doc=await env.DB.prepare('SELECT body,version FROM documents WHERE id=?').bind(ID).first();return {value:doc?await openLineConfig(doc.body,env.GH_LINE_CONFIG_KEY):{},version:doc?.version||0}}
async function save(env:any,value:any,version:number){const body=await sealLineConfig(value,env.GH_LINE_CONFIG_KEY);const r=version?await env.DB.prepare('UPDATE documents SET body=?,version=version+1 WHERE id=? AND version=?').bind(body,ID,version).run():await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(ID,body).run();if(r.meta.changes!==1)throw Error('conflict')}
function status(value:any,req:Request,ready:boolean){return {ready,configured:!!(value.token&&value.secret),bot:value.bot?{name:value.bot.displayName,basicId:value.bot.basicId}:null,target:value.target?{type:value.target.type,label:(value.target.type==='group'?'กลุ่ม LINE':'ไลน์ส่วนตัว')+' …'+value.target.id.slice(-6)}:null,pairCode:value.pairExpires>Date.now()?value.pairCode:null,pairExpires:value.pairExpires>Date.now()?value.pairExpires:null,webhookUrl:new URL('/api/line/webhook',req.url).href,lastWebhook:value.lastWebhook||null,lastTest:value.lastTest||null,automaticEnabled:false,requisitionShareMode:requisitionSharing.mode}}
function cashStatus(value:any){
 return {target:value.cashTarget?{label:'กลุ่ม LINE …'+value.cashTarget.id.slice(-6)}:null,
  pairCode:value.cashPairExpires>Date.now()?value.cashPairCode:null,
  pairExpires:value.cashPairExpires>Date.now()?value.cashPairExpires:null,
  enabled:!!value.cashTarget&&value.cashAlertsEnabled===true};
}
export async function lineRoute(req:Request,env:any){const path=new URL(req.url).pathname;if(!path.startsWith('/api/line/'))return null;
if(!env.DB||!env.GH_LINE_CONFIG_KEY)return json({error:'การเชื่อม LINE ยังไม่พร้อม'},503);
try{
if(path==='/api/line/webhook'){
 if(req.method!=='POST')return json({},405);const raw=await req.text();if(raw.length>256000)return json({},413);const cfg=await load(env);if(!await verifyLineSignature(raw,req.headers.get('x-line-signature'),cfg.value.secret))return json({},401);const data=JSON.parse(raw);if(data.destination&&cfg.value.bot?.userId&&data.destination!==cfg.value.bot.userId)return json({},403);let changed=false;
 for(const event of (data.events||[])){
  for(const [branch,pair] of Object.entries(cfg.value.branchPairs||{}) as any){
   const target=linePairTarget(pair,event);
   if(target?.type==='group'&&target.id!==cfg.value.target?.id&&target.id!==cfg.value.cashTarget?.id&&!Object.entries(cfg.value.branchTargets||{}).some(([id,t]:any)=>id!==branch&&t.id===target.id)){
    cfg.value.branchTargets||={};cfg.value.branchTargets[branch]=target;delete cfg.value.branchPairs[branch];changed=true;
   }
  }
  const cashTarget=linePairTarget({pairCode:cfg.value.cashPairCode,pairExpires:cfg.value.cashPairExpires},event);
  if(cashTarget?.type==='group'&&cashTarget.id!==cfg.value.target?.id){
   cfg.value.cashTarget=cashTarget;
   cfg.value.cashAlertsEnabled=false;
   delete cfg.value.cashPairCode;delete cfg.value.cashPairExpires;
   changed=true;
  }
  const target=linePairTarget(cfg.value,event);
  if(target&&target.id!==cfg.value.cashTarget?.id){
   cfg.value.target=target;
   delete cfg.value.pairCode;delete cfg.value.pairExpires;
   changed=true;
  }
 }
 cfg.value.lastWebhook=Date.now();await save(env,cfg.value,cfg.version);return json({ok:true,paired:changed});
}
const caller=await sessionUser(req,env.DB);
if(path==='/api/line/order-trial'&&req.method==='POST'){
 if(!caller||caller.role!=='branch')return json({error:'เข้าสู่ระบบสาขาก่อนทดลอง'},403);
 if(req.headers.get('origin')!==new URL(req.url).origin)return json({error:'Origin ไม่ถูกต้อง'},403);
 return json({error:requisitionSharing.message,mode:requisitionSharing.mode},409);
}

const user=caller;if(!user||!canManageCentralEditAccess(user))return json({error:'เฉพาะเจ้าของและผู้จัดการเว็บกลาง'},403);if(req.method!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)return json({error:'Origin ไม่ถูกต้อง'},403);
if(path==='/api/line/deliveries'&&req.method==='GET')return json({deliveries:await listLineDeliveries(env)});
if(path==='/api/line/requisition-status'&&req.method==='GET'){
 const date=new URL(req.url).searchParams.get('date')||undefined;
 return json(await requisitionLineStatus(env,date));
}
if(path==='/api/line/requisition-images-saved'&&req.method==='POST'){
 const raw=await req.text();
 if(raw.length>2048)return json({error:'ข้อมูลยาวเกินไป'},413);
 const input=JSON.parse(raw);
 if(typeof input?.id!=='string'||!input.id||input.id.length>500||typeof input.saved!=='boolean')
  return json({error:'กรุณาเลือกใบเบิกและสถานะ'},400);
 const marker=await setRequisitionImagesSaved(env,input.id,input.saved);
 return marker?json(marker):json({error:'ไม่พบใบเบิกที่ตั้งสถานะได้'},404);
}
if(path==='/api/line/requisition-image-source'&&req.method==='GET'){
 const id=new URL(req.url).searchParams.get('id')||'';
 const source=id.length<=500&&await requisitionImageSource(env,id);
 return source?json(source):json({error:'ไม่พบใบเบิกที่ส่งแจ้งเตือนได้'},404);
}
if(path==='/api/line/send-requisition'&&req.method==='POST')return json({error:requisitionSharing.message,mode:requisitionSharing.mode},409);
if(path==='/api/line/confirm-delivery'&&req.method==='POST'){
 const raw=await req.text();
 if(raw.length>2048)return json({error:'ข้อมูลยาวเกินไป'},413);
 const input=JSON.parse(raw);
 if(typeof input?.id!=='string'||!input.id||input.id.length>500)return json({error:'เลือกรายการแจ้งเตือนก่อนยืนยัน'},400);
 const delivery=await confirmLineDelivery(env,input.id);
 return delivery?json({delivery}):json({error:'ไม่พบรายการแจ้งเตือนนี้'},404);
}
const cfg=await load(env);
if(path==='/api/line/branch-settings'&&req.method==='GET'){
 const doc=await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('main').first();
 const branches=doc?JSON.parse(doc.body).branches:[];
 return json({branches:branches.filter((b:any)=>b.active!==false).map((b:any)=>({id:b.id,name:b.name,paired:!!cfg.value.branchTargets?.[b.id],label:cfg.value.branchTargets?.[b.id]?'กลุ่ม LINE …'+cfg.value.branchTargets[b.id].id.slice(-6):'ยังไม่จับคู่',pairCode:cfg.value.branchPairs?.[b.id]?.pairExpires>Date.now()?cfg.value.branchPairs[b.id].pairCode:null}))});
}
if(path==='/api/line/branch-test'&&req.method==='POST'){
 const input=await req.json() as any,target=cfg.value.branchTargets?.[input.branch];
 if(!cfg.value.token||target?.type!=='group')return json({error:'จับคู่กลุ่มสาขาก่อนทดสอบ'},400);
 const doc=await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('main').first();
 const branch=doc?JSON.parse(doc.body).branches.find((b:any)=>b.id===input.branch&&b.active!==false):null;
 if(!branch)return json({error:'ไม่พบสาขาที่เปิดใช้งาน'},400);
 cfg.value.branchLastTest||={};
 if(Date.now()-(cfg.value.branchLastTest[input.branch]||0)<30000)return json({error:'รอ 30 วินาทีก่อนทดสอบอีกครั้ง'},429);
 cfg.value.branchLastTest[input.branch]=Date.now();await save(env,cfg.value,cfg.version);
 const response=await fetch('https://api.line.me/v2/bot/message/push',{method:'POST',headers:{authorization:'Bearer '+cfg.value.token,'content-type':'application/json','X-Line-Retry-Key':crypto.randomUUID()},body:JSON.stringify({to:target.id,messages:[{type:'text',text:'🔔 Grand House · ทดสอบกลุ่มสาขา '+branch.name+'\nข้อความทดสอบ ไม่มีการจัดส่งจริงและไม่เปลี่ยนยอดสต็อก'}]}),signal:AbortSignal.timeout(8000)});
 if(!response.ok)return json({error:lineFailure(response.status,await response.json().catch(()=>({})),[cfg.value.token,cfg.value.secret,target.id])},502);
 return json({ok:true,message:'LINE รับข้อความทดสอบแล้ว กรุณาตรวจในกลุ่มสาขา '+branch.name});
}
if(path==='/api/line/branch-pair'&&req.method==='POST'){
 const input=await req.json() as any;
 const doc=await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('main').first();
 if(!doc||!JSON.parse(doc.body).branches.some((b:any)=>b.id===input.branch&&b.active!==false))return json({error:'เลือกสาขาไม่ถูกต้อง'},400);
 if(!cfg.value.token||!cfg.value.secret)return json({error:'บันทึก LINE OA ก่อน'},400);
 cfg.value.branchPairs||={};cfg.value.branchPairs[input.branch]={pairCode:'GH-SHIP '+Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase(),pairExpires:Date.now()+600000};
 await save(env,cfg.value,cfg.version);return json({ok:true});
}
if(path==='/api/line/settings'&&req.method==='GET')return json({...status(cfg.value,req,true),deliveries:[]});
if(path==='/api/line/settings'&&req.method==='POST'){
 const raw=await req.text();if(raw.length>10000)return json({error:'ข้อมูลยาวเกินไป'},413);const input=JSON.parse(raw),token=String(input.token||'').trim(),secret=String(input.secret||'').trim();if(token.length<20||token.length>4096||!/^[a-f0-9]{32}$/i.test(secret))return json({error:'ตรวจ Channel access token และ Channel secret อีกครั้ง'},400);
 const r=await fetch('https://api.line.me/v2/bot/info',{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(8000)});if(!r.ok)return json({error:'LINE ไม่ยอมรับ Token กรุณาตรวจและคัดลอกใหม่'},400);const bot=await r.json() as any;if(!bot.userId||!bot.displayName)return json({error:'อ่านข้อมูล LINE OA ไม่สำเร็จ'},502);
 const value={...cfg.value,token,secret,bot};if(cfg.value.bot?.userId!==bot.userId){delete value.target;delete value.pairCode;delete value.pairExpires;delete value.cashTarget;delete value.cashPairCode;delete value.cashPairExpires;delete value.cashAlertsEnabled;delete value.cashLastTest;delete value.branchTargets;delete value.branchPairs}await save(env,value,cfg.version);return json(status(value,req,true));
}
if(path==='/api/line/cash-settings'&&req.method==='GET'){
 const jobs=await recentCashAlerts(env);
 return json({...cashStatus(cfg.value),deliveries:jobs.slice(0,8).map(({job}:any)=>({name:job.orderId,status:job.status,error:job.error||''}))});
}
if(path==='/api/line/cash-pair'&&req.method==='POST'){
 if(!cfg.value.token||!cfg.value.secret)return json({error:'เชื่อม LINE OA ให้เรียบร้อยก่อน'},400);
 cfg.value.cashPairCode='GH-CASH '+Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
 cfg.value.cashPairExpires=Date.now()+600000;
 await save(env,cfg.value,cfg.version);
 return json(cashStatus(cfg.value));
}
if(path==='/api/line/cash-alerts'&&req.method==='POST'){
 const input=await req.json() as any;
 if(typeof input.enabled!=='boolean')return json({},400);
 if(input.enabled&&(cfg.value.cashTarget?.type!=='group'||cfg.value.cashTarget.id===cfg.value.target?.id))return json({error:'กรุณาจับคู่กลุ่มรายงานปิดยอดก่อน'},400);
 cfg.value.cashAlertsEnabled=input.enabled;
 await save(env,cfg.value,cfg.version);
 return json(cashStatus(cfg.value));
}
if(path==='/api/line/cash-retry'&&req.method==='POST')return json(await flushCashAlerts(env,fetch,true));
if(path==='/api/line/cash-test'&&req.method==='POST'){
 const target=cfg.value.cashTarget;
 if(!cfg.value.token||target?.type!=='group'||target.id===cfg.value.target?.id)return json({error:'กรุณาจับคู่กลุ่มรายงานปิดยอดก่อน'},400);
 if(Date.now()-(cfg.value.cashLastTest||0)<30000)return json({error:'กรุณารอ 30 วินาทีก่อนทดสอบอีกครั้ง'},429);
 cfg.value.cashLastTest=Date.now();
 await save(env,cfg.value,cfg.version);
 const r=await fetch('https://api.line.me/v2/bot/message/push',{method:'POST',
  headers:{authorization:'Bearer '+cfg.value.token,'content-type':'application/json','X-Line-Retry-Key':crypto.randomUUID()},
  body:JSON.stringify({to:target.id,messages:[{type:'text',text:'🧾 Grand House · ทดสอบกลุ่มรายงานปิดยอด\nข้อความทดสอบ ไม่มีข้อมูลยอดจริง'}]}),
  signal:AbortSignal.timeout(8000)});
 if(!r.ok)return json({error:lineFailure(r.status,await r.json().catch(()=>({})),[cfg.value.token,cfg.value.secret,target.id])},502);
 return json({ok:true,message:'LINE รับข้อความทดสอบแล้ว กรุณาตรวจในกลุ่มรายงานปิดยอด'});
}
if(path==='/api/line/pair'&&req.method==='POST'){if(!cfg.value.token)return json({error:'บันทึก Token และ Secret ก่อน'},400);cfg.value.pairCode='GH '+Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();cfg.value.pairExpires=Date.now()+600000;await save(env,cfg.value,cfg.version);return json(status(cfg.value,req,true))}
if(path==='/api/line/alerts'&&req.method==='POST')return json({...status(cfg.value,req,true),message:requisitionSharing.message});
if(path==='/api/line/market-send'&&req.method==='POST'){
 const input=await req.json() as any;
 if(!['selected','both'].includes(input.range))return json({error:'เลือกช่วงรายงานไม่ถูกต้อง'},400);
 try{return json(await sendMarketLineReport(env,{range:input.range,date:input.date,origin:new URL(req.url).origin}))}
 catch(error){return json({error:error.message},400)}
}
if(path==='/api/line/retry'&&req.method==='POST')return json(await flushOrderAlerts(env,fetch,true));
if(path==='/api/line/diagnostics'&&req.method==='POST'){
 if(!cfg.value.token)return json({error:'บันทึกบัญชี OA ก่อน'},400);
 const results:any[]=[];const check=async(label:string,path:string)=>{const r=await fetch('https://api.line.me'+path,{headers:{authorization:'Bearer '+cfg.value.token},signal:AbortSignal.timeout(8000)});const data=await r.json().catch(()=>({}));if(!r.ok){results.push({label,ok:false,detail:lineFailure(r.status,data,[cfg.value.token,cfg.value.secret,cfg.value.target?.id])});return null}return data};
 const bot=await check('Token / บัญชี OA','/v2/bot/info');if(bot){results.push({label:'Token / บัญชี OA',ok:bot.userId===cfg.value.bot?.userId,detail:bot.userId===cfg.value.bot?.userId?'ใช้งานได้ · '+bot.displayName:'Token เป็นของ OA คนละบัญชี ต้องบันทึกและจับคู่ใหม่'});
 if(cfg.value.target?.type==='group'){const group=await check('กลุ่มปลายทาง','/v2/bot/group/'+encodeURIComponent(cfg.value.target.id)+'/summary');if(group)results.push({label:'กลุ่มปลายทาง',ok:true,detail:'OA เข้าถึงกลุ่มได้ · '+String(group.groupName||'')})}else results.push({label:'ปลายทาง',ok:!!cfg.value.target,detail:cfg.value.target?'จับคู่ไลน์ส่วนตัวแล้ว':'ยังไม่ได้จับคู่ปลายทาง'});
 const quota=await check('โควตาข้อความ','/v2/bot/message/quota'),used=quota?await check('ยอดใช้ข้อความ','/v2/bot/message/quota/consumption'):null;if(quota&&used){const remaining=quota.type==='limited'?Math.max(0,quota.value-used.totalUsage):null;results.push({label:'โควตาข้อความ',ok:remaining===null||remaining>0,detail:'ใช้แล้ว '+used.totalUsage+' ข้อความ'+(remaining===null?' · ไม่จำกัด':' / '+quota.value+' · เหลือ '+remaining)+' · ส่งเข้ากลุ่มนับตามจำนวนผู้รับ'})}}
 return json({results});
}
if(path==='/api/line/test'&&req.method==='POST'){if(!cfg.value.target||!cfg.value.token)return json({error:'จับคู่ปลายทาง LINE ก่อน'},400);if(Date.now()-(cfg.value.lastTest||0)<30000)return json({error:'กรุณารอ 30 วินาทีก่อนทดสอบอีกครั้ง'},429);
 const r=await fetch('https://api.line.me/v2/bot/message/push',{method:'POST',headers:{authorization:'Bearer '+cfg.value.token,'content-type':'application/json','X-Line-Retry-Key':crypto.randomUUID()},body:JSON.stringify({to:cfg.value.target.id,messages:[{type:'text',text:'✅ Grand House · ทดสอบเชื่อม LINE สำเร็จ\nข้อความนี้เป็นการทดสอบการเชื่อมต่อ กรุณาดูสถานะแจ้งใบเบิกใหม่ในเว็บ\n'+new URL('/portal',req.url).href}]}),signal:AbortSignal.timeout(8000)});if(!r.ok){const detail=await r.json().catch(()=>({}));return json({error:lineFailure(r.status,detail,[cfg.value.token,cfg.value.secret,cfg.value.target.id]),lineStatus:r.status},502);}cfg.value.lastTest=Date.now();await save(env,cfg.value,cfg.version);return json({ok:true,message:'LINE รับคำขอส่งแล้ว กรุณาตรวจข้อความในแชต'})}
return json({},404);
}catch(e){return json({error:String(e).includes('conflict')?'ข้อมูลเปลี่ยน กรุณาโหลดสถานะแล้วลองใหม่':'เชื่อม LINE ไม่สำเร็จ กรุณาลองใหม่'},500)}
}
