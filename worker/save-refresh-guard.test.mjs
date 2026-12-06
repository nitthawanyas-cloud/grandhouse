import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const html=fs.readFileSync('worker/portal.html','utf8');const line=html.split('\n').find(l=>l.startsWith('async function reloadCentral('));
let finishFetch;const queuedFetch=()=>new Promise(resolve=>{finishFetch=resolve});let renders=0;
const ctx={centralRefreshing:false,centralETag:null,portalFormDirty:false,state:{branch:'B',orders:[],value:'before'},centralVersion:1,centralQueued:null,centralSaving:false,centralFailed:false,ui:{tab:'home',modal:null},memberDrafts:new Map(),productEditorDirty:()=>false,document:{activeElement:{tagName:'BODY'},querySelector:()=>null},fetchCentral:queuedFetch,boot:{user:{id:'u',role:'branch',branch:'B',centralEditsLocked:false}},centralStatus(){},render(){renders++},structuredClone,toast(){},alert(){},JSON};vm.createContext(ctx);vm.runInContext(html.split('\n').find(l=>l.startsWith('function branchStatusView('))+'\n'+html.split('\n').find(l=>l.startsWith('function mergeCentral('))+'\n'+line,ctx);
const flight=ctx.reloadCentral(false);await ctx.reloadCentral(false);ctx.state.value='newly typed';ctx.centralQueued={value:'newly typed'};finishFetch({status:200,ok:true,headers:new Headers({etag:'fresh-tag'}),json:async()=>({version:2,user:ctx.boot.user,state:{branch:'B',orders:[],value:'old server'}})});await flight;assert.equal(ctx.state.value,'newly typed');assert.equal(renders,0);
ctx.centralQueued=null;const flight2=ctx.reloadCentral(false);ctx.state.value='changed without queued flag';finishFetch({status:200,ok:true,headers:new Headers({etag:'fresh-tag'}),json:async()=>({version:2,user:ctx.boot.user,state:{value:'old'}})});await flight2;assert.equal(ctx.state.value,'changed without queued flag');
const flight3=ctx.reloadCentral(false);finishFetch({status:200,ok:true,headers:new Headers({etag:'fresh-tag'}),json:async()=>({version:2,user:ctx.boot.user,state:{branch:'B',orders:[],value:'fresh'}})});await flight3;assert.equal(ctx.state.value,'fresh');assert.equal(renders,1);
const unchanged=ctx.reloadCentral(false);finishFetch({status:304,json(){throw Error('304 has no response body')}});await unchanged;assert.equal(renders,1);
const source=html.split('\n').find(l=>l.startsWith('function downloadCurrentBackup('));assert(!source.includes('fetch('));assert(!source.includes('removeItem('));assert(!source.includes('location.'));assert(source.includes('structuredClone(centralQueued||state)'));
console.log('PASS late automatic refresh cannot overwrite newly entered data; normal refresh works; backup is copy-only');

// A branch can view updates from another device without clearing its local form draft.
ctx.centralBase=structuredClone(ctx.state);
ctx.state.localDraft='keep this';
ctx.portalFormDirty=true;
ctx.ui.tab='order';
assert.equal(ctx.branchStatusView(),false);
await ctx.reloadCentral(false);
assert.equal(ctx.centralVersion,2);
ctx.ui.tab='tracking';
const tracking=ctx.reloadCentral(false);
finishFetch({status:200,ok:true,headers:new Headers({etag:'next'}),json:async()=>({version:3,user:ctx.boot.user,state:{branch:'B',orders:[{id:'other-device',status:'pending'}],value:'fresh'}})});
await tracking;
assert.deepEqual(ctx.state.orders,[{id:'other-device',status:'pending'}]);
assert.equal(ctx.state.localDraft,'keep this');
assert.equal(ctx.portalFormDirty,true);
assert.equal(ctx.centralVersion,3);
