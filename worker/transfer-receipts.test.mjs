import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {transferReceiptApi} from './transfer-receipts.js';
import {visibleState} from './policy.js';

const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Bangkok'});
const source={id:'A',email:'sender',role:'branch',branch:'A'};
const recipient={id:'B',email:'recipient',role:'branch',branch:'B'};
const central={id:'C',email:'manager',role:'manager'};

function setup(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE documents(id TEXT PRIMARY KEY, body TEXT NOT NULL, version INTEGER NOT NULL)');
 const state={branches:[{id:'A'},{id:'B'}],products:[],orders:[],
  branchTransfers:[{id:'bt',from:'A',to:'B',date:today,status:'received',items:[
   {id:'dumpling',name:'ขนมจีบกุ้ง',qty:3,receivedQty:3,unit:'กล่อง',unitCost:30},
   {id:'other',name:'อีกเมนู',qty:1,receivedQty:1,unit:'กล่อง',unitCost:null},
  ]}]};
 sql.prepare('INSERT INTO documents VALUES(?,?,1)').run('main',JSON.stringify(state));
 const db={
  prepare(query){
   const statement=sql.prepare(query);
   return {async first(){return statement.get()},bind(...args){return {async first(){return statement.get(...args)},run(){return {meta:statement.run(...args)}}}}};
  },
  async batch(commands){return commands.map(statement=>statement.run())},
 };
 const post=(user,body)=>transferReceiptApi(new Request('https://example.test/api/central/transfer-receipt',{
  method:'POST',body:JSON.stringify(body),
 }),db,user);
 const stored=()=>JSON.parse(sql.prepare("SELECT body FROM documents WHERE id='main'").get().body);
 return {post,stored};
}
const correction=(quantities,revision=0)=>({action:'correct',id:'bt',revision,quantities,reason:'ตรวจนับอีกครั้ง'});
const returnRequest=(quantities,revision=0)=>({action:'return',id:'bt',requestId:crypto.randomUUID(),revision,date:today,plannedDate:today,quantities,note:'เตรียมขาย'});

test('recipient can correct a previously confirmed receipt with an audit trail; another user cannot overwrite it',async()=>{
 const {post,stored}=setup();
 assert.equal((await post(source,correction([2,1]))).status,403);
 assert.equal((await post({...central,centralEditsLocked:true},correction([2,1]))).status,403);
 assert.equal((await post(recipient,correction([2,1]))).status,200);
 const transfer=stored().branchTransfers[0];
 assert.equal(transfer.receiptRevision,1);
 assert.deepEqual(transfer.receiptEdits[0].before,[3,1]);
 assert.deepEqual(transfer.receiptEdits[0].after,[2,1]);
 assert.equal(transfer.receiptEdits[0].actor.id,recipient.id);
 assert.equal((await post(recipient,correction([2,1]))).status,200);
 assert.equal((await post(central,correction([1,1]))).status,409);
 assert.equal((await post(central,correction([1,1],1))).status,200);
});

test('office returns reserve the linked quantity, are idempotent and expose actual intake only after office confirmation',async()=>{
 const {post,stored}=setup();
 const request=returnRequest([2,0]);
 assert.equal((await post(source,request)).status,403);
 const {officeReturn:sent}=await (await post(recipient,request)).json();
 assert.equal(sent.status,'sent');
 assert.equal(sent.items[0].unitCost,30);
 assert.equal(sent.items[0].receivedQty,null);
 assert.equal((await post(recipient,request)).status,200);
 assert.equal((await post(recipient,returnRequest([2,0]))).status,409);
 assert.equal((await post(recipient,correction([1,1]))).status,409);
 assert.equal(stored().officeReturns.length,1);
 assert.equal(visibleState(stored(),source).officeReturns.length,0);
 assert.equal(visibleState(stored(),recipient).officeReturns.length,1);
 const intake={action:'receive-return',id:sent.id,quantities:[1],note:'ตรวจรับได้ 1 กล่อง'};
 assert.equal((await post(recipient,intake)).status,403);
 assert.equal((await post(central,{...intake,quantities:[3]})).status,400);
 assert.equal((await post(central,intake)).status,200);
 assert.equal(stored().officeReturns[0].items[0].receivedQty,1);
 assert.equal(stored().officeReturns[0].receivedBy.id,central.id);
 assert.equal((await post(central,intake)).status,200);
 assert.equal((await post(central,{...intake,quantities:[2]})).status,409);
 assert.equal(stored().branchTransfers[0].items[0].receivedQty,3);
});

test('competing return requests cannot both reserve the same stock',async()=>{
 const {post,stored}=setup();
 const results=await Promise.all([post(recipient,returnRequest([2,0])),post(central,returnRequest([2,0]))]);
 assert.deepEqual(results.map(response=>response.status).sort(),[200,409]);
 assert.equal(stored().officeReturns.length,1);
});
