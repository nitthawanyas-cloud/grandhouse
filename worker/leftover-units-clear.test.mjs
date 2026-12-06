import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';
const h=fs.readFileSync('worker/portal.html','utf8'),fn=n=>h.split('\n').find(l=>l.startsWith('function '+n+'('));
const record={confirmedAt:100,items:{saved:{qty:7,unit:'กรัม',updatedAt:90},zero:{qty:0,unit:'ขีด',updatedAt:80},new:{qty:3,unit:'ถ้วย',updatedAt:110}}},products=Object.keys(record.items).map(id=>({id,name:id,unit:'กล่อง'}));
const ctx={centralBase:{dailyLeftovers:{B:{'2026-12-02':structuredClone(record)}}},state:{branch:'B'},leftoverDate:'2026-12-02',leftoverRecord:()=>record,foodMenus:()=>products,productionRecord:()=>({}),dailyPins:()=>[],dailyShowAll:false,dailyShowSaved:false,centralFailed:false,centralQueued:null,esc:x=>String(x??''),productionControl:()=>''};vm.createContext(ctx);vm.runInContext(['leftoverConfirmed','compactFoodMenus','selectedLeftoverRows'].map(fn).join('\n'),ctx);
assert.deepEqual(Array.from(ctx.compactFoodMenus(),p=>p.id),['new']);assert.equal(record.items.saved.qty,7);assert.equal(record.items.zero.qty,0);
ctx.dailyShowSaved=true;assert.equal(ctx.compactFoodMenus().length,3);assert(ctx.selectedLeftoverRows().includes('value="กรัม"'));
ctx.dailyShowSaved=false;ctx.centralFailed=true;assert.deepEqual(Array.from(ctx.compactFoodMenus(),p=>p.id),['new']);ctx.centralFailed=false;ctx.dailyPins=()=>['saved'];assert(ctx.compactFoodMenus().some(p=>p.id==='saved'));
console.log('PASS confirmed rows hide without deletion, explicit zeros retained, failed saves remain visible, saved rows reopen with chosen units');
