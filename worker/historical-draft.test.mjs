import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('./portal.html', import.meta.url), 'utf8');
const helpers = html.slice(html.indexOf('function readHistoricalDrafts('), html.indexOf('function historicalDraftPanel('));
function fixture() {
 const storage = new Map();
 const c = {
  storage, pendingKey:'account:admin', centralReady:true, historicalDraftReady:true,
  boot:{user:{role:'admin'}}, centralBase:{orders:[]},
  state:{branch:'B',cart:{P:2},drafts:{},orderPrefs:{B:{type:'backdated',date:'2026-12-04',source:'central'}}},
  ui:{tab:'order',modal:null,previewNote:'ส่งรอบเช้า'}, branchViewReadOnly:()=>false,
  window:{localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}},
  structuredClone, Date, sourceOf:o=>o?.source||'central', centralStatus:s=>{c.status=s},
  render(){},renderRequestEditor(){c.editorRendered=true},capturePortalForm(){},portalFormDirty:false
 };
 vm.createContext(c);vm.runInContext(helpers,c);return c;
}
test('historical drafts retain six distinct revisions with dates, quantities and notes, isolated by branch',()=>{
 const c=fixture();
 for(let i=1;i<=8;i++){c.state.cart.P=i;c.ui.previewNote='note '+i;c.checkpointHistoricalDraft()}
 let drafts=c.readHistoricalDrafts();assert.equal(drafts.length,6);assert.equal(drafts[0].cart.P,8);assert.equal(drafts[5].cart.P,3);
 assert.equal(drafts[0].pref.date,'2026-12-04');assert.equal(drafts[0].note,'note 8');
 assert.equal(new Set(drafts.map(d=>d.at)).size,6);c.checkpointHistoricalDraft();assert.equal(c.readHistoricalDrafts().length,6);
 c.state.branch='C';c.state.orderPrefs.C={type:'backdated',date:'2026-12-03'};c.state.cart={Q:5};c.checkpointHistoricalDraft();
 assert.equal(c.readHistoricalDrafts()[0].cart.Q,5);assert.equal(c.readHistoricalDrafts('B')[0].cart.P,8);
});
test('a damaged primary draft recovers from its separate backup',()=>{
 const c=fixture();c.checkpointHistoricalDraft();c.state.cart.P=4;c.checkpointHistoricalDraft();
 c.storage.set(c.pendingKey+':historical-draft:B','corrupt');assert.equal(c.readHistoricalDrafts()[0].cart.P,2);
});
test('refresh restores an uncommitted cart, receipt date and note without overwriting existing work',()=>{
 const c=fixture();c.checkpointHistoricalDraft();c.state.cart={};c.state.orderPrefs.B={type:'normal'};c.ui.previewNote='';
 c.restoreLatestHistoricalDraft();assert.equal(c.state.cart.P,2);assert.equal(c.state.orderPrefs.B.date,'2026-12-04');assert.equal(c.ui.previewNote,'ส่งรอบเช้า');
 c.state.cart={Q:7};c.restoreLatestHistoricalDraft();assert.equal(c.state.cart.Q,7);assert.equal(c.state.cart.P,undefined);
});
test('a server-acknowledged draft is not automatically restored as a new order',()=>{
 const c=fixture();c.checkpointHistoricalDraft();c.centralBase.orders=[{branch:'B',historicalFulfilled:true,status:'done',deliveryDate:'2026-12-04',source:'central',items:[{id:'P',qty:2}]}];
 c.state.cart={};c.restoreLatestHistoricalDraft();assert.equal(Object.keys(c.state.cart).length,0);
});
test('historical edit drafts preserve quantities and date while clearing only transient saving flags',()=>{
 const c=fixture();c.ui.modal={type:'edit-request',id:'ORDER',historical:true,central:true,date:'2026-12-03',items:[{id:'P',qty:9}],saving:true,error:'offline'};
 c.checkpointHistoricalDraft();const d=c.readHistoricalDrafts()[0];assert.equal(d.editor.items[0].qty,9);assert.equal(d.editor.date,'2026-12-03');assert.equal(d.editor.saving,false);
 c.ui.modal=null;c.applyHistoricalDraft(d);assert.equal(c.ui.modal.id,'ORDER');assert(c.editorRendered);
});
test('read-only and branch accounts never write historical draft checkpoints; startup never replaces drafts',()=>{
 for(const mutate of [c=>c.boot.user.role='branch',c=>c.branchViewReadOnly=()=>true,c=>c.historicalDraftReady=false]){
  const c=fixture();mutate(c);c.checkpointHistoricalDraft();assert.equal(c.storage.size,0);
 }
});
test('storage failure is visible and retains the in-memory entries',()=>{
 const c=fixture();c.window.localStorage.setItem=()=>{throw Error('quota')};c.checkpointHistoricalDraft();assert(c.status.includes('เก็บร่างย้อนหลังในเครื่องไม่ได้'));assert.equal(c.state.cart.P,2);
});
test('failed historical submission retains the form and retry confirms the same order before clearing',async()=>{
 const c=fixture();c.state.orders=[];c.boot.user.email='manager';let online=false;
 Object.assign(c,{
  document:{getElementById:()=>null},invalidBranchUnitDraft:()=>false,orderPref:()=>c.state.orderPrefs.B,
  orderErrorCurrent:()=>'',orderCart:()=>c.state.cart,activeProduct:()=>true,product:()=>({name:'ข้าว',cost:12}),
  selectedRequisitionUnit:()=>({productUnit:'กล่อง'}),resolveDepartment:()=> 'ครัวกลาง',ingredientSource:()=> 'central',
  entryId:()=> 'unique',todayISO:()=> '2026-12-05',prettyDay:d=>d,historicalEntry:()=>true,orderWarehouse:()=> 'central',
  save:()=>{c.centralQueued=structuredClone(c.state)},switchTab:tab=>{c.ui.tab=tab;c.ui.modal=null},
  toast:s=>{c.lastToast=s},shortOrderReference:id=>id,
  flushCentral:async()=>{if(online){c.centralBase=structuredClone(c.state);c.centralQueued=null;c.centralFailed=false}else c.centralFailed=true},
  centralQueued:null,centralFailed:false,centralSaving:false
 });
 const singleLine=n=>html.split('\n').find(line=>line.startsWith('function '+n+'('));
 vm.runInContext(['recordedCartOrder','resetRecordedCart'].map(singleLine).join('\n'),c);
 const action=html.slice(html.indexOf("case 'submit':"),html.indexOf("case 'save-schedule':"));
 const run=()=>vm.runInContext("(async()=>{switch('submit'){"+action+"}})()",c);
 await run();assert.equal(c.state.orders.length,1);assert.equal(c.state.cart.P,2);assert.equal(c.state.orderPrefs.B.date,'2026-12-04');assert.equal(c.ui.previewNote,'ส่งรอบเช้า');assert(c.lastToast.includes('ยังไม่บันทึก'));
 const id=c.state.orders[0].id;online=true;await run();assert.equal(c.state.orders.length,1);assert.equal(c.centralBase.orders[0].id,id);assert.equal(Object.keys(c.state.cart).length,0);assert.equal(c.state.orderPrefs.B.date,'');assert(c.lastToast.includes('เข้าส่วนกลางแล้ว'));
});
