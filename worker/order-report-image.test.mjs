import assert from 'node:assert/strict';
import test from 'node:test';
import {departmentOrderReportPages,drawOrderReportPage,orderReportPages} from './order-report-image.js';

test('all rows remain grouped and fit the maximum number of LINE images',()=>{
 const groups=['อาหารสำเร็จรูป','วัตถุดิบ','แพ็กเกจจิ้ง','ของใช้และเครื่องดื่ม'];
 const rows=Array.from({length:691},(_,id)=>({id,group:groups[id%groups.length]}));
 const pages=orderReportPages(rows,groups);
 assert.equal(pages.length,5);
 assert.deepEqual(pages.flat().map(row=>row.id),groups.flatMap(group=>rows.filter(row=>row.group===group).map(row=>row.id)));
 assert.equal(orderReportPages(rows.slice(0,6),groups).length,1);
});

test('image renders the type heading, order reference, and full quantities within the canvas',()=>{
 const drawn=[];
 const ctx={measureText:text=>({width:text.length*11}),fillRect(){},fillText(text,x,y){drawn.push({text,x,y})}};
 const canvas={getContext:()=>ctx,toDataURL:()=> 'data:image/jpeg;base64,/9j/AA=='};
 const prior=globalThis.document;
 globalThis.document={createElement:()=>canvas};
 try{
  const image=drawOrderReportPage({branch:'เพลา',reference:'88C38CEE',count:2,date:'2 ธ.ค. 2569',warehouse:'คลังกลาง',advance:true},[
   {group:'วัตถุดิบ',tone:1,name:'ชื่อสินค้ายาว '.repeat(8),quantity:'12.5 กิโลกรัม'},
   {group:'แพ็กเกจจิ้ง',tone:2,name:'กล่อง',quantity:'24 แพ็ค'},
  ],2,3);
  assert.equal(canvas.width,560);
  assert.ok(canvas.height>0);
  assert.match(image,/^data:image\/jpeg/);
  assert.ok(drawn.some(row=>row.text.includes('88C38CEE')));
  assert.ok(drawn.some(row=>row.text==='วัตถุดิบ'));
  assert.ok(drawn.some(row=>row.text==='แพ็กเกจจิ้ง'));
  assert.ok(drawn.some(row=>row.text==='12.5 กิโลกรัม'));
  assert.ok(drawn.some(row=>row.text==='24 แพ็ค'));
  assert.ok(drawn.every(({text,x,y})=>x>=24&&x+ctx.measureText(text).width<=536&&y<canvas.height));
 }finally{globalThis.document=prior}
});

test('prepared foods stay on their own department pages',()=>{
 const group='อาหารสำเร็จรูป';
 const rows=Array.from({length:25},()=>({group,department:'ห้องอาหาร'}));
 const pages=departmentOrderReportPages([...rows,{group,department:'ห้องของหวาน'},{group:'วัตถุดิบ'}],[]);
 assert.deepEqual(pages.map(p=>[p.department,p.rows.length,p.count]),[
  ['ห้องอาหาร',24,25],['ห้องอาหาร',1,25],['ห้องของหวาน',1,1],[undefined,1,1],
 ]);
 assert.ok(pages[1].rows.every(row=>row.group==='ห้องอาหาร'));
});

test('shared images keep the product and quantity in separate columns at chat preview size',()=>{
 const drawn=[];
 const ctx={
  measureText(text){return {width:[...text].length*Number(this.font.match(/(\d+)px/)[1])*.43}},
  fillRect(){},
  scale(x,y){assert.equal(x,1.5);assert.equal(y,1.5)},
  fillText(text,x,y){drawn.push({text,x,y,size:Number(this.font.match(/(\d+)px/)[1]),width:this.measureText(text).width})},
 };
 const canvas={getContext:()=>ctx,toDataURL:()=> 'data:image/jpeg;base64,/9j/AA=='};
 const prior=globalThis.document;
 globalThis.document={createElement:()=>canvas};
 try{
  drawOrderReportPage({branch:'สันทรายหลวง',reference:'294B8288',count:2,date:'4 ธ.ค. 2569',warehouse:'คลังกลาง'},[
   {group:'วัตถุดิบ',name:'ซาลาเปาไส้หมูสับไข่เค็ม(พ)',quantity:'12.5 กิโลกรัม'},
   {group:'วัตถุดิบ',name:'พริกขี้หนูสด',quantity:'2 แพ็ค'},
  ],1,1,{shared:true});
  assert.equal(canvas.width,840);
  assert.equal(drawn[0].text,'ใบเบิก · สันทรายหลวง');
  assert.match(drawn[1].text,/4 ธ.ค. 2569/);
  const product=drawn.find(row=>row.text==='ซาลาเปาไส้หมูสับไข่เค็ม(พ)');
  const amount=drawn.find(row=>row.text==='12.5 กิโลกรัม');
  assert.ok(product&&amount);
  assert.equal(product.size,amount.size);
  assert.equal(product.y,amount.y);
  assert.ok(product.x+product.width<amount.x);
  assert.equal(amount.x+amount.width,526);
 }finally{globalThis.document=prior}
});

test('unacknowledged exports visibly print the pending-save warning into every image',()=>{
 const drawn=[];
 const ctx={measureText:text=>({width:text.length*9}),fillRect(){},scale(){},fillText(text,x,y){drawn.push({text,x,y})}};
 const canvas={getContext:()=>ctx,toDataURL:()=> 'data:image/jpeg;base64,/9j/AA=='};
 const previous=globalThis.document;globalThis.document={createElement:()=>canvas};
 try{
  drawOrderReportPage({branch:'แกรนด์ปาร์ค',count:1,date:'6 ธ.ค. 2569',statusText:'รอบันทึกเข้าเว็บกลาง · โปรดตรวจใบเบิกในระบบอีกครั้ง'},[{group:'ห้องอาหาร',name:'ข้าว',quantity:'2 กล่อง'}],1,1,{shared:true});
  const warning=drawn.find(row=>row.text.startsWith('รอบันทึกเข้าเว็บกลาง'));const item=drawn.find(row=>row.text==='ข้าว');
  assert.ok(warning&&item);assert.ok(warning.y<item.y);assert.ok(drawn.every(row=>row.y<canvas.height));
 }finally{globalThis.document=previous}
});
