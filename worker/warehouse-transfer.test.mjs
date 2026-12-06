import test from 'node:test';
import assert from 'node:assert/strict';
import {consolidateGrandsIntoCentral} from './warehouse-transfer.js';
import {inventoryBalance,reconcileInventory} from './inventory.js';
import {costRowsForOrders,costSummary} from './shipment-costs.js';
import {centralLeftoverRows} from './leftover-report.js';
import {initializeDepartments,validateDepartments} from './departments.js';
const fixture=()=>({departmentLayoutV1:true,departments:['ห้องอาหาร','คลังเดอะแกรนส์'],products:[{id:'P',name:'อาหาร',unit:'ถุง',cost:20,department:'คลังเดอะแกรนส์'},{id:'X',unit:'ถุง',department:'ห้องอาหาร',active:false}],orders:[{id:'G',branch:'B',source:'main-branch',status:'issue',items:[{id:'P',qty:5,shipped:3,department:'คลังเดอะแกรนส์'}],shipments:[{id:'old',date:'2026-11-04',items:[{id:'P',qty:3,unit:'ถุง',unitCost:99}]}]},{id:'C',branch:'B',source:'central',status:'done',items:[{id:'P',qty:1,shipped:1}],shipments:[{id:'central-old',date:'2026-11-04',items:[{id:'P',qty:1,unit:'ถุง',unitCost:20}]}]}],orderPrefs:{B:{source:'main-branch'}},inventory:{version:'test',items:[{id:'S',name:'อาหาร',unit:'ถุง',opening:10,target:5}],links:{P:'S'},movements:[]},purchaseWeeks:{},dailyLeftovers:{B:{'2026-11-05':{items:{P:{qty:1}}}}}});
test('consolidation preserves stock, identities, amounts and old costs; relocates products and all requisitions exactly once',()=>{
 const s=fixture(),before=structuredClone(s);assert.equal(consolidateGrandsIntoCentral(s,'2026-11-05T03:00:00Z'),true);validateDepartments(s);
 assert.deepEqual(s.inventory,before.inventory);assert.deepEqual(s.purchaseWeeks,before.purchaseWeeks);assert.deepEqual(s.orders[0].shipments[0].items,before.orders[0].shipments[0].items);assert.deepEqual(s.orders[1],before.orders[1]);assert.equal(s.products[0].department,'คลังกลาง');assert.equal(s.products[0].id,'P');assert.equal(s.orders[0].items[0].qty,5);assert.equal(s.orders[0].items[0].shipped,3);assert.equal(s.orders[0].items[0].department,'คลังกลาง');assert.equal(s.orders[0].originalSource,'main-branch');assert.equal(s.orders[0].source,'central');assert.equal(s.orderPrefs.B.source,'central');assert.equal(s.orders[0].shipments[0].originalSource,'main-branch');assert.equal(s.warehouseTransferV1.orders,1);
 const done=structuredClone(s);assert.equal(consolidateGrandsIntoCentral(s),false);assert.equal(initializeDepartments(s),false);assert.deepEqual(s,done);reconcileInventory(done,s);assert.equal(inventoryBalance(s.inventory,'S'),10);assert.equal(costSummary(costRowsForOrders(s.orders)).known,20);assert.equal(costSummary(costRowsForOrders(s.orders)).missing,0);assert.equal(centralLeftoverRows(s,'2026-11-05')[0].amount,null);
});
test('remaining quantity ships from central once, priced only for the new shipment, preserving past excluded deliveries',()=>{
 const old=fixture();consolidateGrandsIntoCentral(old);const next=structuredClone(old);next.orders[0].shipments.push({id:'new',date:'2026-11-05',items:[{id:'P',qty:2,unit:'ถุง',unitCost:20}]});next.orders[0].items[0].shipped=5;reconcileInventory(old,next);assert.equal(inventoryBalance(next.inventory,'S'),8);assert.equal(next.inventory.movements.length,1);assert.equal(costSummary(costRowsForOrders(next.orders)).known,60);const repeat=structuredClone(next);reconcileInventory(next,repeat);assert.equal(inventoryBalance(repeat.inventory,'S'),8);
 const altered=structuredClone(next);delete altered.orders[0].shipments[0].originalSource;assert.throws(()=>reconcileInventory(next,altered),/แหล่งส่งเดิม/);
});
test('one-time transfer does not move later Grands entries and does not touch unrelated daily records',()=>{
 const s=fixture(),left=structuredClone(s.dailyLeftovers);consolidateGrandsIntoCentral(s);s.products.push({id:'future',department:'คลังเดอะแกรนส์'});assert.equal(consolidateGrandsIntoCentral(s),false);assert.equal(s.products.at(-1).department,'คลังเดอะแกรนส์');assert.deepEqual(s.dailyLeftovers,left);
});
