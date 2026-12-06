import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {packDocument,unpackDocument,digest,byteSize,restoreStateText} from './storage-codec.js';
import {storageStatus,compactBackups,createMonthlyArchive,readArchives,restoreArchivedOrder,preparePurge,executePurge,restorePurgedOrders,maintainStorageAfterSave} from './storage-maintenance.js';
import {costRowsForOrders} from './shipment-costs.js';import {inventoryBalance} from './inventory.js';import {applyState} from './policy.js';import {commitOrderState} from './order-durability.js';
import {loadWorker} from './test-worker-loader.mjs';
function setup(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE documents(id TEXT PRIMARY KEY,body TEXT NOT NULL,version INTEGER NOT NULL); CREATE TABLE audit(id INTEGER PRIMARY KEY,actor TEXT,action TEXT,at TEXT)');
 const meta=changes=>({changes:Number(changes),size_after:sql.prepare('PRAGMA page_count').get().page_count*sql.prepare('PRAGMA page_size').get().page_size});
 const db={prepare(query){let params=[];const stmt=sql.prepare(query);return {bind(...args){params=args;return this},async first(){return stmt.get(...params)||null},async all(){return {results:stmt.all(...params),meta:meta(0)}},run(){const r=stmt.run(...params);return {meta:meta(r.changes)}}}},async batch(statements){sql.exec('BEGIN');try{const out=statements.map(s=>s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 const item={id:'P',productName:'ข้าว',productUnit:'ถุง',department:'ห้องอาหาร',qty:4,packed:0,shipped:4,received:4};
 const state={branches:[{id:'B',name:'สาขา',active:true}],products:[{id:'P',name:'ข้าว',unit:'ถุง',category:'อาหาร',department:'ห้องอาหาร',cost:3,active:true}],orders:[{id:'DONE',branch:'B',deliveryDate:'2026-11-04',created:1,status:'done',items:[item],shipments:[{id:'SHIP',date:'2026-11-04',items:[{id:'P',name:'ข้าว',unit:'ถุง',qty:4,unitCost:3,source:'central'}]}],logs:[{message:'ประวัติ '.repeat(200)}],hiddenFromSummary:true,deletedAt:1},{id:'OPEN',branch:'B',deliveryDate:'2026-11-04',created:1,status:'issue',items:[{...item,qty:8}],shipments:[]},{id:'CANCEL',branch:'B',deliveryDate:'2026-11-04',created:1,status:'canceled',deletedAt:1,items:[{...item,shipped:0,received:0}],shipments:[],logs:[]}],staff:[],dailyLeftovers:{B:{'2026-11-04':{items:{P:{qty:2}}}}},inventory:{version:'v1',items:[{id:'S',name:'ข้าว',unit:'ถุง',opening:10,cost:3,target:0}],links:{P:'S'},movements:[{id:'ship:SHIP:S',orderId:'DONE',stockId:'S',type:'shipment',qty:-4}]}};
 sql.prepare('INSERT INTO documents VALUES(?,?,1)').run('main',JSON.stringify(state));
 const read=()=>JSON.parse(sql.prepare("SELECT body FROM documents WHERE id='main'").get().body);
 return {db,sql,state,read};
}
test('codec restores exactly and rejects damaged checksum before any cleanup',async()=>{
 const text=JSON.stringify({thai:'ใบเบิก '.repeat(1000)}),packed=await packDocument(text);assert.ok(byteSize(packed)<byteSize(text));assert.equal(await unpackDocument(packed),text);
 const corrupted=JSON.parse(packed);corrupted.sha256='0'.repeat(64);await assert.rejects(unpackDocument(JSON.stringify(corrupted)),/checksum/);
 assert.throws(()=>restoreStateText('{}'),/ฐานงานเบิก/);
});
test('live metrics use actual database bytes and report dependencies of soft-deleted shipments',async()=>{
 const {db,sql}=setup();const status=await storageStatus(db);assert.equal(status.databaseBytes,sql.prepare('PRAGMA page_count').get().page_count*4096);assert.equal(status.deleted.length,2);
 const sent=status.deleted.find(o=>o.id==='DONE');assert.equal(sent.shipments,1);assert.equal(sent.stockMovements,1);assert.equal(sent.knownCost,12);assert.equal(sent.purgeEligible,false);
 assert.equal(status.deleted.find(o=>o.id==='CANCEL').purgeEligible,true);assert.equal(status.limitBytes,null);sql.close();
});
test('legacy backups are verified, compressed and restored into an isolated SQLite database; main and finance remain untouched',async()=>{
 const {db,sql,state,read}=setup();const original=JSON.stringify(state);sql.prepare('INSERT INTO documents VALUES(?,?,7)').run('state-version-backup:OLD',original);sql.prepare('INSERT INTO documents VALUES(?,?,1)').run('cash-close:old','{"amount":1234}');
 const result=await compactBackups(db,'owner');assert.equal(result.results[0].restoreVerified,true);assert.ok(result.results[0].afterBytes<result.results[0].beforeBytes);assert.deepEqual(read(),state);assert.equal(sql.prepare("SELECT body FROM documents WHERE id='cash-close:old'").get().body,'{"amount":1234}');
 const row=sql.prepare("SELECT body FROM documents WHERE id='state-version-backup:OLD'").get();const restored=await unpackDocument(row.body);assert.equal(restored,original);
 const isolated=new DatabaseSync(':memory:');isolated.exec('CREATE TABLE documents(id TEXT PRIMARY KEY,body TEXT,version INTEGER)');isolated.prepare('INSERT INTO documents VALUES(?,?,7)').run('main',restored);assert.equal(isolated.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.deepEqual(JSON.parse(isolated.prepare("SELECT body FROM documents WHERE id='main'").get().body),state);isolated.close();sql.close();
});
test('monthly archive excludes outstanding work and retains identical cost, stock, leftovers and delivery quantities',async()=>{
 const {db,sql,state,read}=setup(),costBefore=costRowsForOrders(state.orders),balance=inventoryBalance(state.inventory,'S');
 const result=await createMonthlyArchive(db,'2026-11','owner');assert.equal(result.archived,2);assert.equal(result.restoreVerified,true);const current=read();assert.ok(current.orders.find(o=>o.id==='DONE').archiveRef);assert.equal(current.orders.find(o=>o.id==='DONE').logs.length,0);assert.equal(current.orders.find(o=>o.id==='OPEN').archiveRef,undefined);
 assert.deepEqual(costRowsForOrders(current.orders),costBefore);assert.deepEqual(current.inventory,state.inventory);assert.deepEqual(current.dailyLeftovers,state.dailyLeftovers);assert.equal(inventoryBalance(current.inventory,'S'),balance);
 const found=await readArchives(db,{month:'2026-11',q:'ข้าว',branch:'B'});assert.equal(found.orders.length,2);assert.deepEqual(found.orders.find(o=>o.id==='DONE').logs,state.orders[0].logs);
 assert.equal((await createMonthlyArchive(db,'2026-11','owner')).archived,0);
 await restoreArchivedOrder(db,'DONE','owner');assert.equal(read().orders.find(o=>o.id==='DONE').archiveRef,undefined);assert.deepEqual(costRowsForOrders(read().orders),costBefore);assert.equal(read().inventory.movements.length,1);sql.close();
});
test('purge requires verified same-version backup, refuses dispatched orders, and is restorable without stock deductions',async()=>{
 const {db,sql,state,read}=setup();await assert.rejects(preparePurge(db,['DONE'],'owner'),/ล้างได้เฉพาะ/);
 const plan=await preparePurge(db,['CANCEL'],'owner');assert.equal(plan.restoreVerified,true);assert.equal(read().orders.length,3);
 await assert.rejects(executePurge(db,plan.token,'invalid','owner'),/สำเนา/);await assert.rejects(executePurge(db,plan.token,plan.sha256,'someone'),/ผู้ดำเนินการ/);
 const result=await executePurge(db,plan.token,plan.sha256,'owner');assert.deepEqual(result.purged,['CANCEL']);assert.equal(read().orders.length,2);assert.deepEqual(read().inventory,state.inventory);assert.deepEqual(read().dailyLeftovers,state.dailyLeftovers);
 const stale={...read(),orders:state.orders};assert.throws(()=>applyState(read(),stale,{id:'owner',role:'admin'}),/ล้างจากงานปัจจุบัน/);
 const restored=await restorePurgedOrders(db,plan.token,'owner');assert.equal(restored.stockUnchanged,true);assert.deepEqual(read().orders.find(o=>o.id==='CANCEL'),state.orders.find(o=>o.id==='CANCEL'));assert.equal(read().inventory.movements.length,1);
 await assert.rejects(restorePurgedOrders(db,plan.token,'owner'),/รายการซ้ำ/);sql.close();
});
test('a concurrent save after verification blocks purge before removal',async()=>{
 const {db,sql,read}=setup();const plan=await preparePurge(db,['CANCEL'],'owner');sql.exec("UPDATE documents SET version=version+1 WHERE id='main'");await assert.rejects(executePurge(db,plan.token,plan.sha256,'owner'),/มีข้อมูลใหม่/);assert.equal(read().orders.length,3);sql.close();
});
test('central archived ledgers cannot be edited by stale whole-state writes',async()=>{
 const {db,sql,read}=setup();await createMonthlyArchive(db,'2026-11','owner');const prior=read(),changed=structuredClone(prior);changed.orders[0].items[0].qty=100;assert.throws(()=>applyState(prior,changed,{role:'admin',id:'owner'}),/คลังรายเดือน/);sql.close();
});
test('repeated saves keep one daily compressed checkpoint and journal each data change without per-save full snapshots',async()=>{
 const {db,sql,read}=setup();let old=read();for(let i=0;i<5;i++){const next={...old,noteForTest:i};const version=sql.prepare("SELECT version FROM documents WHERE id='main'").get().version;assert.equal((await commitOrderState(db,old,next,version,'owner')).meta.changes,1);old=next}
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM documents WHERE id LIKE 'main-backup:%'").get().n,1);assert.equal(sql.prepare("SELECT COUNT(*) n FROM documents WHERE id LIKE 'state-version-backup:%'").get().n,0);assert.equal(sql.prepare("SELECT COUNT(*) n FROM documents WHERE id LIKE 'order-journal:%'").get().n,5);
 const journals=sql.prepare("SELECT body FROM documents WHERE id LIKE 'order-journal:%'").all();const records=[];for(const j of journals)records.push(JSON.parse(await unpackDocument(j.body)));assert.ok(records.every(j=>j.stateChanges.noteForTest));sql.close();
});
test('storage API checks both server-side role and same-origin write permission',async()=>{
 const {db,sql}=setup(),api=loadWorker('worker/storage-api.ts',{'./central-edit-access':{canManageCentralEditAccess:u=>u.email==='owner'}}).storageApi;
 for(const user of [{role:'branch',email:'owner'},{role:'manager',email:'other'}])assert.equal((await api(new Request('https://site.test/api/central/storage'),{DB:db},user)).status,403);
 const admin={id:'owner',role:'admin',email:'owner'};assert.equal((await api(new Request('https://site.test/api/central/storage?action=compact',{method:'POST',headers:{origin:'https://attacker.test'},body:'{}'}),{DB:db},admin)).status,403);assert.equal((await api(new Request('https://site.test/api/central/storage'),{DB:db},admin)).status,200);sql.close();
});

test('successful-save maintenance has a one-minute lease and skips already verified compressed copies',async()=>{
 const {db,sql,state}=setup();sql.prepare('INSERT INTO documents VALUES(?,?,1)').run('state-version-backup:1',JSON.stringify(state));
 const first=await maintainStorageAfterSave(db,100000);assert.equal(first.leased,true);assert.equal(first.processed,1);
 sql.prepare('INSERT INTO documents VALUES(?,?,1)').run('state-version-backup:2',JSON.stringify(state));
 assert.equal((await maintainStorageAfterSave(db,100001)).leased,false);
 const next=await maintainStorageAfterSave(db,160001);assert.equal(next.processed,1);
 assert.equal((await compactBackups(db,'owner')).results.length,0);sql.close();
});

test('retired requisition LINE history is backed up and removed without touching OA, cash, shipments, market or shared images',async()=>{
 const {clearRetiredLineHistory}=await import('./retired-line-history.js');const {db,sql,state,read}=setup();
 const jobs=[{id:'line-new-order:A',body:'{"encrypted":"old notice"}',version:2},{id:'line-new-order:cancel:B',body:'{"encrypted":"old cancellation"}',version:3}];
 for(const row of jobs)sql.prepare('INSERT INTO documents VALUES(?,?,?)').run(row.id,row.body,row.version);
 const keep=['line-connection-v1','line-cash-close:A','line-branch-shipment:A','line-market-report:2026-12-06','cash-report-image:shared'];for(const id of keep)sql.prepare('INSERT INTO documents VALUES(?,?,1)').run(id,'{"preserve":true}');
 const result=await clearRetiredLineHistory(db,'owner');assert.equal(result.cleared,2);assert.equal(result.restoreVerified,true);assert.equal(result.hasMore,false);for(const id of keep)assert.ok(sql.prepare('SELECT id FROM documents WHERE id=?').get(id));
 const backup=JSON.parse(await unpackDocument(sql.prepare('SELECT body FROM documents WHERE id=?').get(result.archiveId).body));assert.deepEqual(backup.rows,jobs);assert.deepEqual(read(),state);
 assert.equal((await clearRetiredLineHistory(db,'owner')).cleared,0);sql.close();
});

test('background housekeeping also retires the explicitly disabled requisition LINE history',async()=>{
 const {db,sql,state,read}=setup();sql.prepare('INSERT INTO documents VALUES(?,?,1)').run('line-new-order:old','{"ciphertext":"example"}');
 const result=await maintainStorageAfterSave(db,100000);assert.equal(result.lineHistory.cleared,1);assert.equal((await storageStatus(db)).retiredLineJobs,0);assert.deepEqual(read(),state);sql.close();
});
