// Amounts are integer satang. Movements in this prototype stay in memory.
export const financeKinds={cash_receive:'รับเงินสดจากสาขา',cash_deposit:'นำเงินสดฝากธนาคาร',bank_receive:'ตรวจยอดเข้าบัญชี',cash_withdraw:'ถอนจากธนาคาร',cash_payout:'นำส่งเป็นเงินสด',bank_payout:'นำส่งจากบัญชี'};
export function financeSources(records){
 const latest=new Map();for(const r of records){const key=r.id+':'+r.date;const old=latest.get(key);if(!old||(r.version||0)>=(old.version||0))latest.set(key,r)}
 return [...latest.values()].filter(r=>r.status==='approved').map(r=>{const v=r.values||{},fee=v.lineManFee??Math.round((v.lineManSales||0)*322/1000);return {key:r.id+':'+r.date,branch:r.id,name:r.name,date:r.date,version:r.version||0,historical:r.source==='central-history'||r.values?.historical===true,cash:v.depositCash??((v.cashSales||0)-(v.expenses||0)),expenses:v.expenses||0,channels:{transfer:v.transferSales||0,split:v.splitSales||0,grab:(v.grabSales||0)-(v.grabFee||0),lineMan:(v.lineManSales||0)-fee},gross:(v.cashSales||0)+(v.transferSales||0)+(v.splitSales||0)+(v.grabSales||0)+(v.lineManSales||0)}});
}
export function financeBalance(sources,movements,branch=''){
 const rows=sources.filter(r=>!branch||r.branch===branch),keys=new Set(rows.map(r=>r.key));const ms=movements.filter(m=>keys.has(m.source));
 const sum=k=>ms.filter(m=>m.kind===k).reduce((a,m)=>a+m.amount,0);
 const cashExpected=rows.reduce((a,r)=>a+r.cash,0),bankExpected=rows.reduce((a,r)=>a+Object.values(r.channels).reduce((x,y)=>x+y,0),0);
 const cashReceived=sum('cash_receive'),bankReceived=sum('bank_receive'),deposited=sum('cash_deposit'),withdrawn=sum('cash_withdraw'),cashPaid=sum('cash_payout'),bankPaid=sum('bank_payout');
 return {cashExpected,bankExpected,cashReceived,bankReceived,deposited,withdrawn,cashPaid,bankPaid,cashPending:cashExpected-cashReceived,bankPending:bankExpected-bankReceived,cashHeld:cashReceived-deposited+withdrawn-cashPaid,bankHeld:bankReceived+deposited-withdrawn-bankPaid};
}
export function validateFinanceMovement(input,sources,movements,today){
 const source=sources.find(r=>r.key===input.source);if(!source)throw Error('ไม่พบยอดปิดวันที่อ้างอิง');
 if(!Object.hasOwn(financeKinds,input.kind))throw Error('ประเภทรายการไม่ถูกต้อง');
 if(!Number.isSafeInteger(input.amount)||input.amount<=0)throw Error('กรอกจำนวนเงินมากกว่า 0 และไม่เกิน 2 ทศนิยม');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(input.date)||!Number.isFinite(Date.parse(input.date))||new Date(input.date).toISOString().slice(0,10)!==input.date||input.date>today||input.date<source.date)throw Error('วันที่ทำรายการต้องไม่ก่อนวันของยอดและไม่เกินวันนี้');
 const own=movements.filter(m=>m.source===source.key),sum=k=>own.filter(m=>m.kind===k).reduce((a,m)=>a+m.amount,0),balance=financeBalance([source],movements);let max;
 if(input.kind==='cash_receive')max=source.cash-sum('cash_receive');
 if(input.kind==='bank_receive'){if(!Object.hasOwn(source.channels,input.channel))throw Error('เลือกช่องทางที่ตรวจยอด');max=source.channels[input.channel]-own.filter(m=>m.kind==='bank_receive'&&m.channel===input.channel).reduce((a,m)=>a+m.amount,0)}
 if(['cash_deposit','cash_payout'].includes(input.kind))max=balance.cashHeld;
 if(['cash_withdraw','bank_payout'].includes(input.kind))max=balance.bankHeld;
 if(input.amount>max)throw Error('จำนวนเงินเกินยอดคงเหลือของรายการอ้างอิงนี้');
 if(['cash_payout','bank_payout'].includes(input.kind)&&!String(input.party||'').trim())throw Error('ระบุผู้รับเงิน');
 return {...input,branch:source.branch,sourceVersion:source.version,party:String(input.party||'').trim().slice(0,160),note:String(input.note||'').trim().slice(0,500)};
}
export function financeAllocation(amount,percent){if(!Number.isSafeInteger(amount)||amount<0||!Number.isFinite(percent)||percent<0||percent>100)throw Error('ตรวจสอบยอดเงินและสัดส่วน');const main=Math.round(amount*percent/100);return {main,other:amount-main};}

export function financeRound(date){const day=Number(date.slice(-2));return day<=10?'1':day<=20?'11':'21'}
