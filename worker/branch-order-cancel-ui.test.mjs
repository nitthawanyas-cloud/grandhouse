import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('./portal.html',import.meta.url),'utf8');
const section=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)+1));

test('branch editor click opens confirmation and submits only after a second click',async()=>{
 const order={id:'ORDER',branch:'B01',status:'pending',items:[{id:'P1',qty:1}]};
 const editor={type:'edit-request',id:order.id};
 const makeButton=()=>({disabled:false,focus(){this.focused=true}});
 const trigger=makeButton(),keep=makeButton(),approve=makeButton();
 const prompt={hidden:true,querySelector:()=>keep};
 const error={hidden:true};
 const requests=[],messages=[];
 let onClick,accept=false;
 const context={
  boot:{user:{role:'branch',branch:order.branch}},branchViewReadOnly:()=>false,
  state:{orders:[order]},ui:{modal:editor},AbortSignal,branchViewSuffix:'',
  centralQueued:null,centralSaving:false,centralFailed:false,flushCentral:async()=>{},
  fetch:async(url,{method,body})=>{
   requests.push({url,method,body:JSON.parse(body)});
   return {ok:accept,json:async()=>accept?{order:{...order,status:'canceled',deletedAt:42}}:{error:'ลองอีกครั้ง'}};
  },
  render(){},toast:message=>messages.push(message),reloadCentral:async()=>{},
  document:{
   addEventListener(type,fn){assert.equal(type,'click');onClick=fn},
   getElementById:id=>id==='request-delete-confirmation'?prompt:error,
   querySelector:()=>trigger,querySelectorAll:()=>[keep,approve],
  },
 };
 const clickListener=source.split('\n').find(line=>line.startsWith("document.addEventListener('click',e=>{const t=e.target.closest('button');if(!t)"));
 vm.runInNewContext([
  section('function canEditRequest(','function canEditHistorical('),
  section('async function runAction(','// Event delegation keeps'),
  clickListener,
 ].join('\n'),context);
 const click=async action=>{
  onClick({target:{closest:()=>({dataset:{action,id:order.id},hasAttribute:()=>false})}});
  await new Promise(resolve=>setImmediate(resolve));
 };

 await click('confirm-delete-branch-request');
 assert.equal(requests.length,0);
 await click('delete-branch-request');
 assert.equal(prompt.hidden,false);
 assert.equal(trigger.hidden,true);
 assert.equal(keep.focused,true);
 assert.equal(requests.length,0);
 await click('keep-branch-request');
 assert.equal(prompt.hidden,true);
 assert.equal(trigger.hidden,false);
 await click('delete-branch-request');
 await click('confirm-delete-branch-request');
 assert.equal(error.hidden,false);
 assert.equal(error.textContent,'ลองอีกครั้ง');
 assert.equal(approve.disabled,false);
 assert.equal(context.state.orders[0].status,'pending');

 accept=true;
 await click('confirm-delete-branch-request');
 assert.deepEqual(requests,[1,2].map(()=>({url:'/api/central/branch-order-cancel',method:'POST',body:{id:order.id}})));
 assert.equal(context.state.orders[0].status,'canceled');
 assert.equal(context.ui.modal,null);
 assert.deepEqual(messages,['ลบใบเบิกทั้งใบแล้ว']);
});
