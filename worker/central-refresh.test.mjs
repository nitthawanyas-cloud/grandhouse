import test from 'node:test';
import assert from 'node:assert/strict';
import {loadWorker} from './test-worker-loader.mjs';

test('conditional state responses use metadata without a full body and change with branch and permissions',async()=>{
 let locked=false,version=7,bodyReads=0;
 const state={orders:[{id:'A1',branch:'A'},{id:'B1',branch:'B'}],branches:[]};
 const env={DB:{prepare(query){return {async first(){
  if(query==='SELECT version FROM documents WHERE id=\'main\'')return {version};
  bodyReads++;
  return {version,body:JSON.stringify(state)};
 }}}}};
 const {central}=loadWorker('worker/central.ts',{
  './auth':{auth:async()=>null,sessionUser:async req=>req.headers.has('test-role')?{
   id:'staff',role:req.headers.get('test-role'),branch:req.headers.get('test-branch')
  }:null},
  './central-edit-access':{canManageCentralEditAccess:()=>false,centralEditsLocked:async()=>locked}
 });
 const read=(role,branch,tag)=>central(new Request('https://test.local/api/central/state',{
  headers:{'test-role':role,'test-branch':branch,...(tag?{'if-none-match':tag}:{})}
 }),env);
 let response=await read('branch','A');
 assert.deepEqual((await response.json()).state.orders.map(o=>o.id),['A1']);
 const a=response.headers.get('etag');
 assert.ok(a);
 assert.equal((await read('branch','A',a)).status,304);
 assert.equal(bodyReads,1);
 response=await read('branch','B',a);
 assert.deepEqual((await response.json()).state.orders.map(o=>o.id),['B1']);
 const manager=await read('manager','',a);
 locked=true;
 response=await read('manager','',manager.headers.get('etag'));
 assert.equal(response.status,200);
 assert.equal((await response.json()).user.centralEditsLocked,true);
 version++;
 assert.equal((await read('branch','A',a)).status,200);
 assert.equal((await central(new Request('https://test.local/api/central/state',{headers:{'if-none-match':a}}),env)).status,401);
});
