import {normalizeMain} from './structured-state.js';
import {clearRetiredLineHistory} from './retired-line-history.js';
import {storageStatus,compactBackups,createMonthlyArchive} from './storage-maintenance.js';
import {OWNER_EMAIL} from './auth';
import {sendMarketLineReport} from './line-delivery.js';
import {requisitionLineStatus} from './requisition-sharing.js';

const marketTools=[
 {name:'normalize_main_structure',description:'Migrate the main state into indexed relational tables in the same database after a verified full backup and exact restore comparison. Preserve all business data, costs and stock. Owner only; never sends messages.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'clear_retired_line_history',description:'Archive and remove up to 25 retired automatic requisition LINE notification jobs after checksum and restore verification. Preserve LINE OA credentials, active cash/shipment/market notifications and report images. Never sends messages.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'storage_status',description:'Read actual central database bytes, backup categories, and deleted requisition dependencies. Never deletes data.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'compact_verified_backups',description:'Verify a full backup and migrate legacy main data to indexed relational tables in the same database if needed, then losslessly compress up to three old backup copies. Return normalization receipt, actual bytes and cursor. Never deletes business data or purchases capacity.',inputSchema:{type:'object',properties:{cursor:{type:'string'}},additionalProperties:false}},
 {name:'archive_completed_month',description:'Archive completed requisition history for a past month, retaining shipment, stock and cost reporting ledgers; excludes outstanding work.',inputSchema:{type:'object',properties:{month:{type:'string'}},required:['month'],additionalProperties:false}},

 {name:'market_report_status',description:'Check LINE readiness and read remaining market quantities for today and tomorrow, excluding Pela, without sending a message.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'send_daily_market_report',description:'Send remaining market order quantities for today and tomorrow, excluding Pela (which is notified when it orders), to the existing Grand House LINE order group once per Bangkok date.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'requisition_line_status',description:'Read Grand House LINE notification history for existing requisitions, grouped by branch and order date in Bangkok. This tool never sends notifications.',inputSchema:{type:'object',properties:{date:{type:'string',description:'Order date YYYY-MM-DD; defaults to today in Bangkok.'}},additionalProperties:false}},
];

export async function marketReportMcp(request:Request,env:any){
 const origin=new URL(request.url);
 if(origin.pathname!=='/mcp')return null;
 if(request.method!=='POST')return new Response(null,{status:405});
 const input=await request.json().catch(()=>null) as any;
 const headers={'cache-control':'no-store'};
 const format=(result:unknown)=>Response.json({jsonrpc:'2.0',id:input?.id??null,result},{headers});
 const error=(code:number,message:string)=>Response.json({jsonrpc:'2.0',id:input?.id??null,error:{code,message}},{headers});
 if(input?.method==='server/discover')return format({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
 if(input?.method==='tools/list')return format({tools:marketTools});
 if(input?.method!=='tools/call')return error(-32601,'Unknown method');
 if(!request.headers.get('oai-authenticated-user-id')||
    request.headers.get('oai-authenticated-user-email')?.toLowerCase()!==OWNER_EMAIL)
  return error(-32001,'Owner access required');
 const name=input.params?.name;
 if(!marketTools.some(tool=>tool.name===name))return error(-32602,'Unknown tool');
 try{
  if(name==='normalize_main_structure')return format({content:[{type:'text',text:JSON.stringify(await normalizeMain(env.DB,request.headers.get('oai-authenticated-user-id')))}]});
  if(name==='clear_retired_line_history')return format({content:[{type:'text',text:JSON.stringify(await clearRetiredLineHistory(env.DB,request.headers.get('oai-authenticated-user-id')))}]});
  if(name==='storage_status')return format({content:[{type:'text',text:JSON.stringify(await storageStatus(env.DB))}]});
  if(name==='compact_verified_backups'){const actor=request.headers.get('oai-authenticated-user-id'),normalization=await normalizeMain(env.DB,actor);return format({content:[{type:'text',text:JSON.stringify({...await compactBackups(env.DB,actor,input.params?.arguments?.cursor||''),normalization})}]})}
  if(name==='archive_completed_month')return format({content:[{type:'text',text:JSON.stringify(await createMonthlyArchive(env.DB,input.params?.arguments?.month,request.headers.get('oai-authenticated-user-id')))}]});
  if(name==='requisition_line_status'){
   const result={...await requisitionLineStatus(env,input.params?.arguments?.date),storageDiagnostics:await storageStatus(env.DB)};
   return format({content:[{type:'text',text:JSON.stringify(result)}]});
  }
  const result=await sendMarketLineReport(env,{range:'both',origin:origin.origin,scheduled:true,preview:name==='market_report_status'});
  return format({content:[{type:'text',text:JSON.stringify(result)}],isError:result.status!=='ready'&&result.status!=='sent'});
 }catch(cause){
  return format({content:[{type:'text',text:cause instanceof Error?cause.message:'ส่งรายงานไม่สำเร็จ'}],isError:true});
 }
}
