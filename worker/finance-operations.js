const channels=new Set(['cash','transfer','split','grab','lineMan']);
const allowed=user=>['admin','manager'].includes(user.role)&&!user.centralEditsLocked;
const validDay=(date,today)=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date&&date<=today;
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9-]{12,100}$/.test(id);
const cents=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e12;
export const bangkokDay=timestamp=>new Date(timestamp).toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
export function manualAllocationsOn(ledger,date){return (ledger.allocations||[]).filter(a=>a.status==='active'&&a.origin==='manual'&&Number.isFinite(a.createdAt)&&bangkokDay(a.createdAt)===date)}
export function cancelFinanceMany(ledger,input,user,today){
 if(!allowed(user))throw Error('ไม่มีสิทธิ์ยกเลิกการจัดสรร');
 if(!validId(input.requestId))throw Error('รหัสรายการไม่ถูกต้อง');
 if((ledger.cancellationBatches||[]).some(b=>b.id===input.requestId))return ledger;
 if(!validDay(input.date,today)||!Array.isArray(input.ids)||!input.ids.length||input.ids.length>500||new Set(input.ids).size!==input.ids.length)throw Error('ตรวจวันที่และรายการที่ต้องการยกเลิก');
 const eligible=manualAllocationsOn(ledger,input.date),selected=input.ids.map(id=>eligible.find(a=>a.id===id));if(selected.some(a=>!a))throw Error('มีรายการเปลี่ยนแปลง กรุณาโหลดล่าสุดแล้วตรวจสอบก่อนยกเลิก');
 const reason=String(input.reason||'').trim();if(reason.length>500)throw Error('เหตุผลยาวเกิน 500 ตัวอักษร');
 const ids=new Set(input.ids),at=Date.now(),batch={id:input.requestId,date:input.date,ids:[...input.ids],count:ids.size,total:selected.reduce((sum,a)=>sum+a.total,0),at,actor:user.email||user.id,actorId:user.id};
 return {...ledger,allocations:ledger.allocations.map(a=>ids.has(a.id)?{...a,status:'cancelled',cancelledAt:at,cancelledBy:user.email||user.id,cancelReason:reason,cancelBatchId:input.requestId}:a),cancellationBatches:[...(ledger.cancellationBatches||[]),batch]};
}
export const cashDenominations=[100000,50000,10000,5000,2000,1000,500,200,100,50,25];
export function saveFinanceCashCheck(ledger,input,user,branches,today){
 if(!allowed(user))throw Error('ไม่มีสิทธิ์บันทึกการตรวจนับ');if(!validId(input.requestId)||!validDay(input.date,today))throw Error('ตรวจรหัสรายการและวันที่');
 const list=ledger.cashChecks||[],prior=input.checkId?list.find(c=>c.id===input.checkId):null;
 if(list.some(c=>(c.requestIds||[]).includes(input.requestId)))return ledger;
 if(input.checkId&&!prior)throw Error('ไม่พบรายการตรวจนับ');if(prior&&input.expectedUpdatedAt!==prior.updatedAt)throw Error('รายการตรวจนับเปลี่ยนจากอีกเครื่อง กรุณาโหลดล่าสุด');
 if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>100||new Set(input.rows.map(r=>r.branch)).size!==input.rows.length)throw Error('เลือกสาขาที่ตรวจนับ และไม่ซ้ำกัน');
 const rows=input.rows.map(r=>{const branch=branches.find(b=>b.id===r.branch);if(!branch||!cents(r.cash)||!cents(r.deposited)||r.deposited>r.cash)throw Error('กรอกเงินสดและเงินนำฝากให้ครบ ยอดฝากต้องไม่เกินเงินสด');for(const key of ['bank','split'])if(r[key]!==null&&!cents(r[key]))throw Error('เงินในบัญชีและ 60/40 ต้องเป็นจำนวนเงินหรือเว้นว่าง');return {branch:branch.id,branchName:branch.name,cash:r.cash,deposited:r.deposited,remaining:r.cash-r.deposited,bank:r.bank,split:r.split}});
 if(!input.counts||typeof input.counts!=='object'||Array.isArray(input.counts)||Object.keys(input.counts).some(key=>!cashDenominations.includes(Number(key))))throw Error('ตรวจชนิดธนบัตรและเหรียญ');
 const counts={};for(const denomination of cashDenominations){const count=input.counts[denomination];if(count===undefined||count===null)continue;if(!Number.isSafeInteger(count)||count<0||count>1000000)throw Error('จำนวนธนบัตรและเหรียญต้องเป็นจำนวนเต็มตั้งแต่ 0');counts[denomination]=count}if(!Object.keys(counts).length)throw Error('กรอกจำนวนธนบัตรหรือเหรียญ อย่างน้อยหนึ่งช่อง (ใส่ 0 ได้)');
 const extra=input.extraCash??0;if(!cents(extra))throw Error('ตรวจยอดเงินสดเพิ่มเติม');const expectedCash=rows.reduce((sum,r)=>sum+r.remaining,0),actualCash=Object.entries(counts).reduce((sum,[d,n])=>sum+Number(d)*n,extra);if(!cents(actualCash)||!cents(expectedCash))throw Error('ยอดตรวจนับสูงเกินขอบเขต');
 const updatedAt=new Date().toISOString(),note=String(input.note||'').trim();if(note.length>500)throw Error('หมายเหตุยาวเกินไป');
 const event={id:prior?.id||input.requestId,date:input.date,rows,counts,extraCash:extra,expectedCash,actualCash,difference:actualCash-expectedCash,note,actor:user.email||user.id,actorId:user.id,createdAt:prior?.createdAt||updatedAt,updatedAt,requestIds:[...(prior?.requestIds||[]),input.requestId],history:[...(prior?.history||[]),...(prior?[{at:updatedAt,actor:user.email||user.id,requestId:input.requestId,before:{date:prior.date,rows:prior.rows,counts:prior.counts,extraCash:prior.extraCash,expectedCash:prior.expectedCash,actualCash:prior.actualCash,difference:prior.difference,note:prior.note}}]:[])]};
 return {...ledger,cashChecks:prior?list.map(c=>c.id===prior.id?event:c):[...list,event]};
}

export function allocationScopeFunds(funds,input){const rows=input.action==='allocate-batch'?input.rows:[input];if(!Array.isArray(rows)||!rows.length)throw Error('เลือกรายการจัดสรร');let scope;for(const row of rows){if(!['cash','split'].includes(row.channel))throw Error('จัดสรรใหม่ได้เฉพาะเงินสดและ 60/40');if(!Array.isArray(row.lotIds)||!row.lotIds.length)throw Error('เลือกยอดต้นทาง');for(const id of row.lotIds){const lot=funds.find(l=>l.id===id);if(!lot||lot.channel!==row.channel||row.branch&&lot.branch!==row.branch)throw Error('ยอดต้นทางไม่ตรงกับสาขาหรือประเภทเงิน');const key=lot.month+'|'+lot.round;if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(lot.month)||!['1','11','21'].includes(lot.round)||scope&&scope!==key)throw Error('ต้องจัดสรรทีละเดือนและรอบ ห้ามรวมหลายรอบ');scope=key;}}return funds.filter(l=>l.month+'|'+l.round===scope);}
