import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import ts from 'typescript';import {readFileSync} from 'node:fs';import * as delivery from './line-delivery.js';import * as sharing from './requisition-sharing.js';import * as errors from './line-errors.js';import * as security from './line-security.js';
const access = {exports: {}};
vm.runInNewContext(ts.transpileModule(readFileSync('worker/central-edit-access.ts', 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS},
}).outputText, {exports: access.exports});

function setup(api){let row=null,network=0;const main={branches:[{id:"b1",name:"ทดสอบ"}],products:[{id:"p1",name:"ข้าว",unit:"กิโลกรัม"}],orders:[],stock:[]};const env={GH_LINE_CONFIG_KEY:'test-server-key',DB:{prepare(sql){let args;return {bind(...v){args=v;return this},async first(){return args?.[0]==='main'?{body:JSON.stringify(main)}:row},async run(){if(sql.startsWith('INSERT')){if(row)return {meta:{changes:0}};row={body:args[1],version:1}}else{if(row.version!==args[2])return {meta:{changes:0}};row={body:args[0],version:row.version+1}}return {meta:{changes:1}}}}}}};let user={role:'admin'};const module={exports:{}};vm.runInNewContext(ts.transpileModule(readFileSync('worker/line.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:module.exports,require:id=>id==='./auth'?{sessionUser:async()=>user}:id==='./central-edit-access'?access.exports:id==='./line-errors.js'?errors:id==='./requisition-sharing.js'?{...sharing,listLineDeliveries:async()=>[],confirmLineDelivery:async(env,id)=>id.startsWith('line-new-order:')?sharing.confirmLineDelivery(env,id):null}:id==='./line-delivery.js'?{recentOrderAlerts:async()=>[],flushOrderAlerts:async()=>({sent:0,failed:0}),listLineDeliveries:async()=>[],confirmLineDelivery:async(_env,id)=>id==='line-new-order:TEST'?{id,status:'sent'}:null}:security,Request,Response,URL,Date,JSON,Uint8Array,crypto,AbortSignal,fetch:async(url,options)=>{network++;if(api)return api(url,options);return Response.json({userId:'U'+'f'.repeat(32),displayName:'TEST OA',basicId:'@test'})}});return {env,call:(path,body,origin='https://test.local')=>module.exports.lineRoute(new Request('https://test.local/api/line/'+path,{method:body?'POST':'GET',headers:body?{origin,'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined}),env),setConfig:async(value)=>{row={body:await security.sealLineConfig(value,env.GH_LINE_CONFIG_KEY),version:1}},setUser:u=>user=u,getRow:()=>row,network:()=>network,getMain:()=>JSON.stringify(main)}}
test('only owner with same origin can save LINE secrets; status never reveals credentials',async()=>{const s=setup();s.setUser({role:'branch'});assert.equal((await s.call('settings')).status,403);s.setUser({role:'admin'});assert.equal((await s.call('settings',{token:'x'.repeat(30),secret:'a'.repeat(32)},'https://evil.local')).status,403);assert.equal(s.network(),0);const token='a-real-looking-test-token',secret='a'.repeat(32),r=await s.call('settings',{token,secret});assert.equal(r.status,200);const text=await r.text();assert.equal(text.includes(token),false);assert.equal(text.includes(secret),false);assert.equal(s.getRow().body.includes(token),false);const result=await(await s.call('settings')).json();assert.equal(result.configured,true);assert.equal(result.automaticEnabled,false);assert.equal((await s.call('test',{})).status,400);assert.equal(s.network(),1);assert.equal((await s.call('pair',{})).status,200)});
test('push error exposes exact LINE status without secrets and leaves paired destination intact',async()=>{const token='keep-this-token-private',secret='a'.repeat(32),id='C'+'a'.repeat(32),s=setup(()=>Response.json({message:'You have reached your monthly limit.'},{status:429}));await s.setConfig({token,secret,target:{type:'group',id}});const response=await s.call('test',{}),data=await response.json();assert.equal(response.status,502);assert.equal(data.lineStatus,429);assert.match(data.error,/รายเดือน/);assert.equal(data.error.includes(token),false);const settings=await(await s.call('settings')).json();assert.equal(settings.target.type,'group');assert.equal(settings.lastTest,null)});
test('read-only diagnosis confirms bot group access and exhausted quota without any push',async()=>{const id='C'+'a'.repeat(32),bot='U'+'f'.repeat(32),calls=[],s=setup(url=>{calls.push(url);if(url.endsWith('/info'))return Response.json({userId:bot,displayName:'TEST OA'});if(url.endsWith('/summary'))return Response.json({groupName:'TEST GROUP'});if(url.endsWith('/consumption'))return Response.json({totalUsage:100});return Response.json({type:'limited',value:100})});await s.setConfig({token:'not-a-real-token',secret:'a'.repeat(32),bot:{userId:bot},target:{type:'group',id}});const result=await(await s.call('diagnostics',{})).json();assert.equal(result.results.find(r=>r.label==='กลุ่มปลายทาง').ok,true);assert.equal(result.results.find(r=>r.label==='โควตาข้อความ').ok,false);assert.match(result.results.find(r=>r.label==='โควตาข้อความ').detail,/เหลือ 0/);assert.equal(calls.some(url=>url.endsWith('/push')),false)});

test('chananchida can open LINE settings and create a cash group pairing code', async () => {
  const s = setup();
  await s.setConfig({token: 'test-token', secret: 'a'.repeat(32)});
  s.setUser({role: 'manager', email: 'other-manager'});
  assert.equal((await s.call('settings')).status, 403);
  assert.equal((await s.call('cash-pair', {})).status, 403);
  s.setUser({role: 'manager', email: 'chananchida'});
  assert.equal((await s.call('settings')).status, 200);
  assert.equal((await s.call('cash-pair', {}, 'https://evil.local')).status, 403);
  const paired = await s.call('cash-pair', {});
  assert.equal(paired.status, 200);
  assert.match((await paired.json()).pairCode, /^GH-CASH /);
  assert.equal(s.network(), 0);
});

test('branch trial is disabled in manual-share mode, validates auth and origin and never sends a message',async()=>{
 const s=setup(()=>assert.fail('manual share must not call LINE')),before=s.getMain();
 assert.equal((await s.call('order-trial',{items:[{id:'p1',qty:5.22}]})).status,403);
 s.setUser({role:'branch',branch:'b1'});
 assert.equal((await s.call('order-trial',{items:[{id:'p1',qty:5.22}]},'https://evil.local')).status,403);
 for(let attempt=0;attempt<2;attempt++){
  const r=await s.call('order-trial',{items:[{id:'p1',qty:5.22}]});assert.equal(r.status,409);assert.equal((await r.json()).mode,'manual-share');
 }
 assert.equal(s.network(),0);assert.equal(s.getMain(),before);
});

test('delivery queue and confirmation obey central privileges and confirmation requires the site origin',async()=>{
 const s=setup();
 const id='line-new-order:TEST';
 s.setUser({role:'branch',branch:'b1'});
 assert.equal((await s.call('deliveries')).status,403);
 assert.equal((await s.call('confirm-delivery',{id})).status,403);
 s.setUser({role:'admin'});
 assert.equal((await s.call('confirm-delivery',{id},'https://other.local')).status,403);
 assert.equal((await s.call('confirm-delivery',{})).status,400);
 assert.equal((await s.call('confirm-delivery',{id:'main'})).status,404);
 assert.deepEqual(await (await s.call('deliveries')).json(),{deliveries:[]});
 const result=await(await s.call('confirm-delivery',{id})).json();assert.equal(result.delivery.status,'manual-share');assert.equal(result.delivery.canSend,false);
 assert.equal(s.network(),0);
});
