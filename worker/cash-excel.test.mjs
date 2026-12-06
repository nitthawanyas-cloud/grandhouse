import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {cashExcelSheets,excelWorkbook} from './cash-excel.js';
const records=[{date:'2026-11-01',id:'B',name:'สาขา & <ทดสอบ>',status:'approved',source:'central-history',note:'=1+1',values:{cashSales:10000,transferSales:20000,splitSales:5000,lineManSales:10000,lineManFee:0,expenses:350,expenseLines:[{ref:'ข้าว',amount:200}]}},{date:'2026-11-02',id:'B',name:'สาขา',status:'submitted',values:{cashSales:20000,lineManSales:10000,expenses:0}}];
test('Excel totals match satang, stored net LINE MAN fee is preserved, expense remainder reconciles and source immutable',()=>{const prior=structuredClone(records),s=cashExcelSheets(records,{month:'2026-11',branch:'สาขา'});assert.deepEqual(records,prior);assert.equal(s.length,3);assert.equal(s[0].rows[1][7],0);assert.equal(s[0].rows[2][7],32.2);assert.equal(s[0].rows.at(-1)[9],3.5);assert.equal(s[0].rows.at(-1)[10],714.3);assert.equal(s[1].rows[2][3],1.5);assert.equal(s[1].rows.slice(1,-1).reduce((n,r)=>n+r[3],0),s[0].rows.at(-1)[9]);assert.equal(s[0].rows[1].at(-1),'=1+1');});
test('xlsx contains numeric cells, literal formula-like text and escaped XML without macros/formulas',()=>{const bytes=excelWorkbook(cashExcelSheets(records)),text=new TextDecoder().decode(bytes);assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x04034b50);assert(text.includes('inlineStr'));assert(text.includes('=1+1'));assert(text.includes('&amp; &lt;'));assert(!text.includes('<f>'));assert(!text.includes('vbaProject'));assert(text.includes('0.00')||text.includes('numFmtId="4"'));});
test('cash and finance page scripts compile',()=>{for(const name of ['cash-control.html','finance.html']){const html=fs.readFileSync(new URL('./'+name,import.meta.url),'utf8');for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(m[1].trim())new vm.Script(m[1]);}});
test('all branches export includes each branch, reconciled daily revenue and expense sheets, and branch subtotals',()=>{
 const all=[records[0],{...records[1],id:'C',name:'อีกสาขา',values:{cashSales:50000,expenses:1000}}];
 const [branches,income,expense,summary]=cashExcelSheets(all,{month:'2026-11',branch:'ทุกสาขา',allBranches:true});
 assert.equal(branches.name,'สรุปแยกสาขา');
 assert.equal(branches.rows.length,4);
 const second=branches.rows.find(row=>row[0]==='อีกสาขา');
 assert.equal(second[1],1);
 assert.equal(second[2],500);
 assert.equal(second[9],10);
 assert.equal(branches.rows.at(-1)[10],income.rows.at(-1)[10]);
 assert.equal(expense.rows.at(-1)[3],13.5);
 assert.deepEqual(summary.rows[2],['สาขา','ทุกสาขา']);
});
