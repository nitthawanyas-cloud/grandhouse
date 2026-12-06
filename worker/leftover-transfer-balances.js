// A count submitted before a linked same-day transfer still includes those goods.
export function receivedAfterLeftoverCount(state,branch,date,id,count){
 let transferred=0;
 for(const t of state.branchTransfers||[]){
  if(t.status!=='received'||t.from!==branch||t.date!==date||t.leftoverReportDate!==date||t.created<(count.updatedAt||0))continue;
  for(const item of t.items){
   if(item.id===id&&item.leftoverKind==='central'&&item.unit===count.unit)transferred+=item.receivedQty||0;
  }
 }
 return Math.min(count.qty,transferred);
}

// A dispatch removes the quantity physically sent from the source report.
// The original count and the destination's separately confirmed quantity remain available.
export function leftoverDispatches(state,branch,date){
 const branches=(state.branchTransfers||[]).filter(t=>t.from===branch&&t.leftoverReportDate===date&&['sent','received'].includes(t.status));
 const office=(state.officeReturns||[]).filter(t=>t.from===branch&&t.leftoverReportDate===date&&['sent','received'].includes(t.status));
 return [...branches,...office.map(t=>({...t,to:null}))];
}
export function leftoverMovementKey(kind,id){
 return JSON.stringify([kind,id]);
}
export function leftoverDispatchIndex(state,branch,date){
 const index=new Map();
 for(const dispatch of leftoverDispatches(state,branch,date)){
  for(const item of dispatch.items){
   const key=leftoverMovementKey(item.leftoverKind,item.id);
   const line=index.get(key)||{sent:0,events:[]};
   line.sent=Number((line.sent+item.qty).toPrecision(14));
   line.events.push({to:dispatch.to,date:dispatch.date,status:dispatch.status,
    qty:item.qty,receivedQty:item.receivedQty,unit:item.unit});
   index.set(key,line);
  }
 }
 return index;
}
