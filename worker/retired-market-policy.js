// Keep old jobs intact. Do not reuse a retry key with a changed payload.
export const marketReportDisabled=()=>({status:'disabled',error:'ยกเลิกรายงานสั่งตลาดแล้ว'});
export function retiredMarketDeliveryHold(type,id,job){
 if(type==='market'||String(id||'').startsWith('line-market-report:'))return 'ปิดการแจ้งเตือนสั่งตลาดแล้ว';
 if(job.marketMessages?.length&&(job.attempts||job.firstAttemptAt||job.status==='sending'||job.status==='sent'))return 'พักงานเดิมที่มีข้อความตลาด กรุณาตรวจสอบประวัติก่อนส่งใบเบิกแยก';
 return '';
}
