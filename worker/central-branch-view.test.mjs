import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadWorker} from './test-worker-loader.mjs';

test('central accounts open actual branch pages using their existing session, and edit only the selected branch',async()=>{
 const main=JSON.parse(readFileSync(new URL('./seed.json',import.meta.url)));
 const [first,second]=main.branches;
 const product=main.products.find(p=>p.active!==false);
 const makeOrder=(id,branch)=>({id,branch,items:[{id:product.id,qty:1}],status:'pending',deliveryDate:'2026-11-26',created:1});
 main.orders=[makeOrder('A1',first.id),makeOrder('B1',second.id)];
 main.branchTransfers=[{id:'transfer',from:first.id,to:second.id,status:'sent',date:'2026-11-26',note:'',items:[{id:product.id,qty:2,receivedQty:null}]}];
 let locked=false, version=1, saved, acceptDuringCancel=false;
 const env={DB:{prepare(query){let args=[];return {
  bind(...values){args=values;return this},
  async first(){
   if(query.includes("id='main'"))return {body:JSON.stringify(main),version};
   if(args[0]==='central-manager-edit-access')return {body:JSON.stringify({enabled:!locked})};
   return null;
  },
  async run(){return {meta:{changes:1}}},
  async all(){return {results:[]}}
 }}}};
 const {central}=loadWorker('worker/central.ts',{
  './order-durability.js':{commitOrderState:async(_db,_old,next,prior,actor,details)=>{
   assert.equal(prior,version);
   if(acceptDuringCancel&&details?.action==='branch-order-cancel'){
    acceptDuringCancel=false;
    main.orders.find(o=>o.id==='A1').status='packing';
    version++;
    return {meta:{changes:0}};
   }
   saved={next,actor,details};
   version++;
   return {meta:{changes:1}};
  }},
  './auth':{auth:async()=>null,sessionUser:async req=>({
   admin:{id:'admin',role:'admin',email:'owner'},
   manager:{id:'manager',role:'manager',email:'manager'},
   branch:{id:'staff',role:'branch',branch:first.id},
   trial:{id:'trial-staff',role:'manager',trial:true},
  })[req.headers.get('test-account')]||null}
 });
 const call=(account,path,method='GET',body)=>central(new Request('https://test.local'+path,{method,headers:{origin:'https://test.local','test-account':account},body:body===undefined?undefined:JSON.stringify(body)}),env);
 const target='/portal?viewBranch='+second.id;
 assert.equal((await call('',target)).status,302);
 for(const role of ['branch','trial'])assert.equal((await call(role,target)).status,403);
 for(const role of ['admin','manager']){
  const page=await call(role,target);
  assert.equal(page.status,200);
  assert.equal(page.headers.get('set-cookie'),null);
  assert.match(await page.text(),/เปิดหน้าสาขา/);
  const response=await call(role,'/api/central/state?viewBranch='+second.id);
  const {user,state}=await response.json();
  assert.equal(user.id,role);
  assert.equal(user.centralBranchView,true);
  assert.equal(user.centralEditsLocked,false);
  assert.equal(user.trial,undefined);
  assert.deepEqual(state.orders.map(o=>o.id),['B1']);
 }
 assert.equal((await call('manager','/portal?viewBranch=missing')).status,404);
 const scopedState='/api/central/state?viewBranch='+second.id;
 const view=await (await call('manager',scopedState)).json();
 const request={version:view.version,state:view.state};
 locked=true;
 assert.equal((await call('manager',scopedState,'PUT',request)).status,403);
 assert.equal((await (await call('manager',scopedState)).json()).user.centralEditsLocked,true);
 locked=false;
 const cross=structuredClone(request);
 cross.state.orders.push(makeOrder('other',first.id));
 assert.equal((await call('manager',scopedState,'PUT',cross)).status,403);
 const transfer=request.state.branchTransfers[0];
 transfer.status='received';transfer.items[0].receivedQty=1;
 assert.equal((await call('manager',scopedState,'PUT',request)).status,200);
 assert.equal(saved.actor,'manager');
 assert.equal(saved.details.branch,second.id);
 assert.equal(saved.next.branchTransfers[0].receivedBy,'manager');
 assert.equal(saved.next.branchTransfers[0].items[0].receivedQty,1);
 assert.equal(saved.next.orders.length,2);
 assert.equal((await call('admin','/api/central/branch-leftover-item?viewBranch='+second.id,'POST',{branch:first.id})).status,403);
 assert.equal((await call('admin','/api/central/finance?viewBranch='+second.id)).status,403);
 const cash='/api/central/cash-control?date=2026-11-01&viewBranch='+second.id;
 const scoped=await (await call('manager',cash)).json();
 assert.deepEqual(scoped.branches.map(b=>b.id),[second.id]);
 assert.equal(scoped.user.centralBranchView,true);
 assert.equal((await call('admin',cash+'&branch='+first.id,'POST',{})).status,403);
 const restored=await (await call('admin','/api/central/state')).json();
 assert.equal(restored.user.role,'admin');
 assert.equal(restored.state.orders.length,2);
 const cancel='/api/central/branch-order-cancel';
 const scopedCancel=cancel+'?viewBranch='+second.id;
 assert.equal((await call('branch',cancel,'POST',{id:'B1'})).status,404);
 assert.equal((await call('admin',cancel,'POST',{id:'B1'})).status,403);
 locked=true;
 assert.equal((await call('manager',scopedCancel,'POST',{id:'B1'})).status,403);
 locked=false;

 main.orders[1].status='packing';
 assert.equal((await call('manager',scopedCancel,'POST',{id:'B1'})).status,409);
 main.orders[1].status='pending';
 const canceled=await call('manager',scopedCancel,'POST',{id:'B1'});
 assert.equal(canceled.status,200);
 assert.equal((await canceled.json()).order.status,'canceled');
 assert.equal(saved.details.action,'branch-order-cancel');
 assert.equal(saved.next.orders[0].status,'pending');
 assert.deepEqual(saved.next.orders[1].items,main.orders[1].items);
 assert.equal(saved.next.orders[1].statusBeforeDelete,'pending');
 main.orders=saved.next.orders;
 const canceledVersion=version;
 assert.equal((await call('manager',scopedCancel,'POST',{id:'B1'})).status,200);
 assert.equal(version,canceledVersion);
 acceptDuringCancel=true;
 assert.equal((await call('branch',cancel,'POST',{id:'A1'})).status,409);
 assert.equal(main.orders[0].status,'packing');
 main.orders[0].status='scheduled';
 assert.equal((await call('branch',cancel,'POST',{id:'A1'})).status,200);
 assert.equal(saved.next.orders[0].statusBeforeDelete,'scheduled');

});
