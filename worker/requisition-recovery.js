// Local outbox contains only one requisition per key, never a full database copy.
function requisitionIdentity(order){
 const items=(order.items||[]).map(i=>[i.id,Number(i.qty),i.productUnit??null,i.stockFactor??null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
 return JSON.stringify([order.id,order.branch,order.deliveryDate,order.deliverySlot||'any',!!order.advance,!!order.backdated,!!order.historicalFulfilled,order.source||'central',order.note||'',items]);
}
export function sameRequisitionSubmission(local,remote){
 return !!local&&!!remote&&requisitionIdentity(local)===requisitionIdentity(remote);
}
export function acknowledgedRequisition(order,remote){
 return sameRequisitionSubmission(order,remote)&&remote.status!=='canceled'&&!remote.hiddenFromSummary&&!remote.deletedAt;
}
export function storeRequisitionOutbox(storage,prefix,order){
 const key=prefix+order.id,body=JSON.stringify({order,at:Date.now()});
 const existing=storage.getItem(key);
 if(existing&&!sameRequisitionSubmission(JSON.parse(existing).order,order))throw Error('Requisition ID already has a different local payload');
 if(!existing)storage.setItem(key,body);
 const read=JSON.parse(storage.getItem(key)||'null');
 if(!sameRequisitionSubmission(read?.order,order))throw Error('Local requisition backup could not be verified');
}
export function readRequisitionOutbox(storage,prefix){
 const rows=[];
 for(let n=0;n<storage.length;n++){
  const key=storage.key(n);if(!key?.startsWith(prefix))continue;
  const value=JSON.parse(storage.getItem(key)||'null');
  if(!value?.order?.id||key!==prefix+value.order.id||!Array.isArray(value.order.items))throw Error('Local requisition backup is invalid');
  rows.push(value.order);
 }
 return rows;
}
export function settleRequisitionOutbox(storage,prefix,canonical){
 const saved=new Map((canonical.orders||[]).map(o=>[o.id,o]));
 for(const order of readRequisitionOutbox(storage,prefix)){
  if(acknowledgedRequisition(order,saved.get(order.id)))storage.removeItem(prefix+order.id);
 }
}
export function reconcileAcceptedNewRequisitions(base,local,remote){
 if(!base||!Array.isArray(base.orders)||!Array.isArray(local.orders)||!Array.isArray(remote.orders))return local;
 const existing=new Set(base.orders.map(o=>o.id)),saved=new Map(remote.orders.map(o=>[o.id,o]));
 // A response may have been lost after the server set created/logs. Use server record
 // only for a new local ID with the same request, never overwrite a conflicting edit.
 return {...local,orders:local.orders.map(o=>!existing.has(o.id)&&acknowledgedRequisition(o,saved.get(o.id))?structuredClone(saved.get(o.id)):o)};
}
export function lookupRequisition(orders,query,shortReference){
 const q=String(query||'').trim().toUpperCase();if(!q)return [];
 return orders.filter(o=>String(o.id).toUpperCase()===q||shortReference(o.id).toUpperCase()===q);
}
