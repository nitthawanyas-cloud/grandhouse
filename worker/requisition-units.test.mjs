import assert from 'node:assert/strict';
import test from 'node:test';
import {requisitionUnitFields} from './requisition-units.js';
import {validateOrderChanges} from './data-integrity.js';
import {reconcileInventory,initializeInventory,inventoryBalance} from './inventory.js';
import {marketReportRows} from './market-report.js';

test('alternate requisition units are validated and kept separate in reports',()=>{
 const rice={id:'R',name:'ข้าวสาร',unit:'กระสอบ',category:'วัตถุดิบ',department:'คลังกลาง',ingredientSource:'market',alternateUnit:'กก.',unitsPerBase:50};
 const prior={products:[rice],orders:[]};
 const line={id:'R',qty:1,...requisitionUnitFields(rice,'กก.')};
 const order={id:'O',branch:'B',status:'pending',deliveryDate:'2026-12-02',items:[line]};
 const next={...prior,orders:[order]};
 validateOrderChanges(prior,next);
 assert.deepEqual(requisitionUnitFields(rice,''),{productUnit:'กระสอบ'});
 assert.throws(()=>validateOrderChanges(prior,{...next,orders:[{...order,items:[{...line,stockFactor:1}]}]}),/อัตราแปลง/);
 assert.throws(()=>validateOrderChanges(next,{...next,orders:[{...order,items:[{...line,productUnit:'กระสอบ'}]}]}),/เปลี่ยนหน่วย/);
 const both={...next,orders:[order,{...order,id:'X',items:[{id:'R',qty:1,productUnit:'กระสอบ'}]}]};
 assert.equal(marketReportRows(both,{date:order.deliveryDate}).length,2);
});

test('one 45 kg rice sack supplies cost-only requisitions in sacks or kilograms',()=>{
 const rice={id:'XL_GRAND_16',name:'ข้าวสาร ( กระสอบ )',unit:' กระสอบ ',category:'แกรนด์',cost:1800};
 assert.deepEqual(requisitionUnitFields(rice,'กก.'),{productUnit:'กก.',stockFactor:1/45});
 assert.deepEqual(requisitionUnitFields(rice,''),{productUnit:rice.unit});
 assert.deepEqual(requisitionUnitFields({...rice,alternateUnit:'กก.',unitsPerBase:50},'กก.'),{productUnit:'กก.',stockFactor:1/50});
 assert.deepEqual(requisitionUnitFields({...rice,unit:'ถุง'},'กก.'),{productUnit:'ถุง'});
 const initial={products:[rice],orders:[]};
 initializeInventory(initial,[{id:'S',name:'ข้าวสาร',unit:'กระสอบ',opening:10,target:0}]);
 const saved=structuredClone(initial);
 saved.orders=[{id:'O',branch:'B',source:'central',status:'done',
  items:[{id:rice.id,qty:1,shipped:1,...requisitionUnitFields(rice,'กก.')}],
  shipments:[{id:'shipment',date:'2026-12-02',items:[{id:rice.id,qty:1,unit:'กก.'}]}],
 }];
 validateOrderChanges(initial,saved);
 reconcileInventory(initial,saved);
 assert.equal(saved.orders[0].shipments[0].items[0].unitCost,40);
 assert.equal(inventoryBalance(saved.inventory,'S'),10);
});

test('catalog infers only explicit pack sizes or standard measurement conversions',()=>{
 const selection=(name,category,unit,selected)=>requisitionUnitFields({name,category,unit},selected);
 assert.deepEqual(selection('คนอร์ผงปรุงรส 800 ก.','วัตถุดิบ','ถุง','กก.'),{productUnit:'กก.',stockFactor:1.25});
 assert.deepEqual(selection('ซุปก้อนรสหมู 1.5 กก.','วัตถุดิบ','กระปุก','กก.'),{productUnit:'กก.',stockFactor:1/1.5});
 assert.deepEqual(selection('ขิงหัว','วัตถุดิบ','กิโลกรัม','กรัม'),{productUnit:'กรัม',stockFactor:0.001});
 assert.deepEqual(selection('ถุงมือ (100 ชิ้น)','ของใช้และเครื่องดื่ม','แพ็ค','ชิ้น'),{productUnit:'ชิ้น',stockFactor:0.01});
 assert.deepEqual(selection('น้ำดื่ม 600 มล. 12 ขวด','ของใช้และเครื่องดื่ม','แพ็ค','ขวด'),{productUnit:'ขวด',stockFactor:1/12});
 assert.deepEqual(selection('ช้อน 50ชิ้น/10 แพ็ค/มัด','แพ็กเกจจิ้ง','มัด','แพ็ค'),{productUnit:'แพ็ค',stockFactor:0.1});
 assert.deepEqual(selection('ลูกชิ้น','วัตถุดิบ','ถุง50ลูก','ลูก'),{productUnit:'ลูก',stockFactor:0.02});
 for(const [name,category,unit,selected] of [
  ['ข้าวสาร (กระสอบ)','วัตถุดิบ','กระสอบ','กก.'],
  ['เครื่องปรุง 1,000 ก.','วัตถุดิบ','ถุง','กก.'],
  ['เครื่องปรุง 500-800 ก.','วัตถุดิบ','ถุง','กก.'],
  ['กล่องอาหาร 3 ช่อง','แพ็กเกจจิ้ง','แพ็ค','ชิ้น'],
  ['ถุง 7*11','แพ็กเกจจิ้ง','แพ็ค','ใบ'],
  ['ไก่ทอด (50 ชิ้น)','อาหารสำเร็จรูป','ถุง','ชิ้น'],
 ]) assert.deepEqual(selection(name,category,unit,selected),{productUnit:unit});
 const pack={name:'ถุงมือ 100 ชิ้น',category:'ของใช้และเครื่องดื่ม',unit:'แพ็ค'};
 assert.deepEqual(requisitionUnitFields({...pack,alternateUnit:'คู่',unitsPerBase:50},'คู่'),{productUnit:'คู่',stockFactor:0.02});
 assert.deepEqual(requisitionUnitFields({...pack,alternateUnit:null,unitsPerBase:null},'ชิ้น'),{productUnit:'แพ็ค'});
});
