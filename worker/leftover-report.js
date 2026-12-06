const priced=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
export function centralLeftoverRows(state,day,branch='all'){
 const rows=[];for(const [bid,days] of Object.entries(state.dailyLeftovers||{})){if(branch!=='all'&&bid!==branch)continue;for(const [id,item] of Object.entries(days[day]?.items||{})){const p=state.products.find(p=>p.id===id),production=state.dailyProduction?.[bid]?.[day]?.[id];const row={branch:bid,id,name:item.name||p?.name||id,unit:item.unit||p?.unit||'',qty:item.qty,unitCost:null,amount:null,basis:'',reason:'',kind:'central'};
 if(item.custom){row.reason='รายการเพิ่มเติม · ยังไม่มีต้นทุนอ้างอิง';rows.push(row);continue}
 if(!priced(row.qty)){row.qty=null;row.reason='ยังไม่ทราบจำนวน';rows.push(row);continue}
 if(production?.status==='unknown'||production?.status==='known'&&(production.qty===null||production.qty>0)){row.reason='สาขาทำเพิ่ม แยกจำนวนของเหลือจากคลังกลางไม่ได้';rows.push(row);continue}
 const deliveries=[...state.orders.filter(o=>o.branch===bid&&o.status!=='canceled'&&!o.hiddenFromSummary).flatMap(o=>(o.shipments||[]).filter(b=>b.date<=day).flatMap(b=>(b.items||[]).filter(i=>i.id===id&&i.qty>0).map(i=>({...i,date:b.date,source:b.originalSource||o.source||'central'})))),...(state.branchTransfers||[]).filter(t=>t.to===bid&&t.status==='received'&&t.date<=day).flatMap(t=>t.items.filter(i=>i.id===id&&i.receivedQty>0).map(i=>({...i,qty:i.receivedQty,unitCost:priced(i.unitCost)?i.unitCost*.8:null,date:t.date,source:'central'})))];
 if(deliveries.some(i=>i.source==='main-branch')){row.reason='มีการรับจากคลังเดอะแกรนส์ ไม่รวมต้นทุนของเหลือที่แยกแหล่งไม่ได้';rows.push(row);continue}
 const latest=deliveries.map(i=>i.date).sort().at(-1),batch=deliveries.filter(i=>i.date===latest);
 if(batch.length){if(batch.every(i=>priced(i.unitCost)&&i.unit===row.unit)){const qty=batch.reduce((n,i)=>n+i.qty,0);row.unitCost=batch.reduce((n,i)=>n+i.qty*i.unitCost,0)/qty;row.basis='อ้างอิงรอบส่งล่าสุด '+latest}else row.reason='รอบส่งล่าสุดไม่มีต้นทุนครบหรือหน่วยไม่ตรง'}
 else if(p&&p.unit===row.unit&&priced(p.cost)){row.unitCost=p.cost;row.basis='อ้างอิงราคาปัจจุบัน (ไม่มีรอบส่ง)'}else row.reason='ยังไม่มีต้นทุนอ้างอิงหรือหน่วยไม่ตรง';
 if(row.unitCost!==null)row.amount=row.qty*row.unitCost;rows.push(row)
 }}
 for(const [bid,days] of Object.entries(state.branchMade||{})){if(branch!=='all'&&bid!==branch)continue;for(const item of days[day]||[])rows.push({branch:bid,id:item.id,name:item.name,unit:item.unit,qty:item.left,unitCost:null,amount:null,basis:'',reason:'เมนูสาขาทำเอง · ไม่รวมต้นทุน',kind:'local',made:item.made})}
 return rows;
}
export function leftoverReportTotals(rows){return {items:rows.filter(r=>r.qty>0).length,value:rows.reduce((n,r)=>n+(r.kind==='central'&&r.amount!==null?r.amount:0),0),unknown:rows.filter(r=>r.kind==='central'&&r.qty>0&&r.amount===null).length,local:rows.filter(r=>r.kind==='local').length}}
