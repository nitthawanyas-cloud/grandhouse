import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {applyState,visibleState} from './policy.js';
const source=fs.readFileSync(new URL('./portal.html',import.meta.url),'utf8');
function setup(){const orders=[{id:'done',branch:'A',status:'done',created:1,deliveryDate:'2026-11-06',items:[{id:'P',qty:2,shipped:2}],shipments:[{date:'2026-11-06',items:[{id:'P',qty:2,unitCost:10}]}]},{id:'canceled',branch:'A',status:'canceled',created:2,deliveryDate:'2026-11-05',items:[{id:'P',qty:1}]},{id:'pending',branch:'B',status:'pending',created:3,deliveryDate:'2026-11-06',items:[{id:'P',qty:1}]}],ctx={state:{orders,inventory:{movements:[{id:'m',qty:-2}]}},historyAdminBranch:'all',historyAdminFrom:'',historyAdminTo:'',historyAdminDeleted:false,historyAdminCleared:false,log:(o,message)=>(o.logs||=[]).push({message}),orderDate:o=>o.deliveryDate};vm.createContext(ctx);vm.runInContext(source.split('\n').filter(l=>l.startsWith('const isOrderHistoryHidden=')||l.startsWith('function setClosedHistoryArchived(')||l.startsWith('function historyAdminRows(')).join('\n'),ctx);return ctx}
test('archive hides closed history but preserves status, shipment snapshots, stock and active work',()=>{const ctx=setup(),shipment=JSON.stringify(ctx.state.orders[0].shipments),stock=JSON.stringify(ctx.state.inventory);assert.equal(ctx.setClosedHistoryArchived(ctx.state.orders,true,123),2);assert.equal(ctx.state.orders[0].status,'done');assert.equal(ctx.state.orders[1].status,'canceled');assert.equal(ctx.state.orders[2].hiddenFromSummary,undefined);assert.equal(JSON.stringify(ctx.state.orders[0].shipments),shipment);assert.equal(JSON.stringify(ctx.state.inventory),stock);assert.equal(ctx.historyAdminRows().length,0);ctx.historyAdminDeleted=true;assert.equal(ctx.historyAdminRows().length,2);ctx.setClosedHistoryArchived(ctx.state.orders,false);assert.equal(ctx.state.orders[1].status,'canceled');ctx.historyAdminDeleted=false;assert.equal(ctx.historyAdminRows().length,2)});
test('branch and date filters limit the cleanup; branch cannot set archive flags',()=>{const ctx=setup();ctx.historyAdminFrom='2026-11-06';assert.equal(ctx.historyAdminRows().length,1);ctx.historyAdminBranch='B';assert.equal(ctx.historyAdminRows().length,0);const old={orders:[ctx.state.orders[0]],products:[{id:'P',cost:10}],branches:[{id:'A',active:true}],staff:[]},user={role:'branch',branch:'A'},input=structuredClone(visibleState(old,user));input.orders[0].hiddenFromSummary=true;assert.throws(()=>applyState(old,input,user))});

test('cleared history moves to its own filter and can be restored with shipment history',()=>{
 const ctx=setup(),order=ctx.state.orders[0],shipments=JSON.stringify(order.shipments);
 ctx.setClosedHistoryArchived([order],true,123);
 order.historyClearedAt=456;
 ctx.historyAdminDeleted=true;
 assert.equal(ctx.historyAdminRows().length,0);
 ctx.historyAdminCleared=true;
 assert.equal(ctx.historyAdminRows()[0],order);
 ctx.setClosedHistoryArchived([order],false);
 assert.equal(order.historyClearedAt,undefined);
 assert.equal(order.deletedAt,undefined);
 assert.equal(JSON.stringify(order.shipments),shipments);
 ctx.historyAdminCleared=false;
 ctx.historyAdminDeleted=false;
 assert(ctx.historyAdminRows().includes(order));
});
