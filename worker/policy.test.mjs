import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {visibleState,applyState} from './policy.js';
const seed=JSON.parse(readFileSync(new URL('./seed.json',import.meta.url)));
const user={role:'branch',branch:'B04'},manager={role:'manager'};
const old=structuredClone(seed);old.orders=[{id:'other',branch:'B02',created:1,status:'pending',deliveryDate:'2026-11-03',note:'',items:[{id:old.products[0].id,qty:5,shipped:0,packed:0,received:0}]}];
const view=visibleState(old,user);assert.equal(view.orders.length,0);assert.equal(view.branches.length,old.branches.length);assert.deepEqual(view.staff,[]);
const input=structuredClone(view);input.orders.push({id:'own',branch:'B04',status:'pending',note:'',deliveryDate:'2026-11-03',items:[{id:old.products[0].id,qty:3,shipped:0,packed:0,received:0}]});
let saved=applyState(old,input,user);assert.equal(saved.orders.length,2);assert.equal(saved.orders.find(o=>o.id==='other').branch,'B02');
const bad=structuredClone(input);bad.products[0].cost=999;assert.throws(()=>applyState(old,bad,user),/ข้อมูลกลาง/);
const cross=structuredClone(input);cross.dailyLeftovers={B02:{}};assert.throws(()=>applyState(old,cross,user),/สาขาอื่น/);
const sent=structuredClone(saved);sent.orders.find(o=>o.id==='own').status='done';const edit=structuredClone(visibleState(sent,user));edit.orders[0].items[0].qty=9;assert.throws(()=>applyState(sent,edit,user),/เริ่มจัดแล้ว/);
const production=visibleState(old,user);production.dailyProduction={B04:{'2026-11-02':{[old.products[0].id]:{status:'unknown',qty:null}}}};saved=applyState(old,production,user);assert.equal(saved.dailyProduction.B04['2026-11-02'][old.products[0].id].qty,null);
const globalEdit=structuredClone(old);globalEdit.products[0].cost=20;assert.equal(applyState(old,globalEdit,manager).products[0].cost,20);
assert.throws(()=>applyState(old,globalEdit,{role:'pending'}));
console.log('PASS: branch isolation, shared merge, server-side permissions, shipment protection, unknown production, manager updates');

old.inventory={privateStock:123};old.products[0].name="Updated central name";old.products[0].unit="new unit";const synced=visibleState(old,user);assert.equal(synced.products[0].name,"Updated central name");assert.equal(synced.products[0].unit,"new unit");assert.equal(synced.inventory,undefined);

const archive=structuredClone(seed);
const archived=archive.products.at(-1);
archived.active=false;
const archiveView=visibleState(archive,user);
assert.ok(!archiveView.products.some(p=>p.id===archived.id));
assert.ok(visibleState(archive,manager).products.some(p=>p.id===archived.id));
assert.equal(applyState(archive,archiveView,user).products.find(p=>p.id===archived.id).active,false);
