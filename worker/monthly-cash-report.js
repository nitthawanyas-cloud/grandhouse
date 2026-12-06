const fields=[['เงินสด','cash'],['ยอดเงินโอน','transfer'],['60/40','split'],['ออนไลน์หลัง GP','online'],['ค่าใช้จ่าย','expense'],['ยอดรวมสุทธิ','net']];
const money=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
const display=totals=>fields.filter(([,key])=>totals[key]!==0).map(([label,key])=>({label,value:money(totals[key])}));
const empty=()=>Object.fromEntries(fields.map(([,key])=>[key,0]));

export function monthlyCashModel(records,branches,month){
 const approved=records.filter(r=>r.status==='approved'),total=empty(),groups=[];
 for(const branch of branches.filter(b=>b.active!==false)){
  const rows=approved.filter(r=>r.id===branch.id),t=empty();
  for(const row of rows){
   const v=row.values||{};
   t.cash+=v.cashSales||0;t.transfer+=v.transferSales||0;t.split+=v.splitSales||0;
   t.online+=(v.grabSales||0)+(v.lineManSales||0)-(v.grabFee||0)-(v.lineManFee??Math.round((v.lineManSales||0)*322/1000));
   t.expense+=v.expenses||0;
  }
  t.net=t.cash+t.transfer+t.split+t.online-t.expense;
  for(const [,key] of fields)total[key]+=t[key];
  const details=display(t);
  if(details.length)groups.push({label:branch.name+' · '+rows.length+' รายงาน',rows:details});
 }
 return {month,summary:display(total),groups};
}
