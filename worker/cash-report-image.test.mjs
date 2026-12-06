import assert from 'node:assert/strict';
import {cashImageModel,drawCashReportImage} from './cash-report-image.js';
import {validCashImage,cashReportAsset} from './cash-report-assets.js';
const model=cashImageModel('ภูดอย','2026-11-17',{actor:'เพ้นท์',values:{cashSales:962100,transferSales:866700,splitSales:109300,expenses:11500,expenseLines:[{ref:'ข้าว',amount:7500},{ref:'น้ำแข็ง',amount:4000}],counted:300000,currentFloat:300000,envelope:962100}});
assert.equal(model.net,'19,266.00 บาท');assert.equal(model.remittance,'9,506.00 บาท');assert.equal(model.rows.length,3);assert(!JSON.stringify(model.rows).includes('LINE MAN'));assert.equal(model.expenseRows.length,2);
const empty=cashImageModel('B','day',{values:{}});assert.equal(empty.rows.length,0);assert.equal(empty.expenseRows.length,0);assert.equal(empty.expenses,null);
const online=cashImageModel('เพลา','day',{values:{lineManSales:10000,expenses:0}});assert(online.rows.some(r=>r.value==='-32.20 บาท'));assert.equal(online.net,'67.80 บาท');
assert(!validCashImage('https://external'));assert(!validCashImage('data:image/svg+xml;base64,abc'));assert(validCashImage('data:image/jpeg;base64,/9j/AA=='));
const drawn=[];const ctx={measureText:s=>({width:s.length*15}),fillRect:()=>{},fillText:(s,x,y)=>drawn.push([s,x,y,ctx.textAlign,ctx.measureText(s).width]),beginPath:()=>{},moveTo:()=>{},lineTo:()=>{},stroke:()=>{}};let canvas;
globalThis.document={fonts:{ready:Promise.resolve()},createElement:()=>canvas={getContext:()=>ctx,toDataURL:()=> 'data:image/jpeg;base64,/9j/AA=='}};
await drawCashReportImage(model);assert(drawn.every(([,x,y])=>y<canvas.height));assert(drawn.some(([s])=>s==='19,381.00 บาท'));assert(drawn.some(([s])=>s==='ยอดรวมก่อนหักค่าใช้จ่าย'));assert(!drawn.some(([s])=>s==='ยอดรวมสุทธิ หลังค่าใช้จ่าย'));assert(!drawn.some(([s])=>s.includes('LINE MAN')));
const response=await cashReportAsset(new Request('https://test/cash-report-images/12345678-1234-1234-1234-123456789abc.jpg'),{DB:{prepare:()=>({bind:()=>({first:async()=>({body:JSON.stringify({image:'/9j/AA==',createdAt:Date.now()})})})})}});assert.equal(response.headers.get('content-type'),'image/jpeg');assert.equal(response.status,200);assert.equal((await response.arrayBuffer()).byteLength,4);
assert.equal((await cashReportAsset(new Request('https://test/cash-report-images/bad'),{})).status,404);
console.log('PASS precise image totals, omitted zero channels, expense details, GP, safe raster assets and layout bounds');

const countedDifferent=cashImageModel('ภูดอย','2026-11-17',{values:{cashSales:962100,transferSales:866700,splitSales:109300,expenses:11500,counted:1924200,envelope:962100,currentFloat:300000}});assert.equal(countedDifferent.remittance,'9,506.00 บาท');

assert.equal(model.totalBeforeExpenses,"19,381.00 บาท");assert.equal(online.totalBeforeExpenses,"67.80 บาท");

drawn.length=0;
const expenses=Array.from({length:12},(_,i)=>({ref:i===0?'ชื่อค่าใช้จ่ายยาว '.repeat(8):'รายการ '+i,amount:11000}));
const branch=cashImageModel('ท่ารั้ว','2026-12-01',{actor:'ผู้ส่ง',status:'approved',values:{
 cashSales:332200,transferSales:529000,currentFloat:300000,expenses:132100,expenseLines:expenses,closeMode:'summary',
}});
assert.equal(branch.expenseRows.length,13);
assert.equal(branch.expenseRows.at(-1).value,'1.00 บาท');
await drawCashReportImage(branch);
assert.ok(drawn.some(([value])=>value==='3,322.00 บาท'));
assert.ok(drawn.some(([value])=>value==='5,290.00 บาท'));
assert.ok(drawn.some(([value])=>value==='3,000.00 บาท'));
assert.ok(drawn.some(([value])=>value==='รายการ 11'));
assert.ok(drawn.every(([,x,y,align,width])=>align==='left'&&x>=56&&x+width<=944&&y+24<canvas.height));
const footer=drawn.at(-1);
assert.ok(canvas.height-footer[2]<75);
