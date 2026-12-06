const settingsId='central-manager-edit-access';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
export function canManageCentralEditAccess(user:any){
 return user.role==='admin'||user.role==='manager'&&user.email==='chananchida';
}
export async function centralEditsLocked(db:any,user:any){
 if(user.role!=='manager'||canManageCentralEditAccess(user))return false;
 return !await centralEditsEnabled(db);
}
async function centralEditsEnabled(db:any){
 const doc=await db.prepare('SELECT body FROM documents WHERE id=?').bind(settingsId).first();
 return !doc||JSON.parse(doc.body).enabled===true;
}
export async function centralEditAccess(req:Request,db:any,user:any){
 if(!canManageCentralEditAccess(user))return json({error:'เฉพาะเจ้าของและผู้จัดการเว็บกลาง'},403);
 if(req.method==='GET')return json({enabled:await centralEditsEnabled(db)});
 if(req.method!=='PUT')return json({},405);
 const input=await req.json() as {enabled?:boolean};
 if(typeof input?.enabled!=='boolean')return json({error:'สถานะสิทธิ์ไม่ถูกต้อง'},400);
 await db.batch([
  db.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET body=excluded.body,version=version+1').bind(settingsId,JSON.stringify({enabled:input.enabled})),
  db.prepare('INSERT INTO audit(actor,action,at) VALUES(?,?,?)').bind(user.id,'central-manager-edit:'+input.enabled,new Date().toISOString())
 ]);
 return json({enabled:input.enabled});
}
