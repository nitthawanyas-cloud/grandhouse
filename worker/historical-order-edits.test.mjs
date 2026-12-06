import test from 'node:test';import assert from 'node:assert/strict';import {editHistoricalOrder,editCentralRequisition} from './historical-order-edits.js';import {applyState,visibleState} from './policy.js';import {inventoryBalance,reconcileInventory} from './inventory.js';
const admin={id:'OWNER',role:'admin',email:'owner'};
function fixture(){const items=[{id:'P',productName:'ข้าว',productUnit:'ถุง',department:'ห้องอาหาร',qty:4,packed:4,shipped:4,received:4}];return {products:[{id:'P',name:'ข้าว',unit:'ถุง',category:'อาหาร',department:'ห้องอาหาร',cost:9,active:true},{id:'Q',name:'น้ำ',unit:'ถุง',category:'อาหาร',department:'ห้องอาหาร',cost:2,active:true}],branches:[{id:'B',active:true}],orders:[{id:'OLD',branch:'B',source:'central',backdated:true,historicalFulfilled:true,status:'done',created:Date.parse('2026-11-16T06:00:00Z'),deliveryDate:'2026-11-04',note:'old',items,shipments:[{id:'SHIP',date:'2026-11-04',items:[{id:'P',name:'ข้าว',unit:'ถุง',qty:4,source:'central',unitCost:3,costBasis:'historical-reference'}]}],logs:[]}],staff:[],inventory:{version:'v1',items:[{id:'S',name:'ข้าว',unit:'ถุง',opening:10,cost:9,target:0}],links:{P:'S'},movements:[]}}}
const input=s=>({id:'OLD',expected:structuredClone(s.orders[0]),date:'2026-11-05',note:'corrected',items:[{id:'P',qty:7},{id:'Q',qty:2}]});
test('historical correction updates totals and audit while preserving original unit costs and stock',()=>{const old=fixture(),edited=editHistoricalOrder(old,input(old),admin),next=applyState(old,edited,admin);assert.equal(next.orders[0].items[0].shipped,7);assert.equal(next.orders[0].shipments[0].items[0].qty,7);assert.equal(next.orders[0].shipments[0].items[0].unitCost,3);assert.equal(next.orders[0].shipments[0].items[1].unitCost,2);assert.equal(next.orders[0].shipments[0].date,'2026-11-05');assert.equal(next.orders[0].logs.at(-1).beforeItems[0].qty,4);assert.equal(next.orders[0].logs.at(-1).actor,'OWNER');assert.equal(inventoryBalance(next.inventory,'S'),10);assert.deepEqual(next.inventory.movements,[]);const replay=structuredClone(next);reconcileInventory(next,replay);assert.deepEqual(replay.inventory.movements,[])});
test('historical item removal preserves at least one item and recalculates the completed shipment',()=>{const old=fixture(),i=input(old);i.items=[{id:'Q',qty:1}];const next=applyState(old,editHistoricalOrder(old,i,admin),admin);assert.deepEqual(next.orders[0].items.map(x=>x.id),['Q']);assert.deepEqual(next.orders[0].shipments[0].items.map(x=>x.id),['Q']);assert.equal(inventoryBalance(next.inventory,'S'),10)});
test('branch, locked central and stale forms cannot alter history',()=>{const s=fixture();for(const user of [{role:'branch',id:'B'}, {...admin,centralEditsLocked:true}])assert.throws(()=>editHistoricalOrder(s,input(s),user),/เฉพาะเว็บกลาง/);const i=input(s);s.orders[0].note='changed';assert.throws(()=>editHistoricalOrder(s,i,admin),/อีกเครื่อง/)});
test('actual stock shipments stay protected and cannot use retrospective editing',()=>{const s=fixture();s.orders[0].backdated=false;assert.throws(()=>editHistoricalOrder(s,input(s),admin),/เฉพาะใบเบิกย้อนหลัง/);s.orders[0].backdated=true;s.inventory.movements=[{orderId:'OLD',stockId:'S',qty:-4}];assert.throws(()=>editHistoricalOrder(s,input(s),admin),/ตัดสต็อกจริง/)});
test('invalid dates, empty or duplicate lines and invalid quantities fail before saving',()=>{for(const patch of [{date:'2026-02-30'},{date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'})},{items:[]},{items:[{id:'P',qty:1},{id:'P',qty:2}]},{items:[{id:'P',qty:-1}]},{items:[{id:'missing',qty:2}]}]){const s=fixture();assert.throws(()=>editHistoricalOrder(s,{...input(s),...patch},admin))}});
test('legacy completed backdated orders without the newer historical flag remain editable',()=>{const old=fixture();delete old.orders[0].historicalFulfilled;old.orders[0].originalSource='main-branch';old.orders[0].shipments[0].originalSource='main-branch';const next=applyState(old,editHistoricalOrder(old,input(old),admin),admin);assert.equal(next.orders[0].items[0].qty,7);assert.equal(next.orders[0].shipments[0].items[0].qty,7);assert.equal(next.orders[0].historicalFulfilled,undefined);assert.equal(next.orders[0].created,old.orders[0].created);assert.equal(next.orders[0].shipments[0].originalSource,'main-branch');assert.deepEqual(next.inventory.movements,[])});
test('central may correct a past date after the original creation date without changing creation time',()=>{const old=fixture();old.orders[0].created=Date.parse('2026-11-10T06:00:00Z');old.orders[0].deliveryDate='2026-11-09';old.orders[0].shipments[0].date='2026-11-09';const i={...input(old),date:'2026-11-11'},next=applyState(old,editHistoricalOrder(old,i,admin),admin);assert.equal(next.orders[0].deliveryDate,'2026-11-11');assert.equal(next.orders[0].shipments[0].date,'2026-11-11');assert.equal(next.orders[0].created,old.orders[0].created);assert.equal(next.orders[0].logs.at(-1).beforeDate,'2026-11-09')});
test('legacy shipped status matches the completed status shown by the page',()=>{const old=fixture();delete old.orders[0].historicalFulfilled;old.orders[0].status='shipped';const i=input(old);i.expected.status='done';const next=applyState(old,editHistoricalOrder(old,i,admin),admin);assert.equal(next.orders[0].status,'done');assert.equal(next.orders[0].logs.at(-1).beforeStatus,'shipped');assert.equal(next.orders[0].items[0].qty,7);assert.deepEqual(next.inventory.movements,[])});
test('partially fulfilled historical orders cannot be rewritten as fully delivered',()=>{const old=fixture();old.orders[0].items[0].shipped=2;assert.throws(()=>editHistoricalOrder(old,input(old),admin),/เฉพาะใบเบิกย้อนหลัง/)});

test('central can edit a delivered request without changing shipment, cost or stock',()=>{
 const old=fixture(),order=old.orders[0];
 delete order.historicalFulfilled;
 order.backdated=false;
 order.items[0].packed=0;
 old.inventory.movements=[{id:'ship:SHIP:S',orderId:order.id,stockId:'S',type:'shipment',qty:-4}];
 const patch=input(old);
 const next=applyState(old,editCentralRequisition(old,patch,admin),admin);
 assert.equal(next.orders[0].items[0].qty,7);
 assert.equal(next.orders[0].items[0].shipped,4);
 assert.equal(next.orders[0].status,'issue');
 assert.deepEqual(next.orders[0].shipments,order.shipments);
 assert.deepEqual(next.inventory.movements,old.inventory.movements);
 assert.equal(next.orders[0].logs.at(-1).actor,admin.id);
 const removed=applyState(old,editCentralRequisition(old,{...patch,items:[]},admin),admin);
 assert.ok(removed.orders[0].items[0].requestRemovedAt);
 assert.equal(removed.orders[0].items[0].qty,4);
 assert.equal(removed.orders[0].items[0].shipped,4);
 assert.deepEqual(removed.orders[0].shipments,order.shipments);
 assert.deepEqual(removed.inventory.movements,old.inventory.movements);
 assert.throws(()=>editCentralRequisition(old,patch,{role:'branch'}),/เฉพาะเว็บกลาง/);
 assert.throws(()=>editCentralRequisition(next,patch,admin),/อีกเครื่อง/);
});

test('central corrects a submitted branch receipt date and audits it without rewriting shipments or creation time',()=>{
 const old=fixture(),order=old.orders[0];delete order.historicalFulfilled;order.backdated=false;
 old.inventory.movements=[{id:'ship:SHIP:S',orderId:'OLD',stockId:'S',type:'shipment',qty:-4}];
 const patch={...input(old),date:'2026-11-12',note:order.note,items:order.items.map(i=>({id:i.id,qty:i.qty}))};
 const next=applyState(old,editCentralRequisition(old,patch,admin),admin),edited=next.orders[0];
 assert.equal(edited.deliveryDate,'2026-11-12');assert.equal(edited.created,order.created);assert.equal(edited.branch,order.branch);
 assert.deepEqual(edited.shipments,order.shipments);assert.deepEqual(next.inventory,old.inventory);
 assert.equal(edited.logs.at(-1).beforeDate,'2026-11-04');assert.equal(edited.logs.at(-1).afterDate,'2026-11-12');
});
test('corrected waiting dates move between scheduled and pending while legacy clients may omit the date',()=>{
 const old=fixture(),o=old.orders[0];delete o.historicalFulfilled;o.backdated=false;o.status='pending';o.shipments=[];
 o.items=o.items.map(i=>({...i,packed:0,shipped:0,received:0}));
 const patch={...input(old),date:'2099-01-01',items:o.items.map(i=>({id:i.id,qty:i.qty}))};
 const future=applyState(old,editCentralRequisition(old,patch,admin),admin);assert.equal(future.orders[0].status,'scheduled');
 const past=applyState(future,editCentralRequisition(future,{...patch,expected:future.orders[0],date:'2026-01-01'},admin),admin);assert.equal(past.orders[0].status,'pending');
 const legacy={...patch};delete legacy.date;assert.equal(editCentralRequisition(old,legacy,admin).orders[0].deliveryDate,o.deliveryDate);
});
test('invalid central receipt dates and unauthorized date edits fail before changing the order',()=>{
 const old=fixture();delete old.orders[0].historicalFulfilled;old.orders[0].backdated=false;
 for(const date of ['',null,'2026-02-30','2026-13-01','2026-1-1','not-a-date'])assert.throws(()=>editCentralRequisition(old,{...input(old),date},admin),/วันที่รับ/);
 for(const user of [{id:'B',role:'branch'},{...admin,centralEditsLocked:true}])assert.throws(()=>editCentralRequisition(old,input(old),user),/สิทธิ์/);
 assert.equal(old.orders[0].deliveryDate,'2026-11-04');
});

test('central branch correction moves one existing delivered order, retaining shipments, costs and stock',()=>{
 const old=fixture(),o=old.orders[0];delete o.historicalFulfilled;o.backdated=false;o.items[0].packed=0;
 old.branches.push({id:'C',name:'สาขาที่ถูกต้อง',active:true});
 old.inventory.movements=[{id:'ship:SHIP:S',orderId:o.id,branch:'B',stockId:'S',type:'shipment',qty:-4}];
 const patch={id:o.id,expected:structuredClone(o),branch:'C',date:o.deliveryDate,note:o.note,items:o.items.map(i=>({id:i.id,qty:i.qty}))};
 const next=applyState(old,editCentralRequisition(old,patch,admin),admin),edited=next.orders[0];
 assert.equal(next.orders.length,1);assert.equal(edited.id,o.id);assert.equal(edited.branch,'C');assert.equal(edited.created,o.created);assert.equal(edited.status,o.status);assert.equal(edited.deliveryDate,o.deliveryDate);
 assert.deepEqual(edited.items,o.items);assert.deepEqual(edited.shipments,o.shipments);assert.deepEqual(next.inventory,old.inventory);assert.equal(inventoryBalance(next.inventory,'S'),6);
 const audit=edited.logs.at(-1);assert.equal(audit.beforeBranch,'B');assert.equal(audit.afterBranch,'C');assert.equal(audit.actor,admin.id);assert.ok(audit.at);assert.match(audit.message,/สาขาที่ถูกต้อง/);
 assert.equal(visibleState(next,{role:'branch',branch:'B'}).orders.length,0);assert.equal(visibleState(next,{role:'branch',branch:'C'}).orders[0].id,o.id);
 const replay=structuredClone(next);reconcileInventory(next,replay);assert.deepEqual(replay.inventory,next.inventory);
 assert.throws(()=>editCentralRequisition(next,patch,admin),/อีกเครื่อง/);
});
test('historical branch correction retains the recorded quantities, costs and original creation time',()=>{
 const old=fixture(),o=old.orders[0];old.branches.push({id:'C',name:'สาขาปิดแล้ว',active:false});
 const patch={id:o.id,expected:structuredClone(o),branch:'C',date:o.deliveryDate,note:o.note,items:o.items.map(i=>({id:i.id,qty:i.qty}))};
 const next=applyState(old,editHistoricalOrder(old,patch,admin),admin),edited=next.orders[0];
 assert.equal(edited.branch,'C');assert.equal(edited.created,o.created);assert.deepEqual(edited.items,o.items);assert.deepEqual(edited.shipments,o.shipments);assert.deepEqual(next.inventory,old.inventory);
 assert.equal(edited.logs.at(-1).beforeBranch,'B');assert.equal(edited.logs.at(-1).afterBranch,'C');
});
test('branch targets are validated and older clients can still omit branch',()=>{
 for(const historical of [false,true]){
  const old=fixture();if(!historical){delete old.orders[0].historicalFulfilled;old.orders[0].backdated=false}
  const edit=historical?editHistoricalOrder:editCentralRequisition;
  for(const branch of ['',null,1,{},'missing'])assert.throws(()=>edit(old,{...input(old),branch},admin),/เลือกสาขา/);
  assert.equal(edit(old,input(old),admin).orders[0].branch,'B');
  old.branches[0].active=false;assert.equal(edit(old,{...input(old),branch:'B'},admin).orders[0].branch,'B');
 }
});
test('branch staff cannot reassign an order using either editor or a direct state write',()=>{
 const old=fixture(),o=old.orders[0];delete o.historicalFulfilled;o.backdated=false;o.status='pending';o.shipments=[];o.items=o.items.map(i=>({...i,packed:0,shipped:0,received:0}));
 old.branches.push({id:'C',active:true});const user={id:'STAFF',role:'branch',branch:'B'},patch={...input(old),branch:'C'};
 assert.throws(()=>editCentralRequisition(old,patch,user),/เฉพาะเว็บกลาง/);
 const view=structuredClone(visibleState(old,user));view.orders[0].branch='C';assert.throws(()=>applyState(old,view,user),/ใบสั่งไม่ถูกต้อง/);
 assert.throws(()=>editCentralRequisition(old,patch,{...admin,centralEditsLocked:true}),/เฉพาะเว็บกลาง/);
});
