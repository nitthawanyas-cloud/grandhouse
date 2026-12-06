import seed from './finance-import.json' with {type:'json'};
export function initialFinanceLedger(branches){return {importId:seed.importId,filename:seed.filename,lots:seed.lots.map(l=>({...l,branch:branches.find(b=>b.name.trim()===l.branchName)?.id||l.branchName})),allocations:seed.allocations.map(a=>({...a,uses:a.uses.map(u=>({...u})),recipients:a.recipients.map(r=>({...r}))})),unassigned:seed.unassigned,warnings:seed.warnings};}
export const financeScope=l=>[l.month,l.round,l.branch,l.channel].join(':');
export function financeFunds(ledger,records){
 const imported=new Set(ledger.lots.map(financeScope)),live=new Map();
 for(const r of records){if(r.status!=='approved')continue;const v=r.values||{},month=r.date.slice(0,7),day=Number(r.date.slice(-2)),round=day<=10?'1':day<=20?'11':'21';
 for(const [channel,amount] of Object.entries({cash:v.depositCash??((v.cashSales||0)-(v.expenses||0)),transfer:v.transferSales||0,split:v.splitSales||0,grab:(v.grabSales||0)-(v.grabFee||0),lineMan:(v.lineManSales||0)-(v.lineManFee??Math.round((v.lineManSales||0)*322/1000))})){
  const l={month,round,branch:r.id,branchName:r.name,channel},key=financeScope(l);if(imported.has(key))continue;
  const item=live.get(key)||{...l,id:'close:'+key,amount:0,source:'close',reference:'ยอดปิดวันยืนยันแล้ว'};item.amount+=amount;live.set(key,item);
 }}
 const lots=[...ledger.lots,...live.values()].filter(l=>l.amount!==0);const known=new Set(lots.map(l=>l.id));for(const a of ledger.allocations.filter(a=>a.status==='active'))for(const u of a.uses){if(!known.has(u.lotId)&&u.source){lots.push({...u.source,amount:0,reference:'ยอดต้นทางถูกแก้ไข / รอตรวจส่วนต่าง'});known.add(u.lotId)}}return lots.map(l=>{const used=ledger.allocations.filter(a=>a.status==='active').flatMap(a=>a.uses).filter(u=>u.lotId===l.id).reduce((a,u)=>a+u.amount,0);return {...l,allocated:used,remaining:l.amount-used}});
}
export function allocateFinance(ledger,funds,input,user,today){
 if(!['admin','manager'].includes(user.role)||user.centralEditsLocked)throw Error('ไม่มีสิทธิ์จัดสรรเงิน');
 if(typeof input.requestId!=='string'||!/^[a-zA-Z0-9-]{12,100}$/.test(input.requestId))throw Error('รหัสรายการไม่ถูกต้อง');
 if(ledger.allocations.some(a=>a.id===input.requestId))return ledger;
 if(!Number.isSafeInteger(input.amount)||input.amount<=0)throw Error('กรอกจำนวนเงินมากกว่า 0 ไม่เกินสองทศนิยม');
 if(!Array.isArray(input.lotIds)||!input.lotIds.length||new Set(input.lotIds).size!==input.lotIds.length)throw Error('เลือกยอดต้นทาง');
 const selected=input.lotIds.map(id=>funds.find(l=>l.id===id));if(selected.some(l=>!l))throw Error('ไม่พบยอดต้นทาง กรุณาโหลดล่าสุด');
 if(input.channel&&(!['cash','transfer','split','grab','lineMan'].includes(input.channel)||selected.some(l=>l.channel!==input.channel)))throw Error('ประเภทเงินของยอดต้นทางไม่ตรงกัน');
 const available=(input.channel?funds.filter(l=>l.channel===input.channel&&(!input.branch||l.branch===input.branch)):funds).reduce((a,l)=>a+l.remaining,0),selectedAvailable=selected.reduce((a,l)=>a+Math.max(0,l.remaining),0);
 if(input.amount>available||input.amount>selectedAvailable)throw Error('จำนวนเงินเกินยอดคงเหลือพร้อมจัดสรร');
 if(!Number.isFinite(input.percent)||input.percent<0||input.percent>100)throw Error('สัดส่วนต้องอยู่ระหว่าง 0–100');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(input.date)||!Number.isFinite(Date.parse(input.date))||new Date(input.date).toISOString().slice(0,10)!==input.date||input.date>today)throw Error('วันที่ไม่ถูกต้อง');
 const names=[input.recipientA,input.recipientB].map(n=>String(n||'').trim());if(names.some(n=>!n||n.length>160))throw Error('ระบุชื่อผู้รับทั้งสองส่วน');
 let left=input.amount;const uses=[];for(const l of selected.sort((a,b)=>a.month.localeCompare(b.month)||Number(a.round)-Number(b.round)||a.id.localeCompare(b.id))){const amount=Math.min(left,Math.max(0,l.remaining));if(amount){uses.push({lotId:l.id,amount,sourceAmount:l.amount,source:{...l}});left-=amount}if(!left)break}
 const main=Math.round(input.amount*input.percent/100),entry={id:input.requestId,date:input.date,createdAt:Date.now(),actor:user.email||user.id,actorId:user.id,origin:'manual',label:'จัดสรรเงิน',status:'active',total:input.amount,uses,recipients:[{name:names[0],amount:main},{name:names[1],amount:input.amount-main}],note:String(input.note||'').trim().slice(0,500)};
 return {...ledger,allocations:[...ledger.allocations,entry]};
}
export function cancelFinance(ledger,input,user){if(!['admin','manager'].includes(user.role)||user.centralEditsLocked)throw Error('ไม่มีสิทธิ์แก้ไข');const reason=String(input.reason||'').trim();if(reason.length>500)throw Error('เหตุผลยาวเกิน 500 ตัวอักษร');const entry=ledger.allocations.find(a=>a.id===input.id);if(!entry||entry.status!=='active')throw Error('รายการถูกยกเลิกแล้วหรือไม่พบ');return {...ledger,allocations:ledger.allocations.map(a=>a.id===input.id?{...a,status:'cancelled',cancelledAt:Date.now(),cancelledBy:user.email||user.id,cancelReason:reason}:a)}}
export function allocateFinanceBatch(ledger,funds,input,user,today){
 if(typeof input.requestId!=='string'||!/^[a-zA-Z0-9-]{12,100}$/.test(input.requestId))throw Error('รหัสรายการไม่ถูกต้อง');
 if(ledger.allocations.some(a=>a.batchId===input.requestId))return ledger;
 if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>100||new Set(input.rows.map(r=>r.branch+':'+(r.channel||'legacy'))).size!==input.rows.length)throw Error('เลือกอย่างน้อยหนึ่งแถว โดยสาขาและประเภทเงินต้องไม่ซ้ำกัน');
 let next=ledger;let available=funds.map(l=>({...l}));
 for(const [i,row] of input.rows.entries()){
  if(!Array.isArray(row.lotIds)||row.lotIds.some(id=>available.find(l=>l.id===id)?.branch!==row.branch))throw Error('ยอดต้นทางไม่ตรงกับสาขา');
  next=allocateFinance(next,available,{...row,date:input.date,recipientA:input.recipientA,recipientB:input.recipientB,note:input.note,requestId:input.requestId+'-'+i},user,today);
  const entry=next.allocations.at(-1);entry.batchId=input.requestId;entry.branch=row.branch;if(row.channel)entry.channel=row.channel;
  available=available.map(l=>{const used=entry.uses.filter(u=>u.lotId===l.id).reduce((n,u)=>n+u.amount,0);return {...l,remaining:l.remaining-used,allocated:l.allocated+used}});
 }
 return next;
}
