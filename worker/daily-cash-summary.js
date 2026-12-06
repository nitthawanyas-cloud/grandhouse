import glyphs from './daily-cash-glyphs.json' with {type:'json'};

export function dailyCashBranches(branches,day){
 return branches.filter(b=>b.active!==false&&b.id!=='B09'&&(b.id!=='B07'||day<='2026-12-05'));
}

export function dailyCashRows(branches,records){
 const byId=new Map(records.map(r=>[r.id,r]));
 if(!branches.length||branches.some(b=>byId.get(b.id)?.status!=='approved'))return null;
 const rows=branches.map(b=>{
  const v=byId.get(b.id).values||{};
  const gross=(v.cashSales||0)+(v.transferSales||0)+(v.splitSales||0)+(v.grabSales||0)+(v.lineManSales||0);
  const expense=v.expenses||0,fee=(v.grabFee||0)+(v.lineManFee??Math.round((v.lineManSales||0)*322/1000));
  return {id:b.id,amounts:[gross,expense,gross-fee-expense,v.depositCash??((v.cashSales||0)-expense)]};
 });
 return [{id:'total',amounts:[0,1,2,3].map(i=>rows.reduce((sum,row)=>sum+row.amounts[i],0))},...rows];
}

function pngChunk(type,body){
 const bytes=new Uint8Array(body.length+12),view=new DataView(bytes.buffer);
 view.setUint32(0,body.length);
 bytes.set(new TextEncoder().encode(type),4);bytes.set(body,8);
 let crc=-1;
 for(const n of bytes.subarray(4,-4)){
  crc^=n;
  for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
 }
 view.setUint32(bytes.length-4,~crc);
 return bytes;
}

export async function drawDailyCashSummary(day,rows){
 const width=1080,height=192+rows.length*53,stride=width+1;
 const pixels=new Uint8Array(stride*height);
 function fill(x,y,w,h,color){
  for(let py=y;py<y+h;py++)pixels.fill(color,py*stride+x+1,py*stride+x+w+1);
 }
 function put(key,x,y,color){
  const [w,h,encoded]=glyphs[key],bitmap=atob(encoded);
  for(let i=0;i<w*h;i++)if(bitmap.charCodeAt(i>>3)&(128>>(i%8)))pixels[(y+Math.floor(i/w))*stride+x+i%w+1]=color;
 }
 function text(value,x,y,color,right=false){
  const chars=[...value].map(c=>glyphs[c]?c:' ');
  if(right)x-=chars.reduce((n,c)=>n+glyphs[c][0]-2,0);
  for(const c of chars){put(c,x,y,color);x+=glyphs[c][0]-2}
 }
 fill(0,0,width,124,1);
 put('title',28,12,2);put('subtitle',29,75,2);text(day,1045,75,2,true);
 const positions=[448,648,848,1048];
 fill(20,136,1040,44,3);
 put('branch',30,137,4);
 ['gross','expense','net','cash'].forEach((key,i)=>put(key,positions[i]-glyphs[key][0],137,4));
 rows.forEach((row,i)=>{
  const y=181+i*53;
  fill(20,y,1040,52,i===0?3:i%2?5:0);
  if(glyphs[row.id])put(row.id,30,y+5,4);
  else text(String(row.id).slice(0,12),30,y+5,4);
  row.amounts.forEach((value,n)=>text((value/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}),positions[n],y+5,4,true));
 });
 const header=new Uint8Array(13),view=new DataView(header.buffer);
 view.setUint32(0,width);view.setUint32(4,height);header[8]=8;header[9]=3;
 const palette=new Uint8Array([255,255,255,59,36,94,255,255,255,231,219,251,48,29,75,248,243,255]);
 const compressed=new Uint8Array(await new Response(new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 const png=[new Uint8Array([137,80,78,71,13,10,26,10]),pngChunk('IHDR',header),pngChunk('PLTE',palette),pngChunk('IDAT',compressed),pngChunk('IEND',new Uint8Array())];
 return btoa(png.map(part=>Array.from(part,n=>String.fromCharCode(n)).join('')).join(''));
}
