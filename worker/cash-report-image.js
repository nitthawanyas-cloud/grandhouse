export function cashImageModel(branch,day,event){
 if(event.source==='central-count'){
  const v=event.values||{},m=n=>((n||0)/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
  return {branch,day,actor:event.countedBy||event.actor,reviewer:event.actor,delegated:true,status:event.corrected?'ยอดแก้ไข · ส่วนกลางยืนยันแล้ว':'ส่วนกลางตรวจนับและยืนยันแล้ว',rows:[['ยอดขายเงินสด',v.cashSales],['ยอดขายเงินโอน',v.transferSales],['Grab',v.grabSales],['LINE MAN',v.lineManSales],['ค่าธรรมเนียมแพลตฟอร์ม',-(v.platformFees||0)]].filter(([,n])=>n!==undefined).map(([label,n])=>({label,value:m(n)})),expenseRows:(v.expenseLines||[]).map(l=>({label:l.ref,value:m(l.amount)})),cashRows:[['เงินสดที่ส่วนกลางได้รับ',v.counted],['เงินทอนต้นวัน',v.float],['เงินสดนำฝาก',v.depositCash]].map(([label,n])=>({label,value:m(n)})),gross:m(v.grossSales),totalBeforeExpenses:m((v.grossSales||0)-(v.platformFees||0)),net:m((v.grossSales||0)-(v.platformFees||0)-(v.expenses||0)),expenses:m(v.expenses),remittance:m(v.depositCash)};
 }
 const v=event.values||{},n=k=>Number(v[k])||0,money=x=>(x/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
 const gross=n('cashSales')+n('transferSales')+n('splitSales')+n('grabSales')+n('lineManSales'),fee=v.lineManFee??Math.round(n('lineManSales')*.322);
 const rows=[['เงินสด',n('cashSales')],['ยอดเงินโอน',n('transferSales')],['60/40',n('splitSales')],['Grab',n('grabSales')],['LINE MAN ก่อนหัก',n('lineManSales')],['ค่าธรรมเนียม LINE MAN',-fee]].filter(([,amount])=>amount!==0).map(([label,amount])=>({label,value:money(amount)}));
 const expenses=(v.expenseLines||[]).filter(l=>l.amount>0);
 const expenseRows=expenses.map(l=>({label:l.ref||'ค่าใช้จ่าย',value:money(l.amount)}));
 const remainder=n('expenses')-expenses.reduce((sum,line)=>sum+Number(line.amount),0);
 if(remainder>0)expenseRows.push({label:expenses.length?'ค่าใช้จ่ายที่ไม่ได้แยกรายการ':v.expenseRef||'ค่าใช้จ่ายรวม',value:money(remainder)});
 const remittance=n('cashSales')-n('expenses');
 const cashRows=[['เงินทอนที่กันไว้',v.currentFloat??n('nextFloat')],['เงินสดในลิ้นชัก',v.closeMode==='summary'?0:n('counted')],['เงินเก็บเข้าซองระหว่างวัน',n('envelope')]].filter(([,amount])=>amount!==0).map(([label,amount])=>({label,value:money(amount)}));
 return {branch,day,actor:String(event.submittedBy||event.actor||'').slice(0,80),reviewer:event.status==='approved'?String(event.actor||'').slice(0,80):'',delegated:event.approvedByCentral===true,status:event.source==='central-summary'?'ส่วนกลางบันทึกยอดแล้ว':event.status==='approved'?'ยืนยันยอดแล้ว':event.action==='adjust'?'แก้ไขยอด · รอยืนยัน':'ส่งยอดแล้ว · รอยืนยัน',rows,expenseRows,cashRows,gross:money(gross),totalBeforeExpenses:money(gross-fee),net:money(gross-fee-n('expenses')),expenses:n('expenses')?money(n('expenses')):null,remittance:money(remittance)};
}
export async function drawCashReportImage(model){
 if(document.fonts?.ready)await document.fonts.ready;
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('อุปกรณ์นี้สร้างภาพไม่ได้');
 const width=1000,left=56,right=944;
 const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('th',{granularity:'grapheme'}):null;
 const font=(size,weight)=>weight+' '+size+'px Tahoma, sans-serif';
 const wrap=(value,max,size,weight)=>{
  ctx.font=font(size,weight);
  const text=String(value||'');
  if(ctx.measureText(text).width<=max)return [text];
  const parts=segmenter?Array.from(segmenter.segment(text),part=>part.segment):Array.from(text);
  const lines=[];
  let line='';
  for(const part of parts){
   if(line&&ctx.measureText(line+part).width>max){lines.push(line.trimEnd());line=''}
   if(line||part!==' ')line+=part;
  }
  if(line)lines.push(line.trimEnd());
  return lines;
 };
 function layout(paint){
  let y=55;
  ctx.direction='ltr';
  ctx.textAlign='left';
  function text(value,x,baseline,size,color='#244e43',weight='400'){
   if(!paint)return;
   ctx.font=font(size,weight);
   ctx.fillStyle=color;
   ctx.fillText(value,x,baseline);
  }
  function block(value,size,lineHeight,color,weight){
   const lines=wrap(value,right-left,size,weight||'400');
   for(const line of lines){text(line,left,y+size,size,color,weight);y+=lineHeight}
  }
  function row(label,value,{size=28,fill}={}){
   const weight=fill?'700':'400',lineHeight=size+9;
   const inset=fill?18:0,x0=left+inset,x1=right-inset;
   // Calculate the left edge of the number so every canvas uses the same text anchor.
   ctx.font=font(size,weight);
   const valueWidth=ctx.measureText(value).width;
   const labels=wrap(label,x1-x0-valueWidth-28,size,weight);
   const height=labels.length*lineHeight+(fill?18:8);
   if(paint&&fill){ctx.fillStyle=fill;ctx.fillRect(left,y,right-left,height)}
   labels.forEach((line,i)=>text(line,x0,y+size+4+i*lineHeight,size,'#244e43',weight));
   text(value,x1-valueWidth,y+size+4,size,'#244e43',weight);
   y+=height;
   if(paint&&!fill){ctx.strokeStyle='#e4ece7';ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke()}
  }
  function section(label,rows){
   if(!rows.length)return;
   y+=13;
   block(label,27,36,'#397b62','700');
   for(const item of rows)row(item.label,item.value);
  }
  block('GRAND HOUSE',23,30,'#397b62','700');
  if(model.month){
   block('สรุปยอดทุกสาขาประจำเดือน',38,47,'#244e43','700');
   block(model.month+' · '+model.page,25,34,'#60796e');
   section('รวมทุกสาขา',model.summary);
   for(const group of model.groups)section(group.label,group.rows);
   return y+42;
  }
  block('สรุปปิดยอด · '+model.branch,38,47,'#244e43','700');
  block(model.day+' · '+model.status,25,34,'#60796e');
  y+=9;
  row('ยอดรวมก่อนหักค่าใช้จ่าย',model.totalBeforeExpenses,{size:30,fill:'#dff1e7'});
  section('รายรับ',model.rows);
  section('ค่าใช้จ่าย'+(model.expenses?' · '+model.expenses:''),model.expenseRows);
  section('เงินสดและเงินทอน',model.cashRows);
  y+=16;
  row('เงินสดนำส่ง',model.remittance,{size:32,fill:'#fff3d9'});
  y+=11;
  if(model.actor)block('ผู้ส่ง: '+model.actor,23,31,'#60796e');
  if(model.reviewer)block((model.delegated?'เว็บกลางยืนยันแทน: ':'ผู้ยืนยัน: ')+model.reviewer,23,31,'#60796e');
  return y+51;
 }
 canvas.width=width;
 const height=layout(false);
 const scale=Math.min(1,8192/height);
 canvas.width=Math.ceil(width*scale);
 canvas.height=Math.ceil(height*scale);
 if(scale<1)ctx.scale(scale,scale);
 ctx.fillStyle='#edf6f1';ctx.fillRect(0,0,width,height);
 ctx.fillStyle='#fff';ctx.fillRect(24,24,width-48,height-48);
 layout(true);
 for(const quality of [.88,.75,.65]){
  const image=canvas.toDataURL('image/jpeg',quality);
  if(image.startsWith('data:image/jpeg;base64,')&&image.length<=900000)return image;
 }
 throw Error('ภาพมีขนาดใหญ่เกินไป');
}

export async function drawMonthlyCashImages(model){
 const size=Math.max(3,Math.ceil(model.groups.length/5)),images=[];
 const count=Math.ceil(model.groups.length/size);
 for(let i=0;i<count;i++)images.push(await drawCashReportImage({...model,page:(i+1)+'/'+count,summary:i===0?model.summary:[],groups:model.groups.slice(i*size,(i+1)*size)}));
 return images;
}
