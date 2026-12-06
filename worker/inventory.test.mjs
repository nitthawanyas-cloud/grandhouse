import test from 'node:test';import assert from 'node:assert/strict';import {initializeInventory,inventoryBalance,reconcileInventory,stockItemFromProduct} from './inventory.js';import {applyState,visibleState} from './policy.js';
const row={id:'S',code:'1',name:'แป้ง',unit:'ถุง',opening:10,cost:5,target:2};
function fresh(){const s={products:[{id:'alias',name:'แป้งอีกชื่อ',unit:'ถุง'}],branches:[{id:'B',active:true},{id:'C'}],orders:[],staff:[],drafts:{},orderPrefs:{}};initializeInventory(s,[row]);s.inventory.links.alias='S';return s}
function ship(s,id,qty,pid='S'){s.orders.push({id:'O'+id,branch:'B',items:[{id:pid,qty:10,shipped:qty}],shipments:[{id,date:'2026-11-03',items:[{id:pid,qty,unit:'ถุง'}]}]})}
test('stock initializes once and uses cached remaining without replaying history',()=>{const s=fresh();assert.equal(inventoryBalance(s.inventory,'S'),10);assert.equal(initializeInventory(s,[{...row,opening:999}]),false);assert.equal(inventoryBalance(s.inventory,'S'),10)});
test('actual shipments deduct once; request quantity does not deduct; receipts and recount preserve history',()=>{const old=fresh(),n=structuredClone(old);ship(n,'one',3,'alias');reconcileInventory(old,n);assert.equal(inventoryBalance(n.inventory,'S'),7);assert.equal(n.inventory.movements.length,1);const same=structuredClone(n);reconcileInventory(n,same);assert.equal(inventoryBalance(same.inventory,'S'),7);const received=structuredClone(same);received.inventory.movements.push({id:'r',stockId:'S',type:'receipt',qty:5,date:'2026-11-03',reason:'ซื้อเพิ่ม'});reconcileInventory(same,received);assert.equal(inventoryBalance(received.inventory,'S'),12);const count=structuredClone(received);count.inventory.movements.push({id:'c',stockId:'S',type:'count',qty:4,date:'2026-11-03',reason:'นับจริง'});reconcileInventory(received,count);assert.equal(inventoryBalance(count.inventory,'S'),4);assert.equal(count.inventory.movements.length,3)});
test('shortage includes aliases sharing one pool; historical movements cannot be removed',()=>{const old=fresh(),n=structuredClone(old);ship(n,'one',6);n.orders[0].shipments[0].items.push({id:'alias',qty:5,unit:'ถุง'});assert.throws(()=>reconcileInventory(old,n),/สต็อกไม่พอ/);const good=structuredClone(old);ship(good,'two',3);reconcileInventory(old,good);const bad=structuredClone(good);bad.inventory.movements=[];assert.throws(()=>reconcileInventory(good,bad),/ประวัติ/)});
test('unknown or negative source stock blocks sending until physical count',()=>{for(const opening of [null,-2]){const old=fresh();old.inventory.items[0].opening=opening;const n=structuredClone(old);ship(n,'x',1);assert.throws(()=>reconcileInventory(old,n),/สต็อกไม่พอ/);const fixed=structuredClone(old);fixed.inventory.movements.push({id:'count',stockId:'S',type:'count',qty:2,date:'2026-11-03',reason:'ตรวจแล้ว'});reconcileInventory(old,fixed);assert.equal(inventoryBalance(fixed.inventory,'S'),2)}});
test('branch-made menus are isolated; null remains unknown and do not create shipment costs or movements',()=>{const old=fresh(),user={role:'branch',branch:'B'},view=visibleState(old,user);view.branchMade={B:{'2026-11-03':[{id:'local',name:'แกงทำเอง',unit:'ถุง',made:null,left:3}]}};const next=applyState(old,view,user);assert.equal(next.branchMade.B['2026-11-03'][0].made,null);assert.deepEqual(next.inventory.movements,[]);assert.deepEqual(next.orders,[]);view.branchMade.C={};assert.throws(()=>applyState(old,view,user));const other=visibleState(next,{role:'branch',branch:'C'});assert.equal(other.branchMade.B,undefined)});
test('a later partial delivery only deducts its own actual quantity',()=>{const old=fresh(),one=structuredClone(old);ship(one,'first',3);reconcileInventory(old,one);const two=structuredClone(one);two.orders[0].shipments.push({id:'second',date:'2026-11-03',items:[{id:'S',qty:2,unit:'ถุง'}]});reconcileInventory(one,two);assert.equal(inventoryBalance(two.inventory,'S'),5);assert.equal(two.inventory.movements.length,2);const bad=structuredClone(two);bad.inventory.links.alias='missing';assert.throws(()=>reconcileInventory(two,bad),/เชื่อม/)});
test('an invented client shipment movement cannot deduct stock',()=>{const old=fresh(),next=structuredClone(old);next.inventory.movements.push({id:'invented',stockId:'S',type:'shipment',qty:-9});reconcileInventory(old,next);assert.equal(inventoryBalance(next.inventory,'S'),10)});
test('main-branch requests record actual shipments without inventory deductions or stock availability requirements',()=>{const old=fresh();old.inventory.items[0].opening=0;const next=structuredClone(old);ship(next,'main',3);next.orders[0].source='main-branch';reconcileInventory(old,next);assert.equal(inventoryBalance(next.inventory,'S'),0);assert.deepEqual(next.inventory.movements,[]);assert.equal(next.orders[0].shipments[0].items[0].qty,3);const repeat=structuredClone(next);reconcileInventory(next,repeat);assert.deepEqual(repeat.inventory.movements,[]);const changed=structuredClone(next);changed.orders[0].source='central';assert.throws(()=>reconcileInventory(next,changed),/เปลี่ยนแหล่ง/)});
test('existing central orders keep source and stock behavior',()=>{const old=fresh();ship(old,'old',2);const changed=structuredClone(old);changed.orders[0].source='main-branch';assert.throws(()=>reconcileInventory(old,changed),/เปลี่ยนแหล่ง/);const next=fresh();ship(next,'central',4);reconcileInventory(fresh(),next);assert.equal(inventoryBalance(next.inventory,'S'),6)});
test('hiding and restoring a sent order leaves stock and original cost records intact',()=>{const old=fresh(),sent=structuredClone(old);ship(sent,'hide-test',3);reconcileInventory(old,sent);const hidden=structuredClone(sent);hidden.orders[0].hiddenFromSummary=true;hidden.orders[0].deletedAt=Date.now();reconcileInventory(sent,hidden);assert.equal(inventoryBalance(hidden.inventory,'S'),7);assert.deepEqual(hidden.inventory.movements,sent.inventory.movements);assert.deepEqual(hidden.orders[0].shipments,sent.orders[0].shipments);const restored=structuredClone(hidden);delete restored.orders[0].hiddenFromSummary;delete restored.orders[0].deletedAt;reconcileInventory(hidden,restored);assert.equal(inventoryBalance(restored.inventory,'S'),7);assert.deepEqual(restored.inventory.movements,sent.inventory.movements)});
test('manual key out requires a reason and sufficient known stock; preserves receipt history',()=>{const old=fresh(),next=structuredClone(old);next.inventory.movements.push({id:'out',type:'manual-issue',stockId:'S',qty:-3,date:'2026-11-04',reason:'ใช้ในครัว'});reconcileInventory(old,next);assert.equal(inventoryBalance(next.inventory,'S'),7);const bad=structuredClone(next);bad.inventory.movements.push({id:'out2',type:'manual-issue',stockId:'S',qty:-8,date:'2026-11-04',reason:'ใช้เพิ่ม'});assert.throws(()=>reconcileInventory(next,bad),/สต็อกไม่พอ/);const empty=structuredClone(old);empty.inventory.movements.push({...next.inventory.movements[0],reason:''});assert.throws(()=>reconcileInventory(old,empty));});
test('manager may edit only target in stock register without changing balances or movements',()=>{const old=fresh(),input=structuredClone(old);input.inventory.items[0].target=25;const next=applyState(old,input,{role:'manager'});assert.equal(next.inventory.items[0].target,25);assert.equal(inventoryBalance(next.inventory,'S'),10);assert.deepEqual(next.inventory.movements,[]);for(const target of [-1,null,Infinity,1000001]){const bad=structuredClone(old);bad.inventory.items[0].target=target;assert.throws(()=>applyState(old,bad,{role:'manager'}),/Target/)}const bad=structuredClone(old);bad.inventory.items[0].opening=999;assert.throws(()=>applyState(old,bad,{role:'manager'}),/ทะเบียน/);const view=visibleState(old,{role:'branch',branch:'B'});view.inventory=input.inventory;const branch=applyState(old,view,{role:'branch',branch:'B'});assert.equal(branch.inventory.items[0].target,2)});

test('new stock from a requisition starts unknown, requires a count and deducts future shipments exactly once',()=>{
 const old=fresh(),p={id:'CUCUMBER',name:'แตงกวา',unit:'กิโลกรัม',cost:12,active:true};
 old.products.push(p);
 const next=structuredClone(old),stock=stockItemFromProduct(p);
 next.inventory.items.push(stock);
 next.inventory.links[p.id]=stock.id;
 reconcileInventory(old,next);
 assert.equal(inventoryBalance(next.inventory,stock.id),null);
 const uncounted=structuredClone(next);
 ship(uncounted,'unknown',1,p.id);
 assert.throws(()=>reconcileInventory(next,uncounted),/ยังไม่ทราบยอด/);
 const counted=structuredClone(next);
 counted.inventory.movements.push({id:'physical-count',type:'count',stockId:stock.id,qty:10,date:'2026-11-12',reason:'นับจริง'});
 reconcileInventory(next,counted);
 const sent=structuredClone(counted);
 ship(sent,'cucumber',2.25,p.id);
 reconcileInventory(counted,sent);
 assert.equal(inventoryBalance(sent.inventory,stock.id),7.75);
 const retried=structuredClone(sent);
 reconcileInventory(sent,retried);
 assert.equal(inventoryBalance(retried.inventory,stock.id),7.75);
 assert.equal(inventoryBalance(sent.inventory,'S'),10);
});
test('new stock cannot set an opening balance, duplicate IDs or link incompatible units',()=>{
 const old=fresh(),p={id:'NEW',name:'สินค้าใหม่',unit:'ถุง'};
 old.products.push(p);
 const next=structuredClone(old),stock=stockItemFromProduct(p);
 next.inventory.items.push(stock);next.inventory.links[p.id]=stock.id;
 for(const modify of [
  state=>{state.inventory.items.at(-1).opening=100},
  state=>{state.inventory.items.push(stock)},
  state=>{state.inventory.items.at(-1).unit='กระปุก'},
 ]){
  const bad=structuredClone(next);modify(bad);assert.throws(()=>reconcileInventory(old,bad),/ทะเบียน/);
 }
 const mismatch=structuredClone(old);
 mismatch.products.push({id:'WRONG-UNIT',name:'สินค้า',unit:'กระปุก'});
 mismatch.inventory.links['WRONG-UNIT']='S';
 assert.throws(()=>reconcileInventory(old,mismatch),/หน่วยตรงกัน/);
});

test('central may correct an unshipped order to Grands and record quantities without stock deduction',()=>{
 const old=fresh();old.orders.push({id:'FIX',branch:'B',source:'central',status:'ready',items:[{id:'S',qty:3,packed:3,shipped:0}],shipments:[]});
 const corrected=structuredClone(old);corrected.orders[0].source='main-branch';
 reconcileInventory(old,corrected);
 const sent=structuredClone(corrected);
 sent.orders[0].shipments.push({id:'GRANDS',date:'2026-11-13',items:[{id:'S',qty:3,unit:'ถุง'}]});
 sent.orders[0].items[0].shipped=3;
 reconcileInventory(corrected,sent);
 assert.equal(sent.orders[0].items[0].shipped,3);
 assert.equal(inventoryBalance(sent.inventory,'S'),10);
 assert.equal(sent.inventory.movements.length,0);
});

test('mixed warehouse shipments respect current product departments and only cost and deduct central items',()=>{
 const old=fresh();
 old.products.find(p=>p.id==='S').department='คลังกลาง';
 old.products.find(p=>p.id==='alias').department='คลังเดอะแกรนส์';
 const next=structuredClone(old);ship(next,'mixed',2);
 next.orders[0].shipments[0].items.push({id:'alias',qty:50,unit:'ถุง',unitCost:100});
 reconcileInventory(old,next);
 assert.equal(inventoryBalance(next.inventory,'S'),8);
 assert.equal(next.inventory.movements.length,1);
 const items=next.orders[0].shipments[0].items;
 assert.equal(items[0].source,'central');
 assert.equal(items[1].source,'main-branch');
 assert.equal(items[1].unitCost,null);
 const roundTrip=structuredClone(next);
 reconcileInventory(next,roundTrip);
 assert.equal(inventoryBalance(roundTrip.inventory,'S'),8);
});

test('Grands ingredient source takes precedence over central department and stale order snapshots',()=>{
 const old=fresh();
 const p=old.products.find(p=>p.id==='alias');
 p.department='คลังกลาง';p.ingredientSource='the-grands';
 const next=structuredClone(old);
 ship(next,'source-grands',50,'alias');
 next.orders[0].items[0].department='คลังกลาง';
 next.orders[0].items[0].ingredientSource='market';
 reconcileInventory(old,next);
 assert.equal(inventoryBalance(next.inventory,'S'),10);
 assert.equal(next.inventory.movements.length,0);
 assert.equal(next.orders[0].shipments[0].items[0].source,'main-branch');
 assert.equal(next.orders[0].shipments[0].items[0].unitCost,null);
});

test('historical fulfilled shipment records actual quantities without deducting current stock again',()=>{const old=fresh(),next=structuredClone(old);ship(next,'past',3,'alias');next.orders[0].historicalFulfilled=true;next.orders[0].backdated=true;reconcileInventory(old,next);assert.equal(inventoryBalance(next.inventory,'S'),10);assert.equal(next.inventory.movements.length,0);assert.equal(next.orders[0].shipments[0].items[0].qty,3);assert.equal(next.orders[0].shipments[0].items[0].costBasis,'historical-reference')});

test('market source skips stock even when central department and already linked with insufficient balance',()=>{const old=fresh();old.products[0].ingredientSource='market';old.products[0].department='คลังกลาง';old.inventory.items[0].opening=0;const next=structuredClone(old);ship(next,'market',30,'alias');reconcileInventory(old,next);assert.equal(inventoryBalance(next.inventory,'S'),0);assert.equal(next.inventory.movements.length,0);assert.equal(next.orders[0].shipments[0].items[0].qty,30)});
