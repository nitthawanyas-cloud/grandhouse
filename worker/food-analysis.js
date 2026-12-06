import {receivedAfterLeftoverCount} from './leftover-transfer-balances.js';
export function foodAnalysis(state,from,to,branch='all'){
 const num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0, rows=[];
 for(const b of state.branches.filter(b=>branch==='all'||b.id===branch))for(const p of state.products.filter(p=>(p.excelSheet==='FOOD'||p.category==='อาหาร')&&state.foodAnalysisMenus?.[p.id]!==false)){
 let sent=0,sold=0,available=0,left=0,days=0,missing=0,mixed=0;
 for(let day=from;day<=to;day=new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10)){
 const prev=new Date(Date.parse(day+'T00:00:00Z')-86400000).toISOString().slice(0,10), records=state.dailyLeftovers?.[b.id]||{}, ending=records[day]?.items?.[p.id],opening=records[prev]?.items?.[p.id];
 const batches=state.orders.filter(o=>o.branch===b.id&&o.status!=='canceled'&&!o.hiddenFromSummary&&!o.deletedAt).flatMap(o=>(o.shipments||[]).filter(s=>s.date===day).flatMap(s=>s.items||[])).filter(i=>i.id===p.id);
 const shipped=batches.reduce((n,i)=>n+Number(i.qty||0),0);sent+=shipped;
 const transfers=(state.branchTransfers||[]).filter(t=>t.date===day&&(t.from===b.id||t.to===b.id)&&t.items.some(i=>i.id===p.id));
 const relevant=shipped>0||ending||opening?.qty>0||transfers.length;if(!relevant)continue;
 const production=state.dailyProduction?.[b.id]?.[day]?.[p.id];if(production?.status==='unknown'||production?.status==='known'&&(production.qty===null||production.qty>0)){mixed++;continue}
 if(!num(ending?.qty)||!num(opening?.qty)||ending.unit!==p.unit||opening.unit!==p.unit||batches.some(i=>i.unit!==p.unit)||transfers.some(t=>t.status!=='received')){missing++;continue}
 let incoming=0,outgoing=0;let bad=false;for(const t of transfers)for(const i of t.items.filter(i=>i.id===p.id)){if(i.unit!==p.unit){bad=true;continue}if(t.to===b.id)incoming+=i.receivedQty||0;else outgoing+=i.receivedQty||0}
 const openingQuantity=opening.qty-receivedAfterLeftoverCount(state,b.id,prev,p.id,opening);
 const endingQuantity=ending.qty-receivedAfterLeftoverCount(state,b.id,day,p.id,ending);
 const supply=openingQuantity+shipped+incoming-outgoing,estimate=supply-endingQuantity;if(bad||estimate<0||supply<0){missing++;continue}if(supply===0)continue;
 days++;available+=supply;sold+=estimate;left+=endingQuantity;
 }
 if(!sent&&!days&&!missing&&!mixed)continue;const rate=available>0?sold/available:null,complete=!missing&&!mixed;let advice='ข้อมูลยังไม่ครบ';if(complete&&days>=7&&rate!==null)advice=rate>=.9?'ขายดี · พิจารณาเพิ่มส่ง':rate>=.7?'คงยอดส่ง':rate>=.4?'ควรลดจำนวนส่ง':days>=14?'พิจารณาพักเมนู':'ลดส่งและติดตาม';else if(complete)advice='เก็บข้อมูลอย่างน้อย 7 วัน';
 rows.push({branch:b.id,id:p.id,name:p.name,unit:p.unit,sent,sold,available,left,days,missing,mixed,rate,advice,complete});
 }return rows;
}
