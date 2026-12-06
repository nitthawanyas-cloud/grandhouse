import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

test('finance opens a read-only report with channel and date filters', async () => {
 const html=fs.readFileSync(new URL('./finance.html',import.meta.url),'utf8');
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 const nodes=new Map();
 const requests=[];
 const context={
  AbortSignal,
  document:{getElementById(id){
   if(!nodes.has(id))nodes.set(id,{value:'',addEventListener(){}});
   return nodes.get(id);
  }},
  fetch:async (url,options)=>{
   requests.push([url,options.method||'GET']);
   return {ok:true,json:async()=>({ledger:{allocations:[]},funds:[{id:'a',channel:'cash',branch:'a',branchName:'บ้านโจ้',month:'2026-11',round:'11',amount:10000,allocated:4000,remaining:6000}]})};
  }
 };
 await vm.runInNewContext(script,context);
 assert.deepEqual(requests,[['/api/central/finance','GET']]);
 assert.match(nodes.get('global-cards').innerHTML,/100\.00/);
 assert.doesNotMatch(nodes.get('global-cards').innerHTML,/60\.00/);
 assert.doesNotMatch(html,/<form|data-cancel=/);
 nodes.get('branch').value='other';
 nodes.get('branch').onchange();
 assert.doesNotMatch(nodes.get('global-cards').innerHTML,/100\.00/);
});
