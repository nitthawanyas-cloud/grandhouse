import {dailyCashBranches,dailyCashRows,drawDailyCashSummary} from './daily-cash-summary.js';
import {marketOrderDate,marketReportDate,marketReportMessages,marketReportRows,marketRemainingProducts} from './market-report.js';
import {shortOrderReference} from './order-reference.js';
import {cashImageModel} from './cash-report-image.js';
import {storeCashImage,storeDailyCashPng,validCashImage} from './cash-report-assets.js';
import {sealLineConfig,openLineConfig} from './line-security.js';
import {lineFailure} from './line-errors.js';
const PREFIX='line-new-order:',CASH_PREFIX='line-cash-close:',SHIP_PREFIX='line-branch-shipment:';
const prefixes={order:PREFIX,cash:CASH_PREFIX,shipment:SHIP_PREFIX};
const pelaBranchId='B08';
const retryWindow=23*60*60*1000;
function destination(cfg,type,job){
 if(type==='shipment')return cfg?.target?.type==='group'?cfg.target:null;
 if(type==='cash')return cfg?.cashBranchTargets?.[job?.branchId]||cfg?.cashTarget;
 return cfg?.target;
}
function deliveryHold(cfg,type,row,job,excludedOrders,now){
 if(job.status==='sent')return 'LINE รับคำขอส่งแล้ว';
 if(job.status==='skipped'||((type==='order'||type==='shipment')&&!job.changeNotice&&excludedOrders.has(job.orderId)))return 'งดส่ง · ใบเบิกย้อนหลังหรือยกเลิก';
 if(type==='cash'&&!job.finalOnly&&!row.id.startsWith(CASH_PREFIX+'monthly:'))return 'งดส่ง · รายงานยังไม่ผ่านการยืนยัน';
 if(job.status==='sending'&&job.leaseUntil>=now)return 'กำลังส่ง';
 if(type==='shipment'&&!job.imageUrls?.length)return 'งดส่ง · ไม่มีภาพสรุปยอดส่ง';
 const target=destination(cfg,type,job);
 if(!cfg?.token||!target)return 'ยังไม่ได้เชื่อมบัญชีหรือจับคู่ปลายทาง LINE';
 if((type==='order'&&cfg.orderAlertsEnabled===false)||
    (type==='cash'&&(cfg.cashAlertsEnabled!==true||target.type!=='group'||target.id===cfg.target?.id))){
  return 'ปิดการแจ้งเตือนในหมวดนี้';
 }
 if(target.id!==job.target?.id||target.type!==job.target?.type||job.botId!==cfg.bot?.userId)return 'บัญชี LINE หรือปลายทางเดิมเปลี่ยนแล้ว';
 if(job.attempts&&(!job.retryKey||now-(job.firstAttemptAt||job.createdAt)>=retryWindow))return 'พ้นช่วงลองส่งซ้ำอย่างปลอดภัย กรุณาตรวจข้อความในกลุ่ม LINE';
 return '';
}
async function excludedOrderIds(env){
 const doc=await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('main').first();
 return new Set((doc?JSON.parse(doc.body).orders||[]:[]).filter(o=>o.backdated||o.status==='canceled').map(o=>o.id));
}
async function connection(env){if(!env.GH_LINE_CONFIG_KEY||!env.DB)return null;const row=await env.DB.prepare('SELECT body,version FROM documents WHERE id=?').bind('line-connection-v1').first();if(!row)return null;const cfg=await openLineConfig(row.body,env.GH_LINE_CONFIG_KEY);const settings=await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('central-cash-settings:v1').first();cfg.cashBranchTargets=Object.fromEntries(Object.entries(settings?JSON.parse(settings.body).branches||{}:{}).filter(([,v])=>/^C[a-fA-F0-9]{32}$/.test(v.lineTarget||'')).map(([id,v])=>[id,{type:'group',id:v.lineTarget}]));return cfg}
async function writeJob(env,id,value,version){const body=await sealLineConfig(value,env.GH_LINE_CONFIG_KEY);return env.DB.prepare('UPDATE documents SET body=?,version=version+1 WHERE id=? AND version=?').bind(body,id,version).run()}
export async function queueNewOrderAlerts(old,next,env,origin,report,{requireImages=false}={}){
 const fresh=next.orders.filter(o=>!old.orders.some(p=>p.id===o.id)&&o.status!=='canceled'&&!o.backdated);
 if(!fresh.length)return 0;
 const cfg=await connection(env);
 if(!cfg?.token||!cfg.target||cfg.orderAlertsEnabled===false||requireImages&&cfg.target.type!=='group')return 0;
 let count=0;
 for(const order of fresh){
  const branch=next.branches.find(b=>b.id===order.branch)?.name||order.branch;
  const value={createdAt:Date.now(),orderId:order.id,target:cfg.target,botId:cfg.bot?.userId,status:'pending',
   attempts:0,retryKey:crypto.randomUUID(),text:[
    '📦 Grand House · มีใบเบิกใหม่','สาขา: '+branch,'ใบเบิก: '+shortOrderReference(order.id),
    'รับสินค้า: '+order.deliveryDate+(order.advance?' (สั่งล่วงหน้า)':''),
    'แหล่งเบิก: '+(order.source==='main-branch'?'คลังเดอะแกรนส์':'คลังกลาง'),
    'จำนวน: '+order.items.length+' รายการ',origin+'/portal',
   ].join('\n')};
  if(order.branch===pelaBranchId){
   const date=marketOrderDate(order),snapshot={products:next.products||[],orders:[order]};
   if(marketReportRows(snapshot,{date}).some(row=>row.remaining>0)){
    const title=order.advance||order.status==='scheduled'?'สั่งตลาดล่วงหน้า':'สั่งตลาด';
    try{
     value.marketMessages=marketReportMessages(snapshot,[date],origin,{
      title:title+' · '+branch+' · '+shortOrderReference(order.id),audience:'',
     });
    }catch{/* Preserve the order notification if the market list exceeds LINE limits. */}
   }
  }
  const images=report?.orderId===order.id?report.images:null;
  if(Array.isArray(images)&&images.length>0&&images.length<=20&&images.every(image=>validCashImage(image)&&image.length<=450000)){
   const existing=await env.DB.prepare('SELECT version FROM documents WHERE id=?').bind(PREFIX+order.id).first();
   if(existing)continue;
   try{
    const imageUrls=[];
    for(const image of images){
     const token=await storeCashImage(env.DB,image);
     imageUrls.push(origin+'/cash-report-images/'+token+'.jpg');
    }
    value.imageUrls=imageUrls;
    const requests=Math.ceil((imageUrls.length+(value.marketMessages?.length||0))/5);
    if(requests>1)value.extraRetryKeys=Array.from({length:requests-1},()=>crypto.randomUUID());
   }catch{/* An unavailable image must not prevent the order alert. */}
  }
  if(requireImages&&!value.imageUrls?.length)continue;
  const result=await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)')
   .bind(PREFIX+order.id,await sealLineConfig(value,env.GH_LINE_CONFIG_KEY)).run();
  count+=result.meta.changes;
 }
 return count;
}
export async function queueOrderChangeAlerts(old,next,env,origin,version,specialRequestImages){
 const previous=new Map(old.orders.map(order=>[order.id,order]));
 const knownRequests=new Set((old.specialRequests||[]).map(request=>request.id));
 const notices=[];
 const productById=new Map((next.products||[]).map(product=>[product.id,product]));
 const branchName=id=>next.branches.find(branch=>branch.id===id)?.name||id;
 const quantity=value=>Number(value).toLocaleString('th-TH',{maximumFractionDigits:6});
 for(const order of next.orders){
  const prior=previous.get(order.id);
  if(!prior||prior.status==='canceled'||order.backdated||prior.backdated||order.hiddenFromSummary)continue;
  const canceled=order.status==='canceled';
  const currentItems=new Set(order.items.map(item=>item.id));
  const removed=prior.items.filter(item=>canceled||!currentItems.has(item.id));
  if(!removed.length)continue;
  const rows=removed.map(item=>{
   const product=productById.get(item.id);
   const name=item.productName||product?.name||item.id,unit=item.productUnit||product?.unit||'';
   return [name,'—',quantity(item.qty),unit].filter(Boolean).join(' ');
  });
  const title=(canceled?'ยกเลิกใบเบิก':'ยกเลิกรายการในใบเบิก')+' · '+shortOrderReference(order.id);
  notices.push({key:'cancel:'+order.id+':'+version,orderId:order.id,title,
   header:'Grand House · '+title+'\nสาขา '+branchName(order.branch)+' · วันที่รับ '+marketOrderDate(order),rows});
 }
 for(const request of next.specialRequests||[]){
  if(knownRequests.has(request.id)||request.status!=='pending')continue;
  const title='ขอสินค้านอกแคตตาล็อก';
  notices.push({key:'special:'+request.id,orderId:request.id,title,special:true,
   header:'Grand House · '+title+'\nสาขา '+branchName(request.branch)+' · วันที่รับ '+request.date,
   rows:[[request.name,'—',quantity(request.qty),request.unit].join(' '),...(request.note?['หมายเหตุ: '+request.note]:[])]});
 }
 if(!notices.length)return 0;
 const cfg=await connection(env);
 if(!cfg?.token||!cfg.target||cfg.orderAlertsEnabled===false)return 0;
 let count=0;
 for(const notice of notices){
  const messages=[];
  let text=notice.header;
  for(const [index,row] of notice.rows.entries()){
   if(text.length+row.length>4700){
    if(messages.length===4){
     text+='\nอีก '+(notice.rows.length-index)+' รายการ · ดูในเว็บ';
     break;
    }
    messages.push({type:'text',text});
    text=notice.header+' (ต่อ)';
   }
   text+='\n'+row;
  }
  messages.push({type:'text',text:notice.special?text:text+'\n'+origin+'/portal'});
  const job={createdAt:Date.now(),orderId:notice.orderId,label:notice.title,changeNotice:true,target:cfg.target,
   botId:cfg.bot?.userId,status:'pending',attempts:0,retryKey:crypto.randomUUID(),messages,text:messages[0].text};
  const image=notice.special&&specialRequestImages&&Object.hasOwn(specialRequestImages,notice.orderId)?specialRequestImages[notice.orderId]:null;
  if(validCashImage(image)&&image.length<=450000){
   const existing=await env.DB.prepare('SELECT version FROM documents WHERE id=?').bind(PREFIX+notice.key).first();
   if(existing)continue;
   try{job.imageUrl=origin+'/cash-report-images/'+await storeCashImage(env.DB,image)+'.jpg'}catch{/* Keep the text alert if storing the picture fails. */}
  }
  const result=await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)')
   .bind(PREFIX+notice.key,await sealLineConfig(job,env.GH_LINE_CONFIG_KEY)).run();
  count+=result.meta.changes;
 }
 return count;
}

async function recentAlerts(env,prefix){if(!env.GH_LINE_CONFIG_KEY)return [];const result=await env.DB.prepare('SELECT id,body,version FROM documents WHERE id LIKE ? ORDER BY rowid DESC LIMIT 100').bind(prefix+'%').all();const rows=[];for(const row of result.results||[]){const job=await openLineConfig(row.body,env.GH_LINE_CONFIG_KEY);rows.push({row,job})}return rows.sort((a,b)=>b.job.createdAt-a.job.createdAt)}
export const recentOrderAlerts=env=>recentAlerts(env,PREFIX);
export const recentCashAlerts=env=>recentAlerts(env,CASH_PREFIX);
export const flushOrderAlerts=(env,fetcher=fetch,retryFailed=false)=>flushAlerts(env,fetcher,retryFailed,'order');
export const flushCashAlerts=(env,fetcher=fetch,retryFailed=false)=>flushAlerts(env,fetcher,retryFailed,'cash');

export async function queueCashAlert(env,branch,day,event,version,origin,reportImage,{resendId}={}){
 if(resendId&&!/^[a-zA-Z0-9_-]{8,80}$/.test(resendId))throw Error('รหัสส่งซ้ำไม่ถูกต้อง');
 if(event.status!=='approved'||!['approve','central-approve','central-approve-count','central-record'].includes(event.action))return 0;
 const cfg=await connection(env);
 const target=destination(cfg,'cash',{branchId:branch.id});
 if(!cfg?.token||target?.type!=='group'||cfg.cashAlertsEnabled!==true||target.id===cfg.target?.id)return 0;
 const id=CASH_PREFIX+day+':'+branch.id+':'+version+(resendId?':resend:'+resendId:'');
 if(await env.DB.prepare('SELECT version FROM documents WHERE id=?').bind(id).first())return 0;
 const job={createdAt:Date.now(),orderId:branch.name+' · '+day,branchId:branch.id,centralCount:event.source==='central-count',target,botId:cfg.bot?.userId,status:'pending',attempts:0,retryKey:crypto.randomUUID(),text:'',finalOnly:true};
 const model=cashImageModel(branch.name,day,event);
 const summary=['Grand House · รายงานปิดยอดประจำวัน','สาขา '+branch.name+' · '+day,model.status,
  'ยอดรวมก่อนหักค่าใช้จ่าย '+model.totalBeforeExpenses,
  ...model.rows.map(r=>r.label+' '+r.value),
  ...(model.expenses?['ค่าใช้จ่ายรวม '+model.expenses]:[]),
  'ยอดรวมสุทธิ '+model.net,...model.cashRows.map(r=>r.label+' '+r.value),
  'เงินสดนำส่ง '+model.remittance,'ผู้ส่ง: '+String(event.submittedBy||event.actor||'ไม่ระบุ'),
  'ผู้ยืนยัน'+(event.approvedByCentral?'แทนโดยเว็บกลาง':'')+': '+String(event.actor||'ไม่ระบุ'),
 ];
 const link=origin+'/cash-control';
 const detail=[];
 let remaining=4900-summary.join('\n').length-link.length-70;
 for(const row of model.expenseRows){
  const line=row.label+' '+row.value;
  if(line.length+1>remaining)break;
  detail.push(line);
  remaining-=line.length+1;
 }
 if(detail.length<model.expenseRows.length)detail.push('ค่าใช้จ่ายอีก '+(model.expenseRows.length-detail.length)+' รายการ · ดูในเว็บ');
 job.text=[...summary,...detail,link].join('\n');
 if(reportImage){
  const token=await storeCashImage(env.DB,reportImage).catch(()=>null);
  if(token){job.imageUrl=origin+'/cash-report-images/'+token+'.jpg';job.text='Grand House · '+branch.name+' · '+day+'\n'+'ยืนยันยอดแล้ว'+'\nผู้ส่ง: '+String(event.submittedBy||event.actor||'ไม่ระบุ')+'\n'+(event.approvedByCentral?'เว็บกลางยืนยันแทน: ':'ผู้ยืนยัน: ')+String(event.actor||'ไม่ระบุ')+'\nดูรายละเอียด '+origin+'/cash-control';}
 }
 if(event.source==='central-count'){const v=event.values,m=n=>((n||0)/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2});job.text=[event.corrected?'GRAND HOUSE | สรุปการเงิน (ยอดแก้ไข)':'GRAND HOUSE | สรุปการเงิน','ประจำวันที่: '+day,'สาขา: '+branch.name,'เงินสดที่ส่วนกลางได้รับ: '+m(v.counted)+' บาท','เงินทอนต้นวัน: '+m(v.float)+' บาท','ค่าใช้จ่าย: '+m(v.expenses)+' บาท','ยอดขายเงินสด: '+m(v.cashSales)+' บาท','ยอดขายเงินโอน: '+m(v.transferSales)+' บาท',...(v.grabSales||v.lineManSales?['ยอดขายผ่านแพลตฟอร์ม: '+m((v.grabSales||0)+(v.lineManSales||0))+' บาท','ค่าธรรมเนียมแพลตฟอร์ม: '+m(v.platformFees)+' บาท']:[]),'ยอดขายรวม: '+m(v.grossSales)+' บาท','เงินสดสุทธิสำหรับนำฝาก: '+m(v.depositCash)+' บาท','ผู้ตรวจนับ: '+String(event.countedBy||event.actor),'สถานะ: ส่วนกลางตรวจนับและยืนยันยอดเรียบร้อยแล้ว','ตรวจนับเฉพาะเงินที่ได้รับ ยังไม่ได้เทียบยอดขายกับ POS',link].join('\n')}
 const result=await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,await sealLineConfig(job,env.GH_LINE_CONFIG_KEY)).run();
 return result.meta.changes;
}
export async function centralCashLineStatus(env,day,branch,version){
 const cfg=await connection(env),target=destination(cfg,'cash',{branchId:branch});
 if(!cfg?.token||target?.type!=='group'||cfg.cashAlertsEnabled!==true||target.id===cfg.target?.id)return {status:'unavailable',error:!cfg?.token?'ยังไม่ได้เชื่อม LINE OA':!target?'ยังไม่กำหนดกลุ่มการเงิน':'ปิดแจ้งเตือนการเงิน หรือกลุ่มการเงินซ้ำกับกลุ่มใบเบิก'};
 const jobs=await recentAlerts(env,CASH_PREFIX+day+':'+branch+':'+version);
 const item=jobs.find(j=>j.row.id===CASH_PREFIX+day+':'+branch+':'+version||j.row.id.startsWith(CASH_PREFIX+day+':'+branch+':'+version+':'));
 return item?deliverySummary(cfg,'cash',item.row,item.job,new Set(),Date.now()):{status:'missing',error:'ยังไม่มีประวัติส่ง LINE สำหรับยอดนี้'};
}
export async function queueDailyCashSummary(env,branches,day,origin){
 const id=CASH_PREFIX+'daily:'+day,prefix='cash-close:'+day+':';
 const cfg=await connection(env);
 if(!cfg?.token||cfg.cashTarget?.type!=='group'||cfg.cashAlertsEnabled!==true||cfg.cashTarget.id===cfg.target?.id)return 0;
 if(await env.DB.prepare('SELECT version FROM documents WHERE id=?').bind(id).first())return 0;
 const {results}=await env.DB.prepare('SELECT id,body,version FROM documents WHERE id LIKE ?').bind(prefix+'%').all();
 const rows=dailyCashRows(dailyCashBranches(branches,day),results.map(r=>({id:r.id.slice(prefix.length),...JSON.parse(r.body).events.at(-1)})));
 if(!rows)return 0;
 const token=await storeDailyCashPng(env.DB,await drawDailyCashSummary(day,rows));
 const job={createdAt:Date.now(),orderId:'สรุปปิดยอดทุกสาขา · '+day,target:cfg.cashTarget,botId:cfg.bot?.userId,
  status:'pending',attempts:0,retryKey:crypto.randomUUID(),finalOnly:true,imageUrl:origin+'/cash-report-images/'+token+'.png'};
 const result=await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,await sealLineConfig(job,env.GH_LINE_CONFIG_KEY)).run();
 return result.meta.changes;
}
function deliverySummary(cfg,type,row,job,excludedOrders,now){
 const hold=deliveryHold(cfg,type,row,job,excludedOrders,now);
 const target=destination(cfg,type,job);
 const label=type==='cash'?job.orderId||'สรุปปิดยอดเดือน '+job.month:job.label||shortOrderReference(job.orderId);
 return {
  id:row.id,type,label,status:job.status,createdAt:job.createdAt,sentAt:job.sentAt||null,
  branch:type==='shipment'?job.branch:null,
  error:job.error||'',hold,
  canSend:!hold,
  target:target?.id&&target.id===job.target?.id?(target.type==='group'?'กลุ่ม LINE':'LINE ส่วนตัว')+' …'+target.id.slice(-6):null,
 };
}
async function readRequisitionState(env){
 const doc=await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('main').first();
 return doc?JSON.parse(doc.body):{orders:[],branches:[],products:[]};
}
const savedRequisitionImagesPrefix='line-requisition-images-saved:';

export async function setRequisitionImagesSaved(env,id,saved){
 const state=await readRequisitionState(env);
 const order=state.orders?.find(o=>o.id===id);
 if(!order||(saved&&skipRequisition(order)))return null;
 const key=savedRequisitionImagesPrefix+id;
 if(saved){
  await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)')
   .bind(key,JSON.stringify({savedAt:Date.now()})).run();
 }else{
  await env.DB.prepare('DELETE FROM documents WHERE id=?').bind(key).run();
 }
 const marker=await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind(key).first();
 return {orderId:id,imagesSavedAt:marker?JSON.parse(marker.body).savedAt:null};
}
function skipRequisition(order){
 return order.backdated||order.status==='canceled'||order.hiddenFromSummary||order.historyClearedAt;
}
function orderGroupHold(cfg){
 if(!cfg?.token||cfg.target?.type!=='group')return 'ยังไม่ได้จับคู่กลุ่ม LINE รับใบเบิก';
 if(cfg.orderAlertsEnabled===false)return 'ปิดการแจ้งเตือนใบเบิกใหม่อยู่';
 return '';
}
function requisitionDelivery(cfg,order,row,job,now){
 const skipped=skipRequisition(order);
 const summary=job&&deliverySummary(cfg,'order',row,job,new Set(),now);
 const status=job?.status==='sent'?'sent':skipped?'skipped':job?.status||'missing';
 const differentGroup=status==='sent'&&(job.target?.id!==cfg?.target?.id||job.target?.type!=='group');
 const hold=skipped&&status!=='sent'?'งดส่ง · ใบเบิกย้อนหลัง ยกเลิก หรือลบจากประวัติ':
  differentGroup?'LINE เคยรับคำขอส่งไปยังปลายทางอื่น':summary?.hold||orderGroupHold(cfg);
 return {
  orderId:order.id,reference:shortOrderReference(order.id),branch:order.branch,
  orderedAt:order.created||null,deliveryDate:marketOrderDate(order),status,hold,
  sentAt:summary?.sentAt||null,error:summary?.error||'',otherDestination:differentGroup,
  canSend:!hold&&!skipped&&status!=='sent',
 };
}
export async function requisitionLineStatus(env,date=marketReportDate()){
 if(!env.GH_LINE_CONFIG_KEY)throw Error('การเชื่อม LINE ยังไม่พร้อม');
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||
    !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('วันที่ส่งใบเบิกไม่ถูกต้อง');
 const [state,cfg]=await Promise.all([readRequisitionState(env),connection(env)]);
 const orders=(state.orders||[]).filter(order=>(order.created?marketReportDate(0,new Date(order.created)):marketOrderDate(order))===date)
  .sort((a,b)=>(b.created||0)-(a.created||0));
 const jobs=new Map(),savedImages=new Map();
 for(let offset=0;offset<orders.length;offset+=45){
  const ids=orders.slice(offset,offset+45).flatMap(order=>[PREFIX+order.id,savedRequisitionImagesPrefix+order.id]);
  const {results}=await env.DB.prepare('SELECT id,body,version FROM documents WHERE id IN ('+ids.map(()=>'?').join(',')+')').bind(...ids).all();
  await Promise.all(results.map(async row=>{
   if(row.id.startsWith(savedRequisitionImagesPrefix)){
    savedImages.set(row.id.slice(savedRequisitionImagesPrefix.length),JSON.parse(row.body).savedAt);
   }else{
    jobs.set(row.id,{row,job:await openLineConfig(row.body,env.GH_LINE_CONFIG_KEY)});
   }
  }));
 }
 const byBranch=new Map((state.branches||[]).filter(b=>b.active!==false).map(b=>[b.id,{id:b.id,name:b.name,orders:[]}]));
 const now=Date.now();
 for(const order of orders){
  const {row,job}=jobs.get(PREFIX+order.id)||{};
  if(!byBranch.has(order.branch)){
   const name=state.branches?.find(b=>b.id===order.branch)?.name||order.branch;
   byBranch.set(order.branch,{id:order.branch,name,orders:[]});
  }
  byBranch.get(order.branch).orders.push({...requisitionDelivery(cfg,order,row,job,now),imagesSavedAt:savedImages.get(order.id)||null});
 }
 return {date,group:cfg?.target?.type==='group'?'กลุ่ม LINE …'+cfg.target.id.slice(-6):null,hold:orderGroupHold(cfg),branches:[...byBranch.values()]};
}
async function requisitionImageRevision(order){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(order)));
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function requisitionImageSource(env,id){
 const state=await readRequisitionState(env);
 const order=state.orders?.find(o=>o.id===id);
 if(!order||skipRequisition(order))return null;
 const items=new Set(order.items.map(item=>item.id));
 return {order,revision:await requisitionImageRevision(order),
  branches:state.branches?.filter(b=>b.id===order.branch)||[],
  products:state.products?.filter(product=>items.has(product.id))||[]};
}
export class RequisitionNotificationError extends Error {}
export async function sendRequisitionNotification(env,id,{origin,report,revision},fetcher=fetch){
 const [state,cfg]=await Promise.all([readRequisitionState(env),connection(env)]);
 const order=state.orders?.find(o=>o.id===id);
 if(!order||skipRequisition(order))throw new RequisitionNotificationError('ใบเบิกนี้ไม่อยู่ในรายการที่ส่งแจ้งเตือนได้');
 const key=PREFIX+id;
 const row=await env.DB.prepare('SELECT id,body,version FROM documents WHERE id=?').bind(key).first();
 if(row){
  const delivery=requisitionDelivery(cfg,order,row,await openLineConfig(row.body,env.GH_LINE_CONFIG_KEY),Date.now());
  if(!delivery.canSend)return delivery;
 }
 const hold=orderGroupHold(cfg);
 if(hold)throw new RequisitionNotificationError(hold);
 if(!row){
  if(revision!==await requisitionImageRevision(order))throw new RequisitionNotificationError('ใบเบิกมีการแก้ไข กรุณาโหลดสถานะแล้วลองใหม่');
  await queueNewOrderAlerts({orders:[]},{...state,orders:[order]},env,origin,report,{requireImages:true});
 }
 const delivery=await confirmLineDelivery(env,key,fetcher,{requireOrderGroup:true});
 if(!delivery)throw new RequisitionNotificationError('สร้างภาพแจ้งเตือนใบเบิกไม่สำเร็จ กรุณาลองใหม่');
 return {...delivery,orderId:id};
}
export async function listLineDeliveries(env){
 const [cfg,excluded,...groups]=await Promise.all([
  connection(env),excludedOrderIds(env),...Object.values(prefixes).map(prefix=>recentAlerts(env,prefix)),
 ]);
 const now=Date.now();
 const deliveries=Object.keys(prefixes).flatMap((type,i)=>groups[i].map(({row,job})=>deliverySummary(cfg,type,row,job,excluded,now)));
 return deliveries.sort((a,b)=>b.createdAt-a.createdAt);
}
async function sendJob(env,cfg,row,job,fetcher){
 const now=Date.now();
 const claim={...job,status:'sending',leaseUntil:now+60000,attempts:(job.attempts||0)+1,
  firstAttemptAt:job.firstAttemptAt||(job.attempts?job.createdAt:now)};
 if((await writeJob(env,row.id,claim,row.version)).meta.changes!==1)return null;
 try{
  const images=job.imageUrls||(job.imageUrl?[job.imageUrl]:[]);
  const market=job.marketMessages||[];
  const messages=images.length
   ?[...market,...images.map(url=>({type:'image',originalContentUrl:url,previewImageUrl:url}))]
   :job.messages||(market.length===5?market:[...market,{type:'text',text:job.text}]);
  for(let offset=0;offset<messages.length;offset+=5){
   const retryKey=offset?job.extraRetryKeys[offset/5-1]:job.retryKey;
   const response=await fetcher('https://api.line.me/v2/bot/message/push',{
    method:'POST',
    headers:{authorization:'Bearer '+cfg.token,'content-type':'application/json','X-Line-Retry-Key':retryKey},
    body:JSON.stringify({to:job.target.id,messages:messages.slice(offset,offset+5)}),signal:AbortSignal.timeout(8000),
   });
   if(!response.ok&&!(response.status===409&&response.headers.get('x-line-accepted-request-id'))){
    claim.status='failed';
    claim.error=lineFailure(response.status,await response.json().catch(()=>({})),[cfg.token,cfg.secret,job.target.id]);
    break;
   }
  }
  if(claim.status==='sending'){
   claim.status='sent';claim.sentAt=Date.now();delete claim.error;
  }
 }catch{
  claim.status='failed';claim.error='เชื่อมต่อ LINE ไม่สำเร็จหรือหมดเวลา กรุณาตรวจสถานะก่อนลองส่งซ้ำ';
 }
 if((await writeJob(env,row.id,claim,row.version+1)).meta.changes!==1)return null;
 return claim;
}
export async function confirmLineDelivery(env,id,fetcher=fetch,{requireOrderGroup=false}={}){
 const type=Object.keys(prefixes).find(type=>id.startsWith(prefixes[type]));
 if(!type)return null;
 const row=await env.DB.prepare('SELECT id,body,version FROM documents WHERE id=?').bind(id).first();
 if(!row)return null;
 const [cfg,job,excluded]=await Promise.all([
  connection(env),openLineConfig(row.body,env.GH_LINE_CONFIG_KEY),type==='cash'?new Set():excludedOrderIds(env),
 ]);
 const current=deliverySummary(cfg,type,row,job,excluded,Date.now());
 if(!current.canSend)return current;
 if(requireOrderGroup&&orderGroupHold(cfg))return {...current,canSend:false,hold:orderGroupHold(cfg)};
 const aggregate=id.startsWith(CASH_PREFIX+'monthly:')||id.startsWith(CASH_PREFIX+'daily:');
 if(type==='cash'&&!aggregate){
  const [,day,branch,version]=id.split(':');
  const close=await env.DB.prepare('SELECT body,version FROM documents WHERE id=?').bind('cash-close:'+day+':'+branch).first();
  if(!close||job.centralCount&&JSON.parse(close.body||'{}').events?.at(-1)?.status!=='approved'||(close.body?JSON.parse(close.body).central?.confirmedVersion||close.version:close.version)!==Number(version))return {...current,canSend:false,hold:'รายงานนี้มีการแก้ไขแล้ว กรุณาตรวจยอดล่าสุด'};
 }
 const result=await sendJob(env,cfg,row,job,fetcher);
 if(result)return deliverySummary(cfg,type,row,result,excluded,Date.now());
 const latest=await env.DB.prepare('SELECT id,body,version FROM documents WHERE id=?').bind(id).first();
 if(!latest)return null;
 return deliverySummary(cfg,type,latest,await openLineConfig(latest.body,env.GH_LINE_CONFIG_KEY),excluded,Date.now());
}
async function flushAlerts(env,fetcher,retryFailed,type){
 const cfg=await connection(env);
 const result={sent:0,failed:0};
 if(!cfg?.token||
    (type==='order'&&(!cfg.target||cfg.orderAlertsEnabled===false))||
    (type==='cash'&&(!cfg.cashTarget&&!Object.keys(cfg.cashBranchTargets||{}).length||cfg.cashAlertsEnabled!==true))||
    (type==='shipment'&&cfg.target?.type!=='group'))return result;
 const rows=await recentAlerts(env,prefixes[type]);
 if(!rows.length)return result;
 const excluded=type==='cash'?new Set():await excludedOrderIds(env);
 const now=Date.now(),limit=type==='shipment'?10:5;
 let attempted=0;
 for(const {row,job} of rows.reverse()){
  if(['sent','skipped'].includes(job.status)||(!retryFailed&&job.status==='failed'))continue;
  if((type==='cash'&&!job.finalOnly&&!row.id.startsWith(CASH_PREFIX+'monthly:'))||!job.changeNotice&&excluded.has(job.orderId)){
   const skipped={...job,status:'skipped'};delete skipped.error;
   if(job.status!=='sending'||job.leaseUntil<now)await writeJob(env,row.id,skipped,row.version);
   continue;
  }
  if(type==='cash'&&job.centralCount){
   const [,day,branch,version]=row.id.split(':');
   const close=await env.DB.prepare('SELECT body,version FROM documents WHERE id=?').bind('cash-close:'+day+':'+branch).first();
   const body=close?JSON.parse(close.body):{};
   if(!close||body.events?.at(-1)?.status!=='approved'||(body.central?.confirmedVersion||close.version)!==Number(version))continue;
  }
  if(deliveryHold(cfg,type,row,job,excluded,now))continue;
  if(attempted>=limit)break;
  const sent=await sendJob(env,cfg,row,job,fetcher);
  if(sent){attempted++;result[sent.status]++;}
 }
 return result;
}
export async function queueBranchShipments(old,next,env,origin,reports=[]){
 const cfg=await connection(env),target=cfg?.target;
 if(!cfg?.token||target?.type!=='group')return 0;
 let count=0;
 for(const order of next.orders){
  if(order.backdated||order.status==='canceled')continue;
  const prior=old.orders.find(o=>o.id===order.id);
  for(const batch of order.shipments||[]){
   if(prior?.shipments?.some(b=>b.id===batch.id)||!batch.items?.length)continue;
   const id=SHIP_PREFIX+order.id+':'+batch.id;
   if(await env.DB.prepare('SELECT version FROM documents WHERE id=?').bind(id).first())continue;
   const images=Array.isArray(reports)?reports.find(r=>r?.orderId===order.id&&r.batchId===batch.id)?.images:null;
   const job={createdAt:Date.now(),orderId:order.id,branch:order.branch,target,botId:cfg.bot?.userId,status:'pending',attempts:0,retryKey:crypto.randomUUID()};
   if(Array.isArray(images)&&images.length>0&&images.length<=20&&images.every(image=>validCashImage(image)&&image.length<=450000)){
    job.imageUrls=[];
    for(const image of images){
     job.imageUrls.push(origin+'/cash-report-images/'+await storeCashImage(env.DB,image)+'.jpg');
    }
    job.extraRetryKeys=Array.from({length:Math.ceil(images.length/5)-1},()=>crypto.randomUUID());
   }
   const r=await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,await sealLineConfig(job,env.GH_LINE_CONFIG_KEY)).run();
   count+=r.meta.changes;
  }
 }
 return count;
}
export const flushBranchShipments=(env,fetcher=fetch)=>flushAlerts(env,fetcher,true,'shipment');
export async function sendMonthlyCashReport(env,month,snapshot,images,origin,fetcher=fetch){
 const cfg=await connection(env);if(!cfg?.token||cfg.cashTarget?.type!=='group'||cfg.cashAlertsEnabled!==true||cfg.cashTarget.id===cfg.target?.id)throw Error('กรุณาจับคู่และเปิด LINE กลุ่มรายงานปิดยอดก่อน');
 if(!Array.isArray(images)||images.length<1||images.length>5||!images.every(validCashImage))throw Error('ภาพสรุปรายเดือนไม่ถูกต้อง');
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('image:'+snapshot))),b=>b.toString(16).padStart(2,'0')).join('');
 const id=CASH_PREFIX+'monthly:'+month+':'+digest;const old=await env.DB.prepare('SELECT body,version FROM documents WHERE id=?').bind(id).first();
 if(old){const job=await openLineConfig(old.body,env.GH_LINE_CONFIG_KEY);return {status:job.status,duplicate:true,error:job.error||null}}
 const imageUrls=[];
 for(const image of images)imageUrls.push(origin+'/cash-report-images/'+await storeCashImage(env.DB,image)+'.jpg');
 const job={createdAt:Date.now(),month,target:cfg.cashTarget,botId:cfg.bot?.userId,status:'pending',attempts:0,retryKey:crypto.randomUUID(),imageUrls};
 await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,await sealLineConfig(job,env.GH_LINE_CONFIG_KEY)).run();
 const result=await confirmLineDelivery(env,id,fetcher);return {status:result?.status||'pending',error:result?.error||null};
}

export async function sendMarketLineReport(env,{range,date,origin,scheduled=false,preview=false},fetcher=fetch){
 const cfg=await connection(env);
 if(!cfg?.token||cfg.target?.type!=='group')throw Error('กรุณาจับคู่กลุ่ม LINE ใบเบิกใหม่ก่อน');
 const today=marketReportDate();
 const dates=range==='both'?[today,marketReportDate(1)]:[date];
 if(dates.some(day=>typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||
    !Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day))throw Error('วันที่ต้องการรับไม่ถูกต้อง');
 const current=await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('main').first();
 if(!current)throw Error('ยังไม่พบข้อมูลใบเบิก');
 const state=JSON.parse(current.body);
 const reportState=scheduled?{...state,orders:state.orders.filter(order=>order.branch!==pelaBranchId)}:state;
 const messages=marketReportMessages(reportState,dates,origin,scheduled?{audience:'ทุกสาขา ยกเว้นเพลา'}:undefined);
 if(preview)return {
  status:'ready',dates,parts:messages.length,target:'กลุ่มใบเบิกใหม่ …'+cfg.target.id.slice(-6),
  reports:dates.map(date=>({date,items:marketRemainingProducts(reportState,date)})),
 };
 const bytes=new TextEncoder().encode(JSON.stringify([cfg.target.id,dates,messages]));
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const id='line-market-report:'+(scheduled?'daily:'+today:'manual:'+digest);
 const job={createdAt:Date.now(),target:cfg.target,botId:cfg.bot?.userId,status:'pending',attempts:0,retryKey:crypto.randomUUID(),messages};
 const inserted=await env.DB.prepare('INSERT OR IGNORE INTO documents(id,body,version) VALUES(?,?,1)').bind(id,await sealLineConfig(job,env.GH_LINE_CONFIG_KEY)).run();
 const row=await env.DB.prepare('SELECT id,body,version FROM documents WHERE id=?').bind(id).first();
 if(!row)throw Error('เตรียมรายงานไม่สำเร็จ');
 const saved=await openLineConfig(row.body,env.GH_LINE_CONFIG_KEY);
 const hold=deliveryHold(cfg,'market',row,saved,new Set(),Date.now());
 if(hold)return {status:saved.status,duplicate:!inserted.meta.changes,error:saved.status==='sent'?null:hold};
 const result=await sendJob(env,cfg,row,saved,fetcher);
 return {status:result?.status||'pending',duplicate:false,error:result?.error||null};
}
