const prefix='product-photo:';
const maxBytes=96*1024;
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});

export async function productPhotos(req:Request,db:any,role:string){
 const id=new URL(req.url).searchParams.get('id');
 if(req.method==='GET'&&id===null){
  const rows=await db.prepare("SELECT id,version FROM documents WHERE id LIKE 'product-photo:%' AND body<>''").all();
  return reply({photos:rows.results.map((row:any)=>[row.id.slice(prefix.length),row.version])});
 }
 if(!id||id.length>160)return reply({error:'รหัสสินค้าไม่ถูกต้อง'},400);
 const key=prefix+id;
 if(req.method==='GET'){
  const row=await db.prepare('SELECT body,version FROM documents WHERE id=?').bind(key).first();
  if(!row?.body)return reply({error:'ยังไม่มีรูปสินค้า'},404);
  return new Response(Uint8Array.from(atob(row.body),c=>c.charCodeAt(0)),{headers:{
   'content-type':'image/jpeg','x-content-type-options':'nosniff','cache-control':'private, max-age=60'
  }});
 }
 if(req.method!=='PUT'&&req.method!=='DELETE')return reply({},405);
 if(!['admin','manager'].includes(role))return reply({error:'เฉพาะผู้ดูแลเว็บกลาง'},403);
 const doc=await db.prepare("SELECT body FROM documents WHERE id='main'").first();
 if(!doc||!JSON.parse(doc.body).products.some((p:any)=>p.id===id))return reply({error:'ไม่พบสินค้า'},404);
 let encoded='';
 if(req.method==='PUT'){
  if(req.headers.get('content-type')!=='image/jpeg')return reply({error:'รูปสินค้าไม่ถูกต้อง'},415);
  const reader=req.body?.getReader();
  if(!reader)return reply({error:'กรุณาเลือกรูป'},400);
  const bytes=new Uint8Array(maxBytes);
  let size=0;
  while(true){
   const chunk=await reader.read();
   if(chunk.done)break;
   if(size+chunk.value.length>maxBytes){await reader.cancel();return reply({error:'รูปใหญ่เกินไป'},413)}
   bytes.set(chunk.value,size);size+=chunk.value.length;
  }
  if(size<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255||bytes[size-2]!==255||bytes[size-1]!==217)return reply({error:'ไฟล์รูป JPEG ไม่ถูกต้อง'},400);
  for(let i=0;i<size;i+=8192)encoded+=String.fromCharCode(...bytes.subarray(i,Math.min(size,i+8192)));
  encoded=btoa(encoded);
 }
 const saved=await db.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET body=excluded.body,version=version+1 RETURNING version').bind(key,encoded).first();
 return reply({version:encoded?saved.version:null});
}
