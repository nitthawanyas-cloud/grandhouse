import test from 'node:test';import assert from 'node:assert/strict';import {applyState,visibleState} from './policy.js';import {canEditRequest} from './request-edits.js';
const user={role:'branch',branch:'B'};
const fresh=(status='pending')=>({products:[{id:'A',name:'อาหาร A',unit:'ถุง',category:'อาหาร',department:'ห้องอาหาร',cost:10},{id:'B',name:'อาหาร B',unit:'ถุง',category:'อาหาร',department:'ห้องอาหาร',cost:20}],departments:['ห้องอาหาร'],branches:[{id:'B',active:true}],staff:[],orders:[{id:'O',branch:'B',status,source:'central',note:'',deliveryDate:'2026-11-06',items:[{id:'A',qty:3,packed:0,shipped:0,received:0}],shipments:[]}],drafts:{},orderPrefs:{},inventory:{version:'test',items:[{id:'S',name:'สต็อก',unit:'ถุง',opening:10,target:5}],links:{A:'S',B:'S'},movements:[]}});
test('branch may add, remove, change quantity and note before warehouse accepts; keeps identity and stock',()=>{for(const status of ['pending','scheduled']){const old=fresh(status),incoming=structuredClone(visibleState(old,user));incoming.orders[0].items=[{id:'B',qty:5,packed:0,shipped:0,received:0,productName:'forged'}];incoming.orders[0].note='เพิ่มจำนวน';const saved=applyState(old,incoming,user);assert.equal(saved.orders.length,1);assert.equal(saved.orders[0].id,'O');assert.equal(saved.orders[0].items[0].productName,'อาหาร B');assert.equal(saved.orders[0].items[0].qty,5);assert.deepEqual(saved.inventory,old.inventory);assert.equal(saved.orders[0].logs.at(-1).beforeItems[0].id,'A');assert.equal(saved.orders[0].logs.at(-1).afterItems[0].id,'B')}});
test('accepted and already handled requests reject changes even from a stale branch editor',()=>{for(const status of ['packing','ready','issue','done','canceled']){const old=fresh(status),input=structuredClone(visibleState(old,user));input.orders[0].items[0].qty=9;assert.equal(canEditRequest(old.orders[0]),false);assert.throws(()=>applyState(old,input,user),/เริ่มจัดแล้ว/)}const old=fresh();old.orders[0].items[0].packed=1;assert.equal(canEditRequest(old.orders[0]),false)});
test('empty, duplicated, inactive, unknown and invalid quantities are rejected; delivery counters cannot be forged',()=>{for(const items of [[],[{id:'B',qty:2},{id:'B',qty:1}],[{id:'B',qty:NaN}],[{id:'B',qty:Infinity}],[{id:'B',qty:-1}],[{id:'unknown',qty:1}],[{id:'B',qty:1,shipped:2}],[{id:'A',qty:3,packed:1}]]){const old=fresh(),input=structuredClone(visibleState(old,user));input.orders[0].items=items;assert.throws(()=>applyState(old,input,user))}const old=fresh();old.products[1].active=false;const input=structuredClone(visibleState(old,user));input.orders[0].items=[{id:'B',qty:2}];assert.throws(()=>applyState(old,input,user))});

test('fractional quantities survive new requests, saved state reloads and pre-acceptance edits', () => {
 const old = fresh();
 const incoming = structuredClone(visibleState(old, user));
 incoming.orders.push({id:'DECIMAL',branch:'B',status:'pending',note:'',deliveryDate:'2026-11-11',
  items:[{id:'A',qty:5.220,packed:0,shipped:0,received:0}]});
 const saved = applyState(old, incoming, user);
 const reloaded = JSON.parse(JSON.stringify(saved));
 assert.equal(reloaded.orders.find(o=>o.id==='DECIMAL').items[0].qty, 5.22);
 const edited = structuredClone(visibleState(reloaded, user));
 edited.orders.find(o=>o.id==='DECIMAL').items[0].qty = 0.125;
 const result = applyState(reloaded, edited, user);
 assert.equal(result.orders.find(o=>o.id==='DECIMAL').items[0].qty, 0.125);
 assert.deepEqual(result.inventory, old.inventory);
});

test('backdated requisitions keep the business date and real server creation time', () => {
 const old = fresh();
 const input = structuredClone(visibleState(old, user));
 input.orders.push({id:'PAST',branch:'B',status:'pending',backdated:true,advance:false,
  deliveryDate:'2026-01-15',created:1,note:'บันทึกย้อนหลัง',
  items:[{id:'A',qty:5.22,packed:0,shipped:0,received:0}]});
 const before = Date.now();
 const saved = applyState(old, input, user);
 const order = saved.orders.find(o=>o.id==='PAST');
 assert.equal(order.deliveryDate, '2026-01-15');
 assert.ok(order.created >= before);
 assert.equal(order.status, 'pending');
 assert.deepEqual(order.shipments, []);
 assert.match(order.logs[0].message, /2026-01-15/);
 assert.deepEqual(saved.inventory, old.inventory);
 for (const date of ['2099-01-01', '2026-02-30']) {
  const bad = structuredClone(input);
  bad.orders.at(-1).deliveryDate = date;
  assert.throws(()=>applyState(old,bad,user), /วันที่เบิกย้อนหลัง/);
 }
 const roundTrip = JSON.parse(JSON.stringify(saved));
 assert.equal(visibleState(roundTrip,user).orders.find(o=>o.id==='PAST').deliveryDate,'2026-01-15');
});
