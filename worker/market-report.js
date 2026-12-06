import {ingredientSource,resolveDepartment} from './departments.js';

export function marketOrderDate(order){
 if(/^\d{4}-\d{2}-\d{2}$/.test(order.deliveryDate||''))return order.deliveryDate;
 return new Date(order.created||0).toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
}
export function marketReportRows(state,{date,scope='day',branch='all',matches=()=>true}){
 const groups=new Map(),products=new Map(state.products.map(p=>[p.id,p]));
 for(const order of state.orders){
  if(order.status==='canceled'||order.hiddenFromSummary||branch!=='all'&&order.branch!==branch)continue;
  const delivery=marketOrderDate(order);
  if(scope==='day'?delivery!==date:order.status==='done'||delivery>date)continue;
  for(const item of order.items){
   const current=products.get(item.id);
   const product=current||{name:item.productName||item.id,unit:item.productUnit||'',category:item.productCategory};
   const department=current?resolveDepartment(current):item.department||resolveDepartment(product);
   if(ingredientSource({...product,ingredientSource:item.ingredientSource||product.ingredientSource})!=='market'||
      !matches(product.name+' '+item.id+' '+department))continue;
   const unit=item.stockFactor===undefined?product.unit:item.productUnit;
   const key=JSON.stringify([department,item.id,unit]);
   if(!groups.has(key))groups.set(key,{id:item.id,name:product.name,unit,department,requested:0,shipped:0,remaining:0,lines:[]});
   const group=groups.get(key),shipped=item.shipped||0,remaining=order.closedShort?0:Math.max(0,item.qty-shipped);
   group.requested+=item.qty;group.shipped+=shipped;group.remaining+=remaining;
   group.lines.push({date:delivery,branch:order.branch,order:order.id,requested:item.qty,shipped,remaining});
  }
 }
 return [...groups.values()].sort((a,b)=>a.department.localeCompare(b.department,'th')||a.name.localeCompare(b.name,'th'));
}

export function marketReportDate(offset=0,now=new Date()){
 const today=now.toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
 const date=new Date(today+'T00:00:00Z');
 date.setUTCDate(date.getUTCDate()+offset);
 return date.toISOString().slice(0,10);
}

export function marketRemainingProducts(state,date){
  const products=new Map();
  for(const row of marketReportRows(state,{date})){
   if(row.remaining<=0)continue;
   const key=JSON.stringify([row.id,row.unit]);
   const existing=products.get(key);
   if(existing)existing.remaining+=row.remaining;
   else products.set(key,{name:row.name,unit:row.unit||'',remaining:row.remaining});
  }
  return [...products.values()].sort((a,b)=>a.name.localeCompare(b.name,'th')||a.unit.localeCompare(b.unit,'th'));
}

export function marketReportMessages(state,dates,origin,{title='สรุปสั่งตลาด',audience='ทุกสาขา'}={}){
 const number=value=>Number(value).toLocaleString('th-TH',{maximumFractionDigits:6});
 const messages=[];
 for(const date of dates){
  const day=new Date(date+'T00:00:00Z').toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric'});
  const heading='Grand House · '+title+'\nวันที่รับ '+day+(audience?' · '+audience:'');
  const rows=marketRemainingProducts(state,date);
  let text=heading+'\n'+(rows.length?'ยอดที่ยังค้างส่ง · '+rows.length+' รายการ':'ไม่มีรายการค้างส่งจากตลาด');
  for(const row of rows){
   const label=row.name+' — '+number(row.remaining)+(row.unit?' '+row.unit:'');
   const line='\n'+label;
   if(text.length+line.length>4700){
    messages.push(text);
    text=heading+' (ต่อ)'+line;
   }else text+=line;
  }
  messages.push(text);
 }
 if(messages.length>5)throw Error('รายการยาวเกินกว่าจะส่งในรอบเดียว กรุณาเลือกส่งทีละวัน');
 if(messages.length)messages[messages.length-1]+='\n\n'+origin+'/portal';
 return messages.map(text=>({type:'text',text}));
}
