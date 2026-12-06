// Grand House requisitions are shared by the branch through the device share sheet.
// Keep the existing delivery engine for cash, market and shipment notifications.
import {confirmLineDelivery as deliver,listLineDeliveries as deliveries} from './line-delivery.js';
export const requisitionSharing={mode:'manual-share',automaticEnabled:false,message:'ปิดการส่งใบเบิกทาง LINE ให้สาขากดบันทึกหรือแชร์รูปใบเบิกแยกแผนก แล้วเลือกกลุ่ม LINE เอง'};
export const queueNewOrderAlerts=async()=>0;
export const queueOrderChangeAlerts=async()=>0;
export const flushOrderAlerts=async()=>({sent:0,failed:0,manualShare:true});
export async function requisitionLineStatus(_env,date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date())){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('วันที่ส่งใบเบิกไม่ถูกต้อง');
 return {date,...requisitionSharing,group:null,hold:null,branches:[]};
}
export async function listLineDeliveries(env){return (await deliveries(env)).filter(job=>job.type!=='order')}
export async function confirmLineDelivery(env,id,...args){
 if(id.startsWith('line-new-order:'))return {id,type:'order',status:'manual-share',canSend:false,hold:requisitionSharing.message};
 return deliver(env,id,...args);
}
