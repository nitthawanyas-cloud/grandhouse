import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const html=readFileSync('worker/portal.html','utf8');
const helpers=html.slice(html.indexOf('function requisitionImageOrder('),html.indexOf('\nfunction log(o,message)'));
const card=html.slice(html.indexOf('function orderCard('),html.indexOf('\nfunction filterControl('));
function fixture({saved=false,role='branch'}={}){
 const order={id:'NEW',branch:'B',status:'pending',deliveryDate:'2026-12-06',items:[{id:'P',qty:2,productName:'ข้าว',productUnit:'กล่อง'}],note:''};
 const nodes=new Map(),shared=[];
 for(const id of ['modal-root','requisition-image-message','requisition-image-files','requisition-image-download-all','requisition-image-preview','requisition-image-download'])nodes.set(id,{hidden:false,disabled:false,isConnected:true,textContent:'',innerHTML:''});
 const context={boot:{user:{role,branch:'B',canManageCentralEditAccess:role==='admin'}},state:{orders:[order]},centralBase:{orders:saved?[structuredClone(order)]:[]},ui:{modal:{type:'requisition-images',id:'NEW',page:0}},sourceOf:o=>o.source||'central',shortOrderReference:id=>id,branchName:()=> 'แกรนด์ปาร์ค',esc:String,modalShell:(title,subtitle,body,footer)=>title+subtitle+body+footer,closePortalModal(){assert.fail('eligible local order must stay open')},requisitionImagesSavedButton:()=>'',requisitionLineRow:()=>null,requisitionReportPages:o=>[{department:'ห้องอาหาร',header:{branch:'แกรนด์ปาร์ค'},rows:[{name:'ข้าว',quantity:o.items[0].qty+' กล่อง'}],page:1,pageCount:1},{department:'ห้องของหวาน',header:{branch:'แกรนด์ปาร์ค'},rows:[],page:1,pageCount:1}],drawOrderReportPage:(header,rows)=>{shared.push({header,rows});return 'data:image/jpeg;base64,AA=='},latestRequestEdit:()=>null,requisitionTime:()=>'',orderDisplayTitle:()=> 'ใบเบิก',badge:()=>'',dateSummary:()=>'',dueFlag:()=>'',pendingOrderSummary:()=>'',document:{getElementById:id=>nodes.get(id)},navigator:{canShare:()=>true,share:async data=>shared.push(data)},File,atob};
 runInNewContext(helpers+'\n'+card,context);
 return {context,order,nodes,shared};
}
test('new local requisition keeps its share button during a failed save and exports draft-marked department JPG files',async()=>{
 const f=fixture(),c=f.context;
 assert.equal(c.requisitionImageOrder('NEW'),f.order);
 const card=c.orderCard(f.order);assert.match(card,/บันทึก \/ แชร์ใบเบิก/);assert.match(card,/รอบันทึกเข้าเว็บกลาง/);
 c.renderRequisitionImages('NEW',0);assert.match(f.nodes.get('modal-root').innerHTML,/ยังไม่ถือว่าส่งใบเบิกในระบบสำเร็จ/);assert.equal(f.nodes.get('requisition-image-preview').hidden,false);
 await c.downloadAllRequisitionImages('NEW');
 const share=f.shared.find(value=>value.files);assert.equal(share.files.length,2);assert.ok(share.files.every(file=>file.type==='image/jpeg'&&file.name.endsWith('.jpg')));assert.match(share.files[0].name,/ห้องอาหาร/);assert.match(share.files[1].name,/ห้องของหวาน/);
 assert.ok(f.shared.filter(value=>value.header).every(value=>value.header.statusText.includes('รอบันทึกเข้าเว็บกลาง')));
 assert.equal(c.centralBase.orders.length,0);assert.equal(c.state.orders.length,1);assert.equal(f.order.status,'pending');
});
test('saved requisition shares current edited quantities with a warning until those quantities are acknowledged',()=>{
 const f=fixture({saved:true}),c=f.context;assert.equal(c.requisitionImageSaved(f.order),true);assert.equal(c.requisitionImagePages(f.order)[0].header.statusText,undefined);
 f.order.items[0].qty=7;assert.equal(c.requisitionImageSaved(f.order),false);const page=c.requisitionImagePages(f.order)[0];assert.equal(page.rows[0].quantity,'7 กล่อง');assert.match(page.header.statusText,/รอบันทึก/);
 c.centralBase.orders=[structuredClone(f.order)];assert.equal(c.requisitionImageSaved(f.order),true);assert.equal(c.requisitionImagePages(f.order)[0].header.statusText,undefined);
});
test('fulfilled counts do not make an acknowledged requisition look unsaved but receipt, branch and note edits do',()=>{
 const f=fixture({saved:true}),c=f.context;f.order.items[0].shipped=2;f.order.status='done';assert.equal(c.requisitionImageSaved(f.order),true);
 for(const patch of [{deliveryDate:'2026-12-07'},{branch:'C'},{note:'เพิ่มหมายเหตุ'}]){
  const changed={...f.order,...patch};assert.equal(c.requisitionImageSaved(changed),false);
 }
});
test('sharing enforces branch ownership and excludes canceled or deleted requisitions',()=>{
 const f=fixture(),c=f.context;f.order.branch='C';assert.equal(c.requisitionImageOrder('NEW'),undefined);f.order.branch='B';
 for(const patch of [{status:'canceled'},{deletedAt:1},{hiddenFromSummary:true}]){Object.assign(f.order,patch);assert.equal(c.requisitionImageOrder('NEW'),undefined);f.order.status='pending';delete f.order.deletedAt;delete f.order.hiddenFromSummary}
 c.boot.user={role:'manager',canManageCentralEditAccess:false};assert.equal(c.requisitionImageOrder('NEW'),undefined);
 c.boot.user={role:'admin',canManageCentralEditAccess:true};assert.equal(c.requisitionImageOrder('NEW'),f.order);
});
test('retry saves the existing order and confirms only the acknowledged report data',async()=>{
 const f=fixture(),c=f.context;let saves=0,flushes=0;const messages=[];
 Object.assign(c,{branchViewReadOnly:()=>false,centralSaving:false,centralFailed:true,centralLastSaveError:'',save(){saves++},async flushCentral(){flushes++;c.centralBase.orders=[structuredClone(f.order)]},render(){},toast:m=>messages.push(m)});
 await c.retryRequisitionSave('NEW');
 assert.equal(saves,1);assert.equal(flushes,1);assert.equal(c.state.orders.length,1);assert.equal(c.state.orders[0].id,'NEW');assert.equal(c.centralFailed,false);assert.match(messages.at(-1),/เข้าเว็บกลางแล้ว/);
 await c.retryRequisitionSave('NEW');assert.equal(saves,1);
});
test('retry failure retains the same order and reports the cause without claiming success',async()=>{
 const f=fixture(),c=f.context,messages=[];
 Object.assign(c,{branchViewReadOnly:()=>false,centralSaving:false,centralFailed:true,centralLastSaveError:'ข้อมูลใหญ่เกินไป',save(){},async flushCentral(){c.centralFailed=true},render(){},toast:m=>messages.push(m)});
 await c.retryRequisitionSave('NEW');
 assert.equal(c.state.orders.length,1);assert.match(messages.at(-1),/ข้อมูลใหญ่เกินไป/);assert.match(messages.at(-1),/อย่าสร้างซ้ำ/);assert.equal(c.requisitionImageSaved(f.order),false);
});
