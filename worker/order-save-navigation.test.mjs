import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('./portal.html',import.meta.url),'utf8');
const start=html.indexOf('await flushCentral();if(backdated');
const finish=html.indexOf(';break}',start);
const completion=html.slice(start,finish+1);
for(const failed of [false,true])test('backdated completion stays on branch order list, failed='+failed,async()=>{
 const ctx={boot:{user:{role:"admin"}},centralBase:{orders:failed?[]:[{id:'saved-1'}]},ui:{tab:'mine',myFilter:'all'},state:{branch:'B01'},order:{id:'saved-1'},backdated:true,centralFailed:failed,centralQueued:failed?{}:null,centralSaving:false,flushCentral:async()=>{},shortOrderReference:id=>id,render:()=>{},toast:()=>{}};
 await vm.runInNewContext('(async()=>{'+completion+'})()',ctx);
 assert.equal(ctx.ui.tab,'mine');assert.equal(ctx.ui.myFilter,'all');assert.equal(ctx.state.branch,'B01');assert.equal(ctx.ui.lastClearedOrder,failed?undefined:'saved-1');
});
