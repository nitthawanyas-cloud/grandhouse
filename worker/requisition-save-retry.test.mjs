import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync('worker/portal.html','utf8');
const source=html.slice(html.indexOf('async function saveCentralRequestEditor('),html.indexOf('\nasync function saveRequestEditor('));
function fixture({historical=true,failed=true,retryFails=false,serverFails=false}={}){
 const editor={type:'edit-request',id:'A',central:true,historical,items:[{id:'P',qty:7}],note:'เก็บหมายเหตุ',date:'2026-12-03',branch:'C',expected:{id:'A',status:'done',branch:'B'}};
 const fields=[{disabled:false},{disabled:true}],message={},events=[];
 const context={validISODate:()=>true,ui:{modal:editor},centralTimer:0,centralFailed:failed,centralQueued:failed?{orders:[{id:'pending'}]}:null,centralSaving:false,centralLastSaveError:'',state:{branch:'B'},centralVersion:1,centralBase:{},AbortSignal,structuredClone,clearTimeout(){},toast(){},render(){},openOrder(){},centralStatus(){},document:{querySelectorAll:()=>fields,getElementById:()=>message}};
 context.flushCentral=async()=>{events.push('flush');if(context.centralFailed)return;if(retryFails){context.centralFailed=true;context.centralLastSaveError='อินเทอร์เน็ตขัดข้อง';return}context.centralQueued=null};
 context.fetch=async(url,options)=>{events.push(url);const data=JSON.parse(options.body);assert.equal(data.items[0].qty,7);assert.equal(data.note,'เก็บหมายเหตุ');assert.equal(data.branch,'C');assert.equal(context.centralQueued,null);assert.equal(context.centralFailed,false);return {ok:!serverFails,json:async()=>serverFails?{error:'ใบเบิกถูกแก้จากอีกเครื่อง'}:{state:{branch:'server',drafts:{B:{}}},version:2}}};
 const save=runInNewContext(source+';saveCentralRequestEditor',context);
 return {context,editor,fields,message,events,save};
}
test('historical edit retries a previously failed queued save before committing the edit',async()=>{
 const f=fixture();await f.save('A');
 assert.deepEqual(f.events,['flush','flush','/api/central/order-history-update']);assert.equal(f.context.centralVersion,2);assert.equal(f.context.state.branch,'B');assert.equal(f.context.ui.modal,null);assert.equal(f.fields[0].disabled,false);assert.equal(f.fields[1].disabled,true);
});
test('a repeated pending-save failure preserves all editor data and shows its actual cause',async()=>{
 const f=fixture({retryFails:true});await f.save('A');
 assert.deepEqual(f.events,['flush','flush']);assert.equal(f.context.ui.modal,f.editor);assert.equal(f.editor.items[0].qty,7);assert.equal(f.editor.note,'เก็บหมายเหตุ');assert.equal(f.editor.branch,'C');assert.equal(f.editor.saving,false);assert.match(f.message.textContent,/อินเทอร์เน็ตขัดข้อง/);assert.equal(f.message.hidden,false);assert.ok(f.context.centralQueued);assert.equal(f.fields[0].disabled,false);
});
test('normal edits use their original endpoint and preserve a server conflict for review',async()=>{
 const f=fixture({historical:false,failed:false,serverFails:true});await f.save('A');
 assert.deepEqual(f.events,['flush','/api/central/order-update']);assert.equal(f.context.ui.modal,f.editor);assert.equal(f.editor.error,'ใบเบิกถูกแก้จากอีกเครื่อง');assert.equal(f.editor.expected.status,'done');assert.equal(f.editor.branch,'C');assert.equal(f.editor.expected.branch,'B');
});
