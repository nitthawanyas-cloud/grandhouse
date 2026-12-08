import localDraftCodecScript from './local-draft-codec.js?raw';
import {applyStatePatch} from './state-patch.js';
import statePatchScript from './state-patch.js?raw';
import {maintainStorageAfterSave} from './storage-maintenance.js';
import {storageApi} from './storage-api';
import storagePage from './storage.html?raw';
import {unpackDocument} from './storage-codec.js';
import centralCashPage from './central-cash.html?raw';
import centralCashRules from './central-cash-model.js?raw';
import {centralCash} from './central-cash-api';
import {cashMode} from './central-cash-model.js';
import leftoverBalanceScript from './leftover-transfer-balances.js?raw';
import {leftoverTransferApi} from './leftover-transfers.js';
import {transferReceiptApi} from './transfer-receipts.js';
import {bentoPage} from './bento-ui.js';
import cashExcelScript from './cash-excel.js?raw';
import {leftoverClearApi,leftoverItemApi} from './leftover-clear.js';
import {editHistoricalOrder,editCentralRequisition} from './historical-order-edits.js';
import {canEditRequest} from './request-edits.js';
import {commitOrderState} from './order-durability.js';
import cashImageScript from './cash-report-image.js?raw';
import {retireMarkedDuplicates} from './catalog-cleanup.js';
import {canManageCentralEditAccess,centralEditAccess,centralEditsLocked} from './central-edit-access';
import branchColors from './branch-colors.css?raw';
import {productPhotos} from './product-photos';
import cashPage from './cash-control.html?raw';
import financePage from './finance.html?raw';
import {financeApi} from './finance-api';
import demoCashRules from './cash-close.js?raw';
import {cashControl} from './cash-control';
import {memberArchive} from './member-archive';
import {manageExpenseNames} from './cash-expense-names.js';
import {importCashImages} from './cash-image-import';
import {updateOneProduct} from './product-updates.js';
import {consolidateGrandsIntoCentral} from './warehouse-transfer.js';
import {queueNewOrderAlerts,queueOrderChangeAlerts,flushOrderAlerts} from './requisition-sharing.js';
import {queueBranchShipments,flushBranchShipments} from './line-delivery.js';
import {initializeDepartments} from './departments.js';
import {reclassifyPela} from './catalog-groups.js';
import stockSeed from './stock-seed.json';
import {initializeInventory} from './inventory.js';
import {importCosts} from './cost-import';
import {assignedBranch,branchAssignments} from './branch-assignments';
import {auth,sessionUser} from './auth';
import seed from './seed.json';
import portal from './portal.html?raw';
import requisitionUnitsScript from './requisition-units.js?raw';
import marketReportScript from './market-report.js?raw';
import orderReportImageScript from './order-report-image.js?raw';
import orderReferenceScript from './order-reference.js?raw';
import requisitionRecoveryScript from './requisition-recovery.js?raw';
import catalogArt from './catalog-art.js?raw';
import catalogArtAtlas from './catalog-art-atlas.json';
import {applyState,visibleState,Denied} from './policy.js';
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store'};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
export async function central(req:Request,env:any,ctx?:any){let authResponse;try{authResponse=await auth(req,env)}catch(e){console.error('auth failure',String(e));return json({error:'ดำเนินการไม่สำเร็จ กรุณาลองใหม่'},500)}if(authResponse)return authResponse;const url=new URL(req.url),path=url.pathname==='/'?'/portal':url.pathname;if(path!=='/portal'&&path!=='/cash-control'&&path!=='/finance'&&!path.startsWith('/api/central/'))return null;
const db=env.DB;if(!db)return json({error:'ฐานข้อมูลยังไม่พร้อม'},503);let user=await sessionUser(req,db);if(!user)return ['/portal','/cash-control','/finance'].includes(path)?Response.redirect(new URL('/login',req.url),302):json({error:'กรุณาเข้าสู่ระบบด้วยบัญชีร้าน'},401);const id=user.id;
if(req.method!=='GET'&&req.headers.get('origin')!==new URL(req.url).origin)return json({error:'Origin ไม่ถูกต้อง'},403);
try{
const viewedBranch=url.searchParams.get('viewBranch');
let branchViewDoc;
if(viewedBranch!==null){
 const pages=['/portal','/cash-control'];
 const permitted=['admin','manager'].includes(user.role)&&!user.trial&&!String(user.id).startsWith('trial-');
 const allowed=pages.includes(path)?req.method==='GET':
  path==='/api/central/state'?['GET','PUT'].includes(req.method):
  path==='/api/central/leftover-transfer'?['GET','POST'].includes(req.method):
  ['/api/central/cash-control','/api/central/central-cash'].includes(path)?['GET','POST'].includes(req.method):
  ['/api/central/branch-leftover-item','/api/central/transfer-receipt','/api/central/branch-order-cancel'].includes(path)&&req.method==='POST';
 if(!permitted||!allowed)return json({error:'ไม่มีสิทธิ์เข้าถึงการทำงานแทนสาขา'},403);
 branchViewDoc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();
 if(!branchViewDoc)return json({error:'ไม่พบฐานข้อมูลหลัก'},503);
 const branch=JSON.parse(branchViewDoc.body).branches.find((b:any)=>b.id===viewedBranch&&b.active!==false);
 if(!branch){
  if(pages.includes(path))return new Response('<!doctype html><html lang="th"><meta charset="utf-8"><title>Grand House</title><p>สาขานี้ไม่มีอยู่หรือยังไม่เปิดใช้งาน</p><a href="/portal">กลับเว็บกลาง</a></html>',{status:404,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
  return json({error:'สาขานี้ไม่มีอยู่หรือยังไม่เปิดใช้งาน'},404);
 }
 user={id:user.id,email:user.email,role:'branch',branch:branch.id,centralBranchView:true,centralEditsLocked:await centralEditsLocked(db,user)};
}
if(path==='/portal'&&user.role==='suspended')return new Response('<html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Tahoma;padding:30px"><h1>Grand House</h1><p>บัญชีนี้ถูกพักสิทธิ์ กรุณาติดต่อเจ้าของระบบ</p><a href="/login">กลับหน้าเข้าสู่ระบบ</a></body></html>',{status:403,headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store'}});
if(path==='/portal'&&!['admin','manager','branch'].includes(user.role))return new Response('<html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Tahoma;padding:30px"><h1>Grand House</h1><p>สมัครบัญชีแล้ว กรุณาแจ้งชื่อเล่นหรือชื่อผู้ใช้ให้เจ้าของระบบอนุมัติสิทธิ์และกำหนดสาขา</p><button onclick="location.reload()">ตรวจสิทธิ์อีกครั้ง</button><button onclick="fetch(&quot;/api/auth/logout&quot;,{method:&quot;POST&quot;}).then(()=>location.assign(&quot;/login&quot;))">ออกจากระบบ</button></body></html>',{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store'}});
if(path==='/portal'){
 const html=portal.replace('</style>',()=>branchColors+'</style>')
  .replace('/* LOCAL_DRAFT_CODEC_SCRIPT */',()=>localDraftCodecScript.replace(/^export /gm,''))
  .replace('/* STATE_PATCH_SCRIPT */',()=>statePatchScript.replace(/^export /gm,''))
  .replace('/* LEFTOVER_BALANCE_SCRIPT */',()=>leftoverBalanceScript.replace(/^export /gm,''))
  .replace('/* REQUISITION_UNITS_SCRIPT */',()=>requisitionUnitsScript.replace(/^import .*\n/gm,'').replace(/^export /gm,''))
  .replace('/* MARKET_REPORT_SCRIPT */',()=>marketReportScript.replace(/^import .*\n/gm,'').replace(/^export /gm,''))
  .replace('/* ORDER_REPORT_IMAGE_SCRIPT */',()=>orderReportImageScript.replace(/^export /gm,''))
  .replace('/* ORDER_REFERENCE_SCRIPT */',()=>orderReferenceScript.replace(/^export /gm,''))
  .replace('/* REQUISITION_RECOVERY_SCRIPT */',()=>requisitionRecoveryScript.replace(/^export /gm,''))
  .replace('/* CATALOG_ART_SCRIPT */',()=>`const catalogArtAtlas=${JSON.stringify(catalogArtAtlas)};\n${catalogArt.replace(/^export /gm,'')}`);
 return new Response(bentoPage(html,'portal'),{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
}
if(path==='/api/central/storage')return storageApi(req,env,user);
if(path==='/api/central/storage-ui'){if(!canManageCentralEditAccess(user))return json({error:'เฉพาะผู้ดูแลเว็บกลาง'},403);return new Response(storagePage.replace('/* EXCEL_SCRIPT */',()=>cashExcelScript.replace(/^export /gm,'')),{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store'}})}
if(path.endsWith('/session'))return json({user});
if(path==='/api/central/member-archive')return memberArchive(req,db,user);
if(path.endsWith('/members')){
 if(!['admin','manager'].includes(user.role))return json({error:'เฉพาะส่วนกลาง'},403);
 if(req.method!=='GET'&&!canManageCentralEditAccess(user))return json({error:'เฉพาะเจ้าของและผู้จัดการเว็บกลางที่แก้ไขบัญชีได้'},403);
 const doc=await db.prepare("SELECT body FROM documents WHERE id='main'").first();const state=doc?JSON.parse(doc.body):seed,branches=state.branches;
 if(req.method==='GET'){
 const members=await db.prepare('SELECT id,email,role,branch FROM members').all();
 const list=await Promise.all(members.results.filter((m:any)=>!m.id.startsWith('trial-')).map(async(m:any)=>{const row=await db.prepare('SELECT body FROM documents WHERE id=?').bind('staff-branches:'+m.id).first();const grants=row?JSON.parse(row.body):{};const profileRow=await db.prepare('SELECT body FROM documents WHERE id=?').bind('staff-profile:'+m.id).first();const profile=profileRow?JSON.parse(profileRow.body):{};return {...m,displayName:profile.displayName||m.email,position:profile.position||'',staffType:profile.staffType||'regular',assignedBranches:profile.assignedBranches||[],deletedAt:profile.deletedAt||null,registeredAt:profile.registeredAt||null,updatedAt:profile.updatedAt||null,suggestedBranch:assignedBranch(m.email,branches),roamingBranches:grants.approved||[],requestedBranches:grants.requested||[]}}));
 return json({canEdit:canManageCentralEditAccess(user),members:list,branchAssignments:branchAssignments.map(a=>({...a,branch:assignedBranch(a.email,branches),registered:members.results.some((m:any)=>m.email.trim().toLowerCase()===a.email)}))});
 }
 if(req.method!=='PUT')return json({},405);const input=await req.json() as any;
 if(typeof input.id!=='string'||input.id.startsWith('trial-')||input.id===id||!['manager','branch','pending','suspended'].includes(input.role))return json({error:'สิทธิ์ไม่ถูกต้อง'},400);
 const target=await db.prepare('SELECT id,email,role,branch FROM members WHERE id=?').bind(input.id).first();if(!target||target.role==='admin'||target.id===id||target.email==='chananchida')return json({error:'ไม่สามารถแก้บัญชีนี้'},403);
 if((input.role==='branch'||input.branch)&&!branches.some((b:any)=>b.id===input.branch&&b.active!==false))return json({error:'เลือกสาขาที่ถูกต้อง'},400);
 const extra=input.roamingBranches??[];if(!Array.isArray(extra)||extra.length>branches.length||extra.some((id:any)=>typeof id!=='string'||!branches.some((b:any)=>b.id===id&&b.active!==false)))return json({error:'เลือกสาขาช่วยงานที่ถูกต้อง'},400);
 const previousProfile=await db.prepare('SELECT body FROM documents WHERE id=?').bind('staff-profile:'+input.id).first();const profile=previousProfile?JSON.parse(previousProfile.body):{};
 const displayName=input.displayName===undefined?(profile.displayName||target.email):typeof input.displayName==='string'?input.displayName.trim():'';
 if(!displayName||displayName.length>80||/[\u0000-\u001f\u007f]/.test(displayName))return json({error:'กรอกชื่อที่แสดง 1–80 ตัวอักษร'},400);
 if(input.expected&&(input.expected.role!==target.role||input.expected.branch!==target.branch||input.expected.displayName!==(profile.displayName||target.email)||input.expected.updatedAt!==(profile.updatedAt||null)))return json({error:'ข้อมูลพนักงานเปลี่ยนจากอีกหน้าหนึ่ง กรุณาโหลดรายชื่อใหม่แล้วตรวจสอบก่อนบันทึก'},409);
 if(profile.deletedAt)return json({error:'กู้คืนบัญชีก่อนแก้ไข'},400);const position=typeof input.position==='string'?input.position.trim():profile.position||'',staffType=input.staffType||profile.staffType||'regular';if(position.length>80||!['regular','roaming'].includes(staffType))return json({error:'ตำแหน่งหรือประเภทพนักงานไม่ถูกต้อง'},400);
 const assignedBranches=input.assignedBranches===undefined?(profile.assignedBranches||[]):input.assignedBranches;
 if(!Array.isArray(assignedBranches)||assignedBranches.length>branches.length||assignedBranches.some((id:any)=>typeof id!=='string'||!branches.some((b:any)=>b.id===id&&b.active!==false)))return json({error:'เลือกสาขาประจำเพิ่มเติมที่เปิดใช้งาน'},400);
 const nextProfile={...profile,assignedBranches:input.role==='branch'?[...new Set(assignedBranches)].filter(id=>id!==input.branch):[],displayName,position,staffType,updatedAt:new Date().toISOString(),updatedBy:user.id};
 const before={assignedBranches:profile.assignedBranches||[],staffType:profile.staffType||'regular',displayName:profile.displayName||target.email,role:target.role,branch:target.branch};const after={assignedBranches:nextProfile.assignedBranches,staffType,displayName,role:input.role,branch:input.role==='manager'?'':input.branch||''};
 await db.batch([
 db.prepare('UPDATE members SET role=?,branch=? WHERE id=? AND role<>?').bind(after.role,after.branch,input.id,'admin'),
 db.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET body=excluded.body,version=version+1').bind('staff-profile:'+input.id,JSON.stringify(nextProfile)),
 db.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET body=excluded.body,version=version+1').bind('staff-branches:'+input.id,JSON.stringify({approved:input.role==='branch'?[...new Set(extra)].filter(id=>id!==input.branch):[],requested:[]})),
 db.prepare('DELETE FROM login_sessions WHERE uid=?').bind(input.id),
 db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(user.id,'edit-member:'+JSON.stringify({id:input.id,before,after,roamingBranches:extra}),nextProfile.updatedAt)
 ]);return json({ok:true});
}

if(!['admin','manager','branch'].includes(user.role))return json({error:'รอเจ้าของระบบกำหนดสิทธิ์และสาขา',pending:true},403);
if(path==='/api/central/edit-access')return await centralEditAccess(req,db,user);
user.canManageCentralEditAccess=canManageCentralEditAccess(user);
if(!user.centralBranchView)user.centralEditsLocked=await centralEditsLocked(db,user);
if(req.method!=='GET'&&user.centralEditsLocked)return json({error:'ผู้จัดการเว็บกลางปิดสิทธิ์แก้ไข บัญชีนี้ดูข้อมูลได้อย่างเดียว',editLocked:true},403);
if(path==='/api/central/transfer-receipt')return await transferReceiptApi(req,db,user);
if(path==='/api/central/leftover-transfer')return await leftoverTransferApi(req,db,user);
if(path==='/api/central/branch-leftover-item')return await leftoverItemApi(req,db,user,visibleState);
if(path==='/api/central/leftover-item')return leftoverItemApi(req,db,user);
if(path==='/api/central/leftover-clear')return leftoverClearApi(req,db,user);
if(path==='/api/central/product-photos')return await productPhotos(req,db,user.role);
if(path==='/finance'){
 if(!['admin','manager'].includes(user.role)||user.trial||String(user.id).startsWith('trial-'))return new Response('<html lang="th"><meta charset="utf-8"><h1>เฉพาะเจ้าของและผู้รับผิดชอบส่วนกลาง</h1><a href="/portal">กลับหน้าหลัก</a></html>',{status:403,headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store'}});
 return new Response(bentoPage(financePage,'finance'),{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
}
if(path==='/cash-control'){
 if(!user.trial&&!String(user.id).startsWith('trial-')&&url.searchParams.get('legacy')!=='1'){
  const main=branchViewDoc||await db.prepare("SELECT body FROM documents WHERE id='main'").first();
  const branches=(main?JSON.parse(main.body):seed).branches;
  const config=await db.prepare('SELECT body FROM documents WHERE id=?').bind('central-cash-settings:v1').first();
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
  const branch=branches.find((b:any)=>b.id===user.branch);
  if(user.role==='branch'&&branch&&cashMode(branch,day,config?JSON.parse(config.body):{})==='A'){
   const html=centralCashPage.replace('/* CENTRAL_CASH_SCRIPTS */',()=>(centralCashRules+'\n'+cashImageScript+'\n'+cashExcelScript).replace(/^export /gm,''));
   return new Response(html,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
  }
 }
 const trial=user.trial||String(user.id).startsWith('trial-');
 let page=cashPage.replace('</style>',()=>branchColors+'</style>').replace('/* CASH_IMAGE_SCRIPT */',()=>(cashImageScript+'\n'+cashExcelScript).replace(/^export /gm,''));
 if(trial){
  const current=await db.prepare("SELECT body FROM documents WHERE id='main'").first();
  const branch=(current?JSON.parse(current.body):seed).branches.find((b:any)=>b.id===user.branch);
  const demoBranch=JSON.stringify({id:branch?.id||'demo',name:branch?.name||'สาขาทดลอง'}).replace(/</g,'\\u003c');
  page=page.replace('const demo = false;',()=>demoCashRules.replace(/^export /gm,'')+'\nconst demo = true;\nconst demoBranch = '+demoBranch+';');
 }
 return new Response(bentoPage(page,'cash'),{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
}
if(path==='/api/central/finance'){if(req.method!=='GET')return json({error:'รายงานการจัดสรรเปิดให้ดูข้อมูลเท่านั้น'},405);const current=await db.prepare("SELECT body FROM documents WHERE id='main'").first();return financeApi(req,db,user,(current?JSON.parse(current.body):seed).branches)}
if(path==='/api/central/cash-expense-names')return manageExpenseNames(req,db,user);
if(path==='/api/central/cash-image-import'){if(!['admin','manager'].includes(user.role)||user.centralEditsLocked)return json({error:'เฉพาะส่วนกลางที่แก้ไขได้'},403);const current=await db.prepare("SELECT body FROM documents WHERE id='main'").first();if(req.method!=='POST')return json({error:'การนำเข้าต้องกดยืนยันด้วยคำขอ POST'},405);return json(await importCashImages(db,user,(current?JSON.parse(current.body):seed).branches))}
if(path==='/api/central/central-cash'){
 const current=await db.prepare("SELECT body FROM documents WHERE id='main'").first();
 if(['admin','manager'].includes(user.role))user={...user,centralEditsLocked:await centralEditsLocked(db,user)};
 return centralCash(req,db,user,(current?JSON.parse(current.body):seed).branches,env,ctx);
}
if(path==='/api/central/cash-control'){
 if(['admin','manager'].includes(user.role))user={...user,centralEditsLocked:await centralEditsLocked(db,user)};
 const current=branchViewDoc||await db.prepare("SELECT body FROM documents WHERE id='main'").first();

 return cashControl(req,db,user,(current?JSON.parse(current.body):seed).branches,env,ctx);
}

if(path==='/api/central/new-requisitions'&&req.method==='GET'){
 if(!['admin','manager'].includes(user.role))return json({error:'เฉพาะส่วนกลาง'},403);
 const doc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();
 const tag='"requisitions-'+(doc?.version||0)+'"';
 if(req.headers.get('if-none-match')===tag)return new Response(null,{status:304});
 const state=doc?JSON.parse(doc.body):seed;
 const branches=new Map(state.branches.map((branch:any)=>[branch.id,branch.name]));
 const orders=state.orders.filter((o:any)=>!o.backdated&&!o.hiddenFromSummary&&['pending','scheduled'].includes(o.status))
 .sort((a:any,b:any)=>b.created-a.created).slice(0,100)
 .map((o:any)=>({id:o.id,branch:branches.get(o.branch)||o.branch,deliveryDate:o.deliveryDate}));
 return new Response(JSON.stringify({orders}),{headers:{...headers,etag:tag}});
}

if(path==='/api/central/state'&&req.method==='GET'){
 const validator=req.headers.get('if-none-match');
 const tag=async(version:number)=>{
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([version,user])));
  return '"'+Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')+'"';
 };
 if(validator){
  const meta=branchViewDoc||await db.prepare("SELECT version FROM documents WHERE id='main'").first();
  if(meta&&validator===await tag(meta.version)){
   return new Response(null,{status:304,headers:{'cache-control':'no-store','etag':validator}});
  }
 }
 const current=branchViewDoc||await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();
 if(!current)return json({error:'ไม่พบฐานข้อมูลหลัก กรุณาติดต่อผู้ดูแล ไม่สร้างข้อมูลทับอัตโนมัติ'},503);
 return Response.json({state:visibleState(JSON.parse(current.body),user),version:current.version,normalized:!!current.storageFormat,user},
  {headers:{'cache-control':'no-store','etag':await tag(current.version)}});
}
let doc=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();if(!doc)return json({error:'ไม่พบฐานข้อมูลหลัก กรุณาติดต่อผู้ดูแล ไม่สร้างข้อมูลทับอัตโนมัติ'},503);let state=JSON.parse(doc.body);
// Compressed daily checkpoints and per-change journals are written atomically by commitOrderState.
if(path==='/api/central/full-backup'){
 if(req.method!=='GET'||!canManageCentralEditAccess(user))return json({error:'เฉพาะเจ้าของและผู้จัดการเว็บกลาง'},403);
 const rows=await db.prepare("SELECT id,body,version FROM documents WHERE id='main' OR id='finance-allocation:v1' OR id LIKE 'cash-close:%' OR id LIKE 'cash-columns:%' OR id LIKE 'staff-profile:%' OR id LIKE 'staff-branches:%'").all();
 const members=await db.prepare('SELECT id,email,role,branch FROM members').all();
 return json({format:'grand-house-business-backup-v1',exportedAt:new Date().toISOString(),documents:rows.results,members:members.results,excludes:['passwords','sessions','LINE secrets','report image files'],restoreMode:'review-before-restore'});
}
if(path==='/api/central/backups'){
 if(!canManageCentralEditAccess(user))return json({error:'เฉพาะเจ้าของและผู้จัดการเว็บกลาง'},403);
 if(req.method!=='GET')return json({},405);
 const date=new URL(req.url).searchParams.get('date');
 if(date&&date!=='current'&&!/^\d{4}-\d{2}-\d{2}$/.test(date))return json({error:'วันที่ไม่ถูกต้อง'},400);
 if(date){const saved=date==='current'?doc:await db.prepare('SELECT body,version FROM documents WHERE id=?').bind('main-backup:'+date).first();if(!saved)return json({error:'ไม่พบข้อมูลสำรอง'},404);return json({format:'grand-house-ordering-demo-backup',version:3,exportedAt:new Date().toISOString(),sourceVersion:saved.version,backupDate:date,data:JSON.parse(await unpackDocument(saved.body))})}
 const rows=await db.prepare("SELECT id,version FROM documents WHERE id LIKE 'main-backup:%' ORDER BY id DESC LIMIT 90").all();return json({backups:rows.results.map((r:any)=>({date:r.id.slice('main-backup:'.length),version:r.version}))});
}
if(path==='/api/central/branch-order-cancel'){
 if(req.method!=='POST')return json({},405);
 if(user.role!=='branch'||user.centralEditsLocked)return json({error:'ไม่มีสิทธิ์ลบใบเบิก'},403);
 const input=await req.json().catch(()=>null);
 if(typeof input?.id!=='string'||!input.id||input.id.length>200)return json({error:'เลขใบเบิกไม่ถูกต้อง'},400);
 for(let attempt=0;attempt<4;attempt++){
  const current=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();
  if(!current)return json({error:'ไม่พบฐานข้อมูลหลัก'},503);
  const latest=JSON.parse(current.body);
  if(!latest.branches.some(b=>b.id===user.branch&&b.active!==false))return json({error:'ไม่มีสาขาที่ได้รับสิทธิ์'},403);
  const prior=latest.orders.find(o=>o.id===input.id&&o.branch===user.branch);
  if(!prior)return json({error:'ไม่พบใบเบิกของสาขานี้'},404);
  if(prior.status==='canceled'&&prior.deletedAt)return json({ok:true,order:prior});
  if(!canEditRequest(prior)||prior.hiddenFromSummary||prior.deletedAt)
   return json({error:'คลังรับงานแล้ว หรือใบเบิกนี้ลบไม่ได้ กรุณาโหลดข้อมูลล่าสุด'},409);
  const at=Date.now();
  const order={...prior,status:'canceled',statusBeforeDelete:prior.status,deletedAt:at,
   logs:[...(prior.logs||[]),{at,message:'สาขาลบใบเบิกทั้งใบก่อนคลังรับงาน'}]};
  const next={...latest,orders:latest.orders.map(o=>o.id===order.id?order:o)};
  const result=await commitOrderState(db,latest,next,current.version,id,{action:'branch-order-cancel',branch:user.branch});
  if(result.meta.changes===1){
   let lineWarning='';
   try{
    if(await queueOrderChangeAlerts(latest,next,env,url.origin,current.version+1)){
     const task=flushOrderAlerts(env).catch(()=>{});
     if(ctx?.waitUntil)ctx.waitUntil(task);else await task;
    }
   }catch{lineWarning='ลบใบเบิกแล้ว แต่เตรียมแจ้ง LINE ไม่สำเร็จ'}
   return json({ok:true,order,...(lineWarning?{lineWarning}:{})});
  }
 }
 return json({error:'มีข้อมูลเปลี่ยนระหว่างลบ กรุณาลองใหม่'},409);
}
if(['/api/central/order-history-update','/api/central/order-update'].includes(path)){const historical=path.endsWith('/order-history-update');if(req.method!=='PUT')return json({},405);if(!['admin','manager'].includes(user.role))return json({error:'เฉพาะเว็บกลาง'},403);const raw=await req.text();if(raw.length>500000)return json({error:'ข้อมูลใหญ่เกินไป'},413);const input=JSON.parse(raw);for(let attempt=0;attempt<4;attempt++){const current=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first(),latest=JSON.parse(current.body);let next;try{next=applyState(latest,(historical?editHistoricalOrder:editCentralRequisition)(latest,input,user),user)}catch(e){return json({error:e.message},409)}const result=await commitOrderState(db,latest,next,current.version,id);if(result.meta.changes===1){await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(id,(historical?'edit-historical-order:':'edit-central-order:')+input.id,new Date().toISOString()).run();return json({ok:true,state:visibleState(next,user),version:current.version+1})}}return json({error:'มีข้อมูลเปลี่ยนระหว่างบันทึก กรุณาลองใหม่'},409)}
if(path.endsWith('/product-update')){if(req.method!=='PUT')return json({},405);if(!['admin','manager'].includes(user.role))return json({error:'เฉพาะผู้รับผิดชอบส่วนกลาง'},403);const raw=await req.text();if(raw.length>20000)return json({error:'ข้อมูลใหญ่เกินไป'},413);const input=JSON.parse(raw);for(let attempt=0;attempt<3;attempt++){const current=await db.prepare("SELECT body,version FROM documents WHERE id='main'").first();const latest=JSON.parse(current.body);let next;try{next=updateOneProduct(latest,input)}catch(e){return json({error:e.message},409)}const result=await commitOrderState(db,latest,next,current.version,id);if(result.meta.changes===1){await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(id,(input.action||'update-product')+':'+input.id,new Date().toISOString()).run();return json({ok:true,savedProductId:input.id,state:visibleState(next,user),version:current.version+1})}}return json({error:'มีข้อมูลเปลี่ยนระหว่างบันทึก กรุณาลองกดบันทึกอีกครั้ง'},409)}
if(path==='/api/central/state'){if(req.method!=='PUT')return json({},405);const text=await req.text();if(text.length>6251000)return json({error:'ข้อมูลใหญ่เกินไป'},413);const input=JSON.parse(text);if(input.version!==doc.version)return json({error:'มีข้อมูลใหม่จากอีกเครื่อง กรุณาโหลดข้อมูลล่าสุดก่อนบันทึก',conflict:true},409);if(input.patch!==undefined&&input.state!==undefined)return json({error:'ส่งข้อมูลแก้ไขได้ครั้งละรูปแบบเดียว'},400);const submitted=input.patch!==undefined?applyStatePatch(visibleState(state,user),input.patch):input.state;const next=applyState(state,submitted,user);const result=await commitOrderState(db,state,next,doc.version,id,user.centralBranchView?{action:'save-branch-on-behalf',branch:user.branch}:undefined);if(result.meta.changes!==1)return json({error:'ข้อมูลเปลี่ยนระหว่างบันทึก กรุณาโหลดใหม่',conflict:true},409);await db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(id,user.centralBranchView?'save-branch-on-behalf:'+user.branch:'save-state',new Date().toISOString()).run();if(ctx?.waitUntil)ctx.waitUntil(maintainStorageAfterSave(db).catch(error=>console.error('verified backup maintenance',String(error))));let lineWarning='';
for(const [queue,flush] of [[queueNewOrderAlerts,flushOrderAlerts],[queueBranchShipments,flushBranchShipments]]){
 try{
  if(queue===queueNewOrderAlerts){
   await queueOrderChangeAlerts(state,next,env,url.origin,doc.version+1,input.specialRequestImages);
   await queueNewOrderAlerts(state,next,env,url.origin,input.orderReport);
  }
  else await queueBranchShipments(state,next,env,url.origin,input.shipmentReports);
  const task=flush(env).catch(()=>{});
  if(ctx?.waitUntil)ctx.waitUntil(task);else await task;
 }catch{lineWarning='บันทึกข้อมูลแล้ว แต่เตรียมแจ้ง LINE บางส่วนไม่สำเร็จ กรุณาตรวจสถานะ LINE ในแดชบอร์ด'}
}
return json({ok:true,state:visibleState(next,user),version:doc.version+1,normalized:!!doc.storageFormat,canonicalTransfers:(next.branchTransfers||[]).filter((t:any)=>t.backdated&&!(state.branchTransfers||[]).some((old:any)=>old.id===t.id)),...(lineWarning?{lineWarning}:{})})}
return json({},404)}catch(e){if(e instanceof Denied)return json({error:e.message},403);console.error('central request failed',String(e));return json({error:String(e).includes('maximum DB size')?'ฐานข้อมูลกลางเต็ม กรุณาให้ผู้ดูแลเปิดเมนูพื้นที่เก็บข้อมูลเพื่อตรวจและจัดการสำเนาที่ตรวจสอบแล้ว':'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง'},500)}}
