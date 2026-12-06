import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html=readFileSync(new URL('./portal.html',import.meta.url),'utf8');
const between=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)+1));
const localCart=between('const branchCartKey=', 'const recoveryKey=');
const previewQuantity=between('function updatePreviewQuantity(', 'function backdatedTimingFields(');
const sharedDraft=between('function sharedOrderDraft(', 'function branchOrderPage(');
const draftActions=between("case 'clear-cart':", "case 'start-pick':");
const branchSubmit=between("case 'submit':", "case 'save-schedule':");
function device(storage,key='same-account:B01'){
 const shared={NOODLES:12,DISABLED:2};
 const context={
  window:{localStorage:{getItem:id=>storage.get(id),setItem:(id,value)=>storage.set(id,value)}},
  pendingKey:key,boot:{user:{role:'branch'}},state:{
   branch:'B01',drafts:{B01:shared},cart:structuredClone(shared),orderPrefs:{B01:{type:'normal'}},orders:[],
  },
  centralBase:{drafts:{B01:shared}},ui:{search:'',previewNote:''},Date,structuredClone,
  product:id=>({id,name:id,active:id!=='DISABLED'}),activeProduct:product=>product.active,
  invalidBranchUnitDraft:()=>false,clearBranchUnits(){},selectedRequisitionUnit:p=>({productUnit:p.unit}),
  countCart:()=>Object.keys(context.orderCart()).length,
  document:{getElementById:()=>null},render(){},toast(){},confirm:()=>true,shortOrderReference:id=>id,
  recordedCartOrder:()=>null,orderErrorCurrent:()=>'',orderPref:()=>context.state.orderPrefs.B01,
  resolveDepartment:()=> 'ครัวกลาง',ingredientSource:()=>null,entryId:()=> 'test-order',todayISO:()=> '2026-12-01',
  dayPlus:()=> '2026-12-02',isAdvance:()=>false,orderWarehouse:()=> 'central',
  sourceOf:()=> 'central',historicalEntry:()=>false,deliveryDateCurrent:()=> '2026-12-01',
  save:()=>{context.saved=structuredClone(context.state)},switchTab(){},flushCentral:async()=>{},
  centralFailed:false,centralQueued:null,centralSaving:false,
 };
 vm.createContext(context);
 vm.runInContext(localCart+'\n'+previewQuantity+'\n'+sharedDraft+'\nasync function use(action){switch(action){'+branchSubmit+draftActions+'}}',context);
 return context;
}

test('branch draft stays on the current browser and account even when shared state refreshes',()=>{
 const storage=new Map(),first=device(storage),second=device(new Map());
 assert.deepEqual(Object.keys(first.orderCart()),[]);
 first.setOrderQuantity('RICE',3);
 assert.equal(first.saved,undefined);
 assert.equal(device(storage).orderCart().RICE,3);
 assert.equal(device(storage,'other-account:B01').orderCart().RICE,undefined);
 assert.equal(second.orderCart().RICE,undefined);
 first.state={...first.state,cart:{NOODLES:20}};
 assert.equal(first.orderCart().NOODLES,undefined);
 assert.equal(first.orderCart().RICE,3);
});

test('legacy draft requires an explicit confirmation and is never added to an existing selection',async()=>{
 const branch=device(new Map());
 branch.confirm=()=>false;
 await branch.use('restore-shared-cart');
 assert.deepEqual(Object.keys(branch.orderCart()),[]);
 branch.confirm=()=>true;
 branch.setOrderQuantity('RICE',3);
 await branch.use('restore-shared-cart');
 assert.deepEqual(Object.keys(branch.orderCart()),['RICE']);
 await branch.use('clear-cart');
 await branch.use('restore-shared-cart');
 assert.deepEqual(Object.keys(branch.orderCart()),['NOODLES']);
 assert.equal(branch.orderCart().NOODLES,12);
});

test('sending a branch order uses only device quantities and clears only its local draft',async()=>{
 const storage=new Map(),branch=device(storage);
 branch.setOrderQuantity('RICE',3);
 await branch.use('submit');
 assert.equal(branch.saved.orders.length,1);
 assert.equal(branch.saved.orders[0].items.length,1);
 assert.equal(branch.saved.orders[0].items[0].id,'RICE');
 assert.equal(branch.saved.orders[0].items[0].qty,3);
 assert.equal(branch.saved.drafts.B01.NOODLES,12);
 assert.deepEqual(Object.keys(device(storage).orderCart()),[]);
});

test('review quantity edits update the device draft and submit the revised quantities',async()=>{
 const storage=new Map(),branch=device(storage);
 branch.setOrderQuantity('RICE',1);branch.setOrderQuantity('SPOONS',2);
 branch.ui.modal={type:'preview',itemIds:['RICE','SPOONS']};
 const rice={dataset:{qty:'RICE'},closest:()=>null},count={},submit={},changed=[];
 let valid=true;
 branch.document={
  getElementById:id=>id==='preview-item-count'?count:null,
  querySelector:()=>submit,
  querySelectorAll:selector=>selector==='[data-qty]'?[rice]:[{reportValidity:()=>valid}],
 };
 branch.refreshCartCount=()=>changed.push(branch.countCart());
 const edit=(id,value)=>branch.updatePreviewQuantity({dataset:{previewQty:id},value,validity:{valid}});
 valid=false;
 edit('RICE','-1');
 await branch.use('submit');
 assert.equal(branch.saved,undefined);
 assert.equal(branch.orderCart().RICE,1);
 valid=true;
 edit('RICE','0.75');edit('SPOONS','0');
 assert.equal(rice.value,0.75);
 assert.equal(count.textContent,1);
 assert.equal(submit.disabled,false);
 assert.equal(device(storage).orderCart().RICE,0.75);
 edit('RICE','0');
 assert.equal(submit.disabled,true);
 edit('RICE','0.75');
 await branch.use('submit');
 assert.equal(branch.saved.orders[0].items.length,1);
 assert.equal(branch.saved.orders[0].items[0].qty,0.75);
 assert.deepEqual(changed,[2,1,0,1]);
});
