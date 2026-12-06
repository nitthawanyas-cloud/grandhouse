import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {CLEAR_DATE,leftoverClearPreview,cancelLeftoverReports,protectCancelledReports,leftoverClearApi,leftoverItemApi} from './leftover-clear.js';
const user={id:'owner',role:'admin'},make=()=>({branches:[{id:'B',name:'สาขา'}],products:[{id:'P'}],orders:[],inventory:{n:100},dailyLeftovers:{B:{[CLEAR_DATE]:{items:{P:{qty:20,unit:'กรัม'}}},'2026-11-19':{items:{P:{qty:5}}}}},dailyProduction:{B:{[CLEAR_DATE]:{P:{status:'known',qty:3}}}},branchMade:{B:{[CLEAR_DATE]:[{id:'M',made:5,left:2}]}}});
test('owner-only preview; no changes without explicit POST confirmation',async()=>{const s=make(),before=structuredClone(s);assert.equal(leftoverClearPreview(s,user)[0].items,1);assert.deepEqual(s,before);for(const u of [{role:'branch'},{role:'manager'},{...user,trial:true},{...user,id:'trial-x'},{...user,centralEditsLocked:true}])assert.throws(()=>leftoverClearPreview(s,u));});
test('cancellation archives every original, only selected business day; zero is never fabricated',()=>{const s=make(),{next,rows}=cancelLeftoverReports(s,user,123);assert.equal(rows.length,1);const r=next.dailyLeftovers.B[CLEAR_DATE];assert.deepEqual(r.items,{});assert.equal(r.cancelledReports[0].before.items.P.qty,20);assert.equal(r.cancelledReports[0].before.branchMade[0].left,2);assert.equal(r.cancelledReports[0].before.production.P.qty,3);assert.equal(r.cancelledReports[0].actor,'owner');assert.deepEqual(next.dailyLeftovers.B['2026-11-19'],s.dailyLeftovers.B['2026-11-19']);for(const k of ['orders','inventory','products'])assert.deepEqual(next[k],s[k]);assert.equal(leftoverClearPreview(next,user).length,0);assert.deepEqual(cancelLeftoverReports(next,user).next,next);const bad=structuredClone(next);delete bad.dailyLeftovers.B[CLEAR_DATE].cancelledReports;assert.throws(()=>protectCancelledReports(next,bad));assert.doesNotThrow(()=>protectCancelledReports(next,structuredClone(next)));});
function mock(state){const db={state:structuredClone(state),version:10,backups:[]};db.prepare=q=>({q,bind(...args){this.args=args;return this},async first(){return {body:JSON.stringify(db.state),version:db.version}}});db.batch=async a=>{assert.match(a[0].q,/state-version|INSERT OR IGNORE/);const n=JSON.parse(a[1].args[0]);if(a[1].args[1]!==db.version)return [{meta:{changes:0}},{meta:{changes:0}}];db.backups.push(structuredClone(db.state));db.state=n;db.version++;return [{meta:{changes:1}},{meta:{changes:1}},{meta:{changes:1}}]};return db;}
const request=(v,method='POST')=>new Request('https://test/api/central/leftover-clear',{method,...(method==='POST'?{body:JSON.stringify(v)}:{})});
test('API preview is read only; invalid/stale requests do not mutate; confirmation backs up and repeat is inert',async()=>{const db=mock(make());assert.equal((await leftoverClearApi(request(null,'GET'),db,user)).status,200);assert.equal(db.backups.length,0);for(const input of [{date:CLEAR_DATE,version:9,confirm:'CANCEL_2026_11_18'},{date:'2026-11-19',version:10,confirm:'CANCEL_2026_11_18'},{date:CLEAR_DATE,version:10,confirm:'no'}])assert((await leftoverClearApi(request(input),db,user)).status>=400);assert.equal(db.version,10);const input={date:CLEAR_DATE,version:10,confirm:'CANCEL_2026_11_18'};assert.equal((await leftoverClearApi(request(input),db,user)).status,200);assert.equal(db.backups[0].dailyLeftovers.B[CLEAR_DATE].items.P.qty,20);assert.equal((await leftoverClearApi(request(input),db,user)).status,409);assert.equal((await leftoverClearApi(request({...input,version:11}),db,user)).status,200);assert.equal(db.backups.length,1);});
test('portal inline scripts compile',()=>{const html=fs.readFileSync(new URL('./portal.html',import.meta.url),'utf8');for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(m[1].trim())new vm.Script(m[1]);});

test('stale saved pages cannot resurrect identical cancelled data but new corrected input is allowed',()=>{const s=make(),{next}=cancelLeftoverReports(s,user,123),bad=structuredClone(next);bad.dailyLeftovers.B[CLEAR_DATE].items=structuredClone(s.dailyLeftovers.B[CLEAR_DATE].items);assert.throws(()=>protectCancelledReports(next,bad));bad.dailyLeftovers.B[CLEAR_DATE].items={P:{qty:7,unit:'กรัม',updatedAt:200}};assert.doesNotThrow(()=>protectCancelledReports(next,bad));bad.branchMade.B[CLEAR_DATE]=structuredClone(s.branchMade.B[CLEAR_DATE]);assert.throws(()=>protectCancelledReports(next,bad));});

test('central editors can correct or archive a single leftover without altering other data',async()=>{
 const db=mock(make()),manager={id:'staff',role:'manager'};
 const edit={action:'edit',kind:'central',date:CLEAR_DATE,branch:'B',id:'P',quantity:0,version:10};
 for(const restricted of [{role:'branch'},{...manager,centralEditsLocked:true},{...manager,trial:true}]){
  assert.equal((await leftoverItemApi(request(edit),db,restricted)).status,403);
 }
 assert.equal((await leftoverItemApi(request({...edit,quantity:-1}),db,manager)).status,400);
 assert.equal((await leftoverItemApi(request(edit),db,manager)).status,200);
 const item=db.state.dailyLeftovers.B[CLEAR_DATE].items.P;
 assert.equal(item.qty,0);
 assert.equal(item.confirmedAt,item.updatedAt);
 assert.equal((await leftoverItemApi(request(edit),db,manager)).status,409);
 assert.equal((await leftoverItemApi(request({...edit,action:'delete',version:11}),db,manager)).status,200);
 assert.equal((await leftoverItemApi(request({...edit,action:'delete',kind:'local',id:'M',version:12}),db,manager)).status,200);
 const day=db.state.dailyLeftovers.B[CLEAR_DATE];
 assert.deepEqual(day.items,{});
 assert.equal(day.cancelledReports[0].before.items.P.qty,0);
 assert.equal(day.cancelledReports[1].before.branchMade[0].left,2);
 assert.deepEqual(db.state.dailyProduction,make().dailyProduction);
 assert.deepEqual(db.state.inventory,make().inventory);
 assert.equal(db.state.dailyLeftovers.B['2026-11-19'].items.P.qty,5);
 const stale=structuredClone(db.state);
 stale.dailyLeftovers.B[CLEAR_DATE].items.P=item;
 assert.throws(()=>protectCancelledReports(db.state,stale));
});

test('branch report corrections are scoped to confirmed own rows and respect assigned transfers',async()=>{
 const seed=make();
 const day=seed.dailyLeftovers.B[CLEAR_DATE];
 day.items.P.updatedAt=10;
 day.items.P.confirmedAt=11;
 day.items.DRAFT={qty:2,updatedAt:12};
 seed.branchTransfers=[{from:'B',leftoverReportDate:CLEAR_DATE,status:'sent',items:[{id:'P',leftoverKind:'central',qty:3}]}];
 const db=mock(seed),branchUser={id:'member',role:'branch',branch:'B'};
 const view=(state,user)=>({dailyLeftovers:{[user.branch]:state.dailyLeftovers[user.branch]}});
 const edit={action:'edit',kind:'central',date:CLEAR_DATE,branch:'B',id:'P',quantity:5,version:10};
 const send=(input,user=branchUser)=>leftoverItemApi(request(input),db,user,view);
 assert.equal((await send({...edit,branch:'other'})).status,403);
 assert.equal((await send(edit,{...branchUser,trial:true})).status,403);
 assert.equal((await send({...edit,id:'DRAFT'})).status,409);
 assert.equal((await send({...edit,quantity:2})).status,409);
 assert.equal((await send({...edit,action:'delete'})).status,409);
 const response=await send(edit);
 assert.equal(response.status,200);
 assert.deepEqual(Object.keys((await response.json()).state),['dailyLeftovers']);
 assert.equal(db.state.dailyLeftovers.B[CLEAR_DATE].items.P.qty,5);
 assert.equal((await send({...edit,action:'delete',kind:'local',id:'M',version:11})).status,200);
 assert.equal(db.state.dailyLeftovers.B[CLEAR_DATE].cancelledReports[0].actor,'member');
 assert.deepEqual(db.state.branchMade.B[CLEAR_DATE],[]);
});
