export function orderReportPages(rows,preferredGroups,maxPages=5){
 const grouped=new Map();
 for(const row of rows){
  if(!grouped.has(row.group))grouped.set(row.group,[]);
  grouped.get(row.group).push(row);
 }
 const ordered=[...new Set([...preferredGroups,...grouped.keys()])].flatMap(group=>grouped.get(group)||[]);
 const limit=Math.max(24,Math.ceil(ordered.length/maxPages));
 return Array.from({length:Math.ceil(ordered.length/limit)},(_,i)=>ordered.slice(i*limit,(i+1)*limit));
}

export function departmentOrderReportPages(rows,preferredGroups){
 const departments=new Map(),other=[];
 for(const row of rows){
  if(row.group!=='อาหารสำเร็จรูป'){other.push(row);continue}
  const department=row.department||'ยังไม่ระบุแผนก';
  if(!departments.has(department))departments.set(department,[]);
  departments.get(department).push({...row,group:department});
 }
 const pages=[];
 for(const [department,items] of departments){
  const parts=orderReportPages(items,[],Math.ceil(items.length/24));
  parts.forEach((rows,i)=>pages.push({department,rows,count:items.length,page:i+1,pageCount:parts.length}));
 }
 const parts=orderReportPages(other,preferredGroups,Math.max(1,Math.ceil(other.length/24)));
 parts.forEach((rows,i)=>pages.push({rows,count:other.length,page:i+1,pageCount:parts.length}));
 return pages;
}

export function drawOrderReportPage(header,rows,page,pageCount,{releaseCanvas=false,shared=false}={}){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('สร้างภาพใบเบิกไม่ได้');
 const width=560,left=24,right=536,quantityLeft=shared?364:357;
 const nameSize=shared?26:29,amountSize=shared?26:25;
 const font=(size,bold)=>`${bold?'700':'400'} ${size}px Tahoma, sans-serif`;
 const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('th',{granularity:'grapheme'}):null;
 const words=shared&&segmenter?new Intl.Segmenter('th',{granularity:'word'}):null;
 function wrap(value,max,size,bold){
  const text=String(value||'');
  ctx.font=font(size,bold);
  if(ctx.measureText(text).width<=max)return [text];
  const graphemes=value=>segmenter?Array.from(segmenter.segment(value),part=>part.segment):Array.from(value);
  const parts=words?Array.from(words.segment(text),part=>part.segment).flatMap(word=>
   ctx.measureText(word).width<=max?[word]:graphemes(word)
  ):graphemes(text);
  const lines=[];
  let line='';
  for(const part of parts){
   if(line&&ctx.measureText(line+part).width>max){lines.push(line.trimEnd());line=''}
   line+=line?part:part.trimStart();
  }
  lines.push(line.trimEnd());
  return lines;
 }
 function layout(paint){
  let y=22,group=null,rowIndex=0;
  ctx.textAlign='left';
  ctx.direction='ltr';
  function rect(x,top,w,h,color){
   if(paint){ctx.fillStyle=color;ctx.fillRect(x,top,w,h)}
  }
  function write(lines,x,top,size,bold,color,alignRight=false){
   if(!paint)return;
   ctx.font=font(size,bold);
   ctx.fillStyle=color;
   lines.forEach((line,i)=>ctx.fillText(line,alignRight?x-ctx.measureText(line).width:x,top+size+i*(size+8)));
  }
  function title(value,size,bold,color){
   const lines=wrap(value,right-left,size,bold);
   write(lines,left,y,size,bold,color);
   y+=lines.length*(size+8);
  }
  const delivery=(header.dateLabel||'รับ')+' '+header.date+(header.warehouse?' · '+header.warehouse:'')+(header.advance?' · สั่งล่วงหน้า':'');
  title((header.title||(shared?'ใบเบิก':'ใบเบิกใหม่'))+' · '+header.branch,shared?32:34,true,'#174f3a');
  if(shared)title(delivery,24,true,'#244e43');
  if(header.reference)title('เลขใบเบิก '+header.reference+' · '+header.count+' รายการ'+(pageCount>1?' · '+page+'/'+pageCount:''),shared?21:25,!shared,'#244e43');
  if(!shared)title(delivery,23,false,'#385c4d');
  if(header.statusText)title(header.statusText,22,true,'#973e28');
  if(header.note)title('หมายเหตุ: '+header.note,shared?22:26,false,'#385c4d');
  y+=9;
  const groups=['#deeee4','#fff0d4','#ebebfb','#f7e6e4'];
  for(const row of rows){
   if(row.group!==group){
    group=row.group;
    rowIndex=0;
    const groupSize=shared?25:28;
    const labels=wrap(group,quantityLeft-left-16,groupSize,true),groupHeight=42+(labels.length-1)*(groupSize+8);
    rect(left,y,right-left,groupHeight,shared?'#e5eddf':groups[row.tone%groups.length]);
    write(labels,left+10,y+(shared?6:4),groupSize,true,'#244e43');
    write([header.quantityLabel||'ยอดเบิก'],right-10,y+5,25,true,'#244e43',true);
    y+=groupHeight;
   }
   const names=wrap(row.name,quantityLeft-left-24,nameSize,false);
   const amounts=wrap(row.quantity,right-quantityLeft-(shared?12:20),amountSize,true);
   const height=Math.max(names.length,amounts.length)*(Math.max(nameSize,amountSize)+8)+12;
   if(shared&&rowIndex%2===1)rect(left,y,right-left,height,'#f6f7ef');
   write(names,left+10,y+(shared?6:4),nameSize,false,'#203d31');
   write(amounts,right-10,y+6,amountSize,true,'#174f3a',true);
   rowIndex++;
   y+=height;
   rect(left,y-1,right-left,1,'#dce6de');
  }
  return y+20;
 }
 const height=layout(false),scale=Math.min(shared?1.5:1,8192/height);
 canvas.width=Math.ceil(width*scale);
 canvas.height=Math.ceil(height*scale);
 if(scale!==1)ctx.scale(scale,scale);
 ctx.fillStyle='#fff';
 ctx.fillRect(0,0,width,height);
 layout(true);
 try{
  for(const quality of [.85,.70,.55]){
   const image=canvas.toDataURL('image/jpeg',quality);
   if(image.startsWith('data:image/jpeg;base64,/9j/')&&image.length<=450000)return image;
  }
  throw Error('ภาพใบเบิกมีขนาดใหญ่เกินไป');
 }finally{
  if(releaseCanvas)canvas.width=canvas.height=0;
 }
}
