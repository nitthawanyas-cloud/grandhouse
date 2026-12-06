import {normalizeMain} from './structured-state.js';
import {clearRetiredLineHistory} from './retired-line-history.js';
import {canManageCentralEditAccess} from './central-edit-access';
import {storageStatus,compactBackups,createMonthlyArchive,readArchives,restoreArchivedOrder,preparePurge,executePurge,restorePurgedOrders} from './storage-maintenance.js';
export async function storageApi(req:Request,env:any,user:any){
 const json=(data:any,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
 if(!canManageCentralEditAccess(user)||user.role==='branch')return json({error:'เฉพาะผู้ดูแลเว็บกลาง'},403);
 const url=new URL(req.url),action=url.searchParams.get('action')||'status';
 try{
  if(req.method==='GET'){
   if(action==='status')return json(await storageStatus(env.DB));
   if(action==='archives')return json(await readArchives(env.DB,{month:url.searchParams.get('month')||'',q:url.searchParams.get('q')||'',branch:url.searchParams.get('branch')||''}));
   return json({error:'ไม่พบรายการ'},404);
  }
  if(req.method!=='POST')return json({error:'Method not allowed'},405);
  if(user.centralEditsLocked||req.headers.get('origin')!==url.origin)return json({error:'ไม่มีสิทธิ์แก้ไขหรือ Origin ไม่ถูกต้อง'},403);
  const raw=await req.text();if(raw.length>30000)return json({error:'ข้อมูลใหญ่เกินไป'},413);const input=JSON.parse(raw);
  if(action==='clear-line-history')return json(await clearRetiredLineHistory(env.DB,user.id));
  if(action==='normalize')return json(await normalizeMain(env.DB,user.id));
  if(action==='compact')return json(await compactBackups(env.DB,user.id,input.cursor||''));
  if(action==='archive')return json(await createMonthlyArchive(env.DB,input.month,user.id));
  if(action==='restore')return json(await restoreArchivedOrder(env.DB,input.id,user.id));
  if(action==='prepare-purge')return json(await preparePurge(env.DB,input.ids,user.id));
  if(action==='restore-purge')return json(await restorePurgedOrders(env.DB,input.token,user.id));
  if(action==='purge')return json(await executePurge(env.DB,input.token,input.sha256,user.id));
  return json({error:'ไม่พบรายการ'},404);
 }catch(e){console.error('storage maintenance',String(e));return json({error:e instanceof Error?e.message:'ดำเนินการไม่สำเร็จ'},409)}
}
