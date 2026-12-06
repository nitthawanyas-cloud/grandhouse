// Lossless, checksummed backups in the existing database. No new storage service.
const encoder=new TextEncoder(),decoder=new TextDecoder();
export const byteSize=value=>encoder.encode(typeof value==='string'?value:JSON.stringify(value)).byteLength;
export async function digest(text){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('')}
export async function packDocument(text){
 const raw=encoder.encode(text),compressed=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 let binary='';for(let i=0;i<compressed.length;i+=8192)binary+=String.fromCharCode(...compressed.subarray(i,i+8192));
 const packed=JSON.stringify({format:'grand-house-gzip-v1',sha256:await digest(text),rawBytes:raw.length,data:btoa(binary)});
 if(await unpackDocument(packed)!==text)throw Error('ทดสอบกู้คืนข้อมูลสำรองไม่ผ่าน');
 return packed;
}
export async function unpackDocument(body){
 const obj=JSON.parse(body);if(obj?.format!=='grand-house-gzip-v1')return body;
 if(!Number.isInteger(obj.rawBytes)||obj.rawBytes<0||obj.rawBytes>50000000||typeof obj.data!=='string')throw Error('รูปแบบข้อมูลสำรองไม่ถูกต้อง');
 const bytes=Uint8Array.from(atob(obj.data),c=>c.charCodeAt(0));
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();let size=0;const chunks=[];
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>obj.rawBytes||size>50000000){await reader.cancel();throw Error('ขนาดข้อมูลสำรองไม่ตรง')}chunks.push(value)}
 const raw=new Uint8Array(size);let offset=0;for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.length}
 const text=decoder.decode(raw);if(size!==obj.rawBytes||await digest(text)!==obj.sha256)throw Error('ข้อมูลสำรองเสียหาย / checksum ไม่ตรง');return text;
}
export function restoreStateText(text){
 const state=JSON.parse(text);if(!state||!Array.isArray(state.orders)||!Array.isArray(state.products)||!Array.isArray(state.branches))throw Error('ข้อมูลสำรองไม่ใช่ฐานงานเบิก');
 const ids=new Set();for(const o of state.orders){if(!o?.id||ids.has(o.id)||!Array.isArray(o.items)||!state.branches.some(b=>b.id===o.branch))throw Error('ข้อมูลใบเบิกในสำเนาไม่สมบูรณ์');ids.add(o.id)}
 return state;
}
