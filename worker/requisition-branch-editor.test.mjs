import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const html=readFileSync('worker/portal.html','utf8');
const editorSource=html.slice(html.indexOf('function canEditCentralRequest('),html.indexOf('\nasync function saveRequestEditor('));
const changeSource=html.split('\n').find(line=>line.startsWith("document.addEventListener('change'")&&line.includes("e.target.id==='request-edit-branch'"));
function fixture(role){
 const order={id:'ORDER',branch:'B',status:'pending',deliveryDate:'2026-12-05',note:'เดิม',items:[{id:'P',qty:2,shipped:0,packed:0}],shipments:[]};
 const root={innerHTML:''},listeners={},calls=[];
 const context={boot:{user:{role,branch:'B'}},ui:{},state:{branch:'B',orders:[order],branches:[{id:'B',name:'เดิม'},{id:'C',name:'ใหม่'}],products:[]},clone:structuredClone,structuredClone,esc:x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),orderDate:o=>o.deliveryDate,shortOrderReference:id=>id,canEditRequest:()=>true,canCancelBranchRequest:()=>false,orderItemProduct:()=>({name:'สินค้า',unit:'ถุง'}),modalShell:(title,subtitle,body,footer)=>title+body+footer,validISODate:()=>true,toast(){},document:{getElementById:id=>id==='modal-root'?root:null,addEventListener:(type,fn)=>listeners[type]=fn,querySelectorAll:()=>[]},clearTimeout(){},centralTimer:0,centralFailed:false,centralQueued:null,centralSaving:false,flushCentral:async()=>{},AbortSignal,render(){},openOrder:id=>calls.push(id),centralStatus(){},fetch:async(url,options)=>{calls.push({url,input:JSON.parse(options.body)});return {ok:true,json:async()=>({state:{orders:[{...order,branch:'C'}]},version:2})}}};
 runInNewContext(editorSource+'\n'+changeSource+'\nopenRequestEditor("ORDER");',context);
 return {root,context,listeners,calls};
}
test('central editor selects the existing branch, changes it and sends the choice in the same save',async()=>{
 const f=fixture('admin');assert.match(f.root.innerHTML,/id="request-edit-branch"/);assert.match(f.root.innerHTML,/<option value="B" selected>เดิม<\/option>/);
 f.listeners.change({target:{id:'request-edit-branch',value:'C'}});assert.equal(f.context.ui.modal.branch,'C');
 await f.context.saveCentralRequestEditor('ORDER');
 assert.equal(f.calls[0].url,'/api/central/order-update');assert.equal(f.calls[0].input.branch,'C');assert.equal(f.calls[0].input.expected.branch,'B');assert.equal(f.calls[0].input.items[0].qty,2);assert.equal(f.calls[1],'ORDER');
});
test('branch requisition editor does not expose or accept a branch selector',()=>{
 const f=fixture('branch');assert.doesNotMatch(f.root.innerHTML,/request-edit-branch/);
 f.listeners.change({target:{id:'request-edit-branch',value:'C'}});assert.equal(f.context.ui.modal.branch,'B');
});
