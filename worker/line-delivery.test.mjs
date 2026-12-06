import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {queueBranchShipments,flushBranchShipments,queueNewOrderAlerts,flushOrderAlerts,recentOrderAlerts,queueCashAlert,flushCashAlerts,recentCashAlerts,listLineDeliveries,confirmLineDelivery,sendMonthlyCashReport,requisitionLineStatus,requisitionImageSource,setRequisitionImagesSaved,sendRequisitionNotification} from './line-delivery.js';import {sealLineConfig} from './line-security.js';
async function setup(extra={}){const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE documents(id TEXT PRIMARY KEY,body TEXT,version INTEGER)');const env={GH_LINE_CONFIG_KEY:'test-key',DB:{prepare(query){const stmt=(args=[])=>({bind(...a){return stmt(a)},async first(){return sql.prepare(query).get(...args)},async run(){return {meta:{changes:sql.prepare(query).run(...args).changes}}},async all(){return {results:sql.prepare(query).all(...args)}}});return stmt()}}};sql.prepare('INSERT INTO documents VALUES(?,?,1)').run('line-connection-v1',await sealLineConfig({token:'fake-token',secret:'fake-secret',bot:{userId:'BOT'},target:{type:'group',id:'C'+'a'.repeat(32)},...extra},env.GH_LINE_CONFIG_KEY));return env}
const old={orders:[]},next={orders:[{id:'TEST-NEW',branch:'B',status:'pending',deliveryDate:'2026-11-04',items:[{id:'P',qty:2}]}],branches:[{id:'B',name:'สาขาทดสอบ'}]};
test('new confirmed orders enqueue once, save edits create no extra alert, and sent jobs never resend',async()=>{const env=await setup();assert.equal(await queueNewOrderAlerts(old,next,env,'https://test.local'),1);assert.equal(await queueNewOrderAlerts(old,next,env,'https://test.local'),0);assert.equal(await queueNewOrderAlerts(next,next,env,'https://test.local'),0);let calls=0;const run=await flushOrderAlerts(env,async(url,opts)=>{calls++;const body=JSON.parse(opts.body);assert.match(body.messages[0].text,/สาขาทดสอบ/);assert.match(body.messages[0].text,/TEST-NEW/);assert.match(body.messages[0].text,/1 รายการ/);assert.equal(body.to,'C'+'a'.repeat(32));return Response.json({})});assert.equal(run.sent,1);await flushOrderAlerts(env,async()=>{calls++;return Response.json({})});assert.equal(calls,1);assert.equal((await recentOrderAlerts(env))[0].job.status,'sent')});
test('failed jobs preserve the order and stable retry key; paused alerts do not enqueue',async()=>{const paused=await setup({orderAlertsEnabled:false});assert.equal(await queueNewOrderAlerts(old,next,paused,'https://test.local'),0);const env=await setup();await queueNewOrderAlerts(old,next,env,'https://test.local');let key;await flushOrderAlerts(env,async(url,o)=>{key=o.headers['X-Line-Retry-Key'];return Response.json({message:'Invalid access token'},{status:401})});let rows=await recentOrderAlerts(env);assert.equal(rows[0].job.status,'failed');assert.match(rows[0].job.error,/HTTP 401/);assert.equal(next.orders[0].status,'pending');await flushOrderAlerts(env,async(url,o)=>{assert.equal(o.headers['X-Line-Retry-Key'],key);return new Response('',{status:409,headers:{'x-line-accepted-request-id':'already-accepted'}})},true);rows=await recentOrderAlerts(env);assert.equal(rows[0].job.status,'sent')});

test('cash reports use only the enabled cash group and do not duplicate a submission',async()=>{
 const target={type:'group',id:'C'+'b'.repeat(32)};
 const branch={id:'B',name:'สาขาทดสอบ'};
 const event={action:'approve',status:'approved',submittedBy:'maker',actor:'staff',at:Date.now(),values:{float:20000,bank:30000,nextFloat:20000,cashSales:50000,transferSales:30000,lineManSales:100000,lineManFee:32200,expenses:6000,counted:64000,envelope:0,currentFloat:20000}};
 const queue=env=>queueCashAlert(env,branch,'2026-11-10',event,2,'https://test.local','data:image/jpeg;base64,/9j/AA==');
 const disabled=await setup({cashTarget:target});
 assert.equal(await queue(disabled),0);
 const env=await setup({cashTarget:target,cashAlertsEnabled:true});
 assert.equal(await queue(env),1);
 assert.equal(await queue(env),0);
 assert.equal((await recentOrderAlerts(env)).length,0);
 assert.equal((await recentCashAlerts(env)).length,1);
 const send=async(_url,opts)=>{
  const body=JSON.parse(opts.body);
  assert.equal(body.to,target.id);
  assert.equal(body.messages.length,1);assert.equal(body.messages[0].type,'image');
  return Response.json({});
 };
 assert.equal((await flushCashAlerts(env,send)).sent,1);
 assert.equal((await flushCashAlerts(env,send)).sent,0);
});

test('backdated requisitions never enqueue while normal and advance orders still notify',async()=>{
 const env=await setup();
 const state=structuredClone(next);
 state.orders=[
  {...next.orders[0],id:'BACKDATED',backdated:true},
  {...next.orders[0],id:'NORMAL'},
  {...next.orders[0],id:'ADVANCE',status:'scheduled',advance:true},
 ];
 assert.equal(await queueNewOrderAlerts(old,state,env,'https://test.local'),2);
 assert.deepEqual((await recentOrderAlerts(env)).map(r=>r.job.orderId).sort(),['ADVANCE','NORMAL']);
 assert.equal(state.orders[0].backdated,true);
});

test('previously queued backdated requisitions are skipped on automatic flush and manual retry',async()=>{
 const env=await setup();
 await queueNewOrderAlerts(old,next,env,'https://test.local');
 const state={...next,orders:next.orders.map(o=>({...o,backdated:true}))};
 await env.DB.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1)').bind('main',JSON.stringify(state)).run();
 const fetcher=()=>{throw new Error('Backdated requisitions must never reach LINE')};
 assert.deepEqual(await flushOrderAlerts(env,fetcher),{sent:0,failed:0});
 assert.equal((await recentOrderAlerts(env))[0].job.status,'skipped');
 assert.deepEqual(await flushOrderAlerts(env,fetcher,true),{sent:0,failed:0});
});

test('confirmed shipments send images once to the central group and exclude backdated orders',async()=>{
 const group={type:'group',id:'C'+'d'.repeat(32)};
 const env=await setup({branchTargets:{B:group}});
 const packed={...next,products:[],orders:next.orders.map(o=>({...o,status:'ready',shipments:[]}))};
 assert.equal(await queueBranchShipments(old,packed,env,'https://test.local'),0);
 const sent=structuredClone(packed);
 sent.orders[0].shipments=[{id:'BATCH',date:'2026-11-13',items:[{id:'P',name:'ข้าว',qty:2.25,unit:'กก.'}]}];
 const images=[{orderId:sent.orders[0].id,batchId:'BATCH',images:['data:image/jpeg;base64,/9j/AA==']}];
 assert.equal(await queueBranchShipments(packed,sent,env,'https://test.local',images),1);
 assert.equal(await queueBranchShipments(packed,sent,env,'https://test.local'),0);
 let calls=0;
 const send=async(_url,opts)=>{calls++;const body=JSON.parse(opts.body);assert.equal(body.to,'C'+'a'.repeat(32));assert.equal(body.messages[0].type,'image');assert.match(body.messages[0].originalContentUrl,/cash-report-images/);return Response.json({})};
 assert.equal((await flushBranchShipments(env,send)).sent,1);
 await flushBranchShipments(env,send);assert.equal(calls,1);
 const backdated=structuredClone(sent);backdated.orders[0].id='PAST';backdated.orders[0].backdated=true;
 assert.equal(await queueBranchShipments(old,backdated,env,'https://test.local'),0);
 const other=structuredClone(sent);other.orders[0].id='NO-IMAGE';
 assert.equal(await queueBranchShipments(old,other,env,'https://test.local'),1);
 assert.equal((await flushBranchShipments(env,send)).sent,0);
 assert.equal(calls,1);
});
test('cash image delivery uses immutable image URL, correct group, concise caption and retry deduplication',async()=>{
 const env=await setup({cashAlertsEnabled:true,cashTarget:{type:'group',id:'C'+'b'.repeat(32)}});const event={action:'approve',status:'approved',submittedBy:'maker',actor:'staff',values:{cashSales:10000,transferSales:20000,counted:10000,expenses:0}};
 await queueCashAlert(env,{id:'B',name:'ภูดอย'},'2026-11-17',event,1,'https://test.local','data:image/jpeg;base64,/9j/AA==');let calls=0;
 await flushCashAlerts(env,async(url,options)=>{calls++;const body=JSON.parse(options.body);assert.equal(body.messages[0].type,'image');assert.match(body.messages[0].originalContentUrl,/^https:\/\/test.local\/cash-report-images\/[a-f0-9-]+\.jpg$/);assert.equal(body.messages[0].previewImageUrl,body.messages[0].originalContentUrl);assert.equal(body.messages.length,1);assert.equal(body.messages[0].text,undefined);return Response.json({})});
 await flushCashAlerts(env,async()=>{calls++;return Response.json({})});assert.equal(calls,1);
});
test('first submission never sends; second confirmation or central delegate creates one final notice',async()=>{
 const env=await setup({cashAlertsEnabled:true,cashTarget:{type:'group',id:'C'+'b'.repeat(32)}}),branch={id:'B',name:'ภูดอย'},values={cashSales:10000,counted:10000};
 assert.equal(await queueCashAlert(env,branch,'2026-11-17',{action:'submit',status:'submitted',actor:'maker',values},1,'https://test.local'),0);
 assert.equal((await recentCashAlerts(env)).length,0);
 const event={action:'central-approve',status:'approved',actor:'central',submittedBy:'maker',approvedByCentral:true,values};
 assert.equal(await queueCashAlert(env,branch,'2026-11-17',event,2,'https://test.local','data:image/jpeg;base64,/9j/AA=='),1);assert.equal(await queueCashAlert(env,branch,'2026-11-17',event,2,'https://test.local','data:image/jpeg;base64,/9j/AA=='),0);
 const [{job}]=await recentCashAlerts(env);assert.match(job.text,/ผู้ส่ง: maker/);assert.match(job.text,/เว็บกลาง.*central/);assert.match(job.text,/ยืนยันยอดแล้ว/);
});

test('cash approval queues one text report when the browser cannot render an image',async()=>{
 const group={type:'group',id:'C'+'b'.repeat(32)};
 const env=await setup({cashAlertsEnabled:true,cashTarget:group});
 const branch={id:'B',name:'ภูดอย'};
 const approved={action:'approve',status:'approved',actor:'reviewer',values:{cashSales:12345,expenses:345}};
 assert.equal(await queueCashAlert(env,branch,'2026-11-18',approved,2,'https://test.local'),1);
 assert.equal(await queueCashAlert(env,branch,'2026-11-18',approved,2,'https://test.local'),0);
 const send=async(_url,{body})=>{
  const message=JSON.parse(body);
  assert.equal(message.to,group.id);
  assert.match(message.messages[0].text,/ภูดอย/);
  assert.match(message.messages[0].text,/ผู้ยืนยัน: reviewer/);
  return Response.json({});
 };
 assert.deepEqual(await flushCashAlerts(env,send),{sent:1,failed:0});
 assert.deepEqual(await flushCashAlerts(env,send),{sent:0,failed:0});
});

test('old or redirected jobs do not use up the delivery budget for new reports',async()=>{
 const group={type:'group',id:'C'+'b'.repeat(32)};
 const env=await setup({cashAlertsEnabled:true,cashTarget:group});
 for(let i=0;i<6;i++){
  const job={createdAt:Date.now()-86400000,orderId:'old-'+i,status:'failed',attempts:1,target:i%2?group:{type:'group',id:'old-group'},botId:'BOT',finalOnly:true};
  await env.DB.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1)').bind('line-cash-close:old-'+i,await sealLineConfig(job,env.GH_LINE_CONFIG_KEY)).run();
 }
 await queueCashAlert(env,{id:'B',name:'ภูดอย'},'2026-11-18',{action:'approve',status:'approved',values:{}},2,'https://test.local');
 assert.deepEqual(await flushCashAlerts(env,async()=>Response.json({}),true),{sent:1,failed:0});
 assert.equal((await recentCashAlerts(env)).filter(row=>row.job.status==='failed').length,6);
});

test('unified queue includes all configured categories, and confirmation sends only the chosen job once',async()=>{
 const group=id=>({type:'group',id:'C'+id.repeat(32)});
 const env=await setup({cashAlertsEnabled:true,cashTarget:group('c'),branchTargets:{B:group('b')}});
 const saved=structuredClone(next);
 saved.products=[];
 saved.orders[0].shipments=[{id:'BATCH',date:'2026-11-26',items:[{id:'P',name:'ข้าว',qty:2,unit:'กล่อง'}]}];
 await queueNewOrderAlerts(old,saved,env,'https://test.local');
 await queueBranchShipments(old,saved,env,'https://test.local',[{orderId:saved.orders[0].id,batchId:'BATCH',images:['data:image/jpeg;base64,/9j/AA==']}]);
 await queueCashAlert(env,saved.branches[0],'2026-11-26',{status:'approved',action:'approve',values:{}},1,'https://test.local');
 await env.DB.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1)').bind('cash-close:2026-11-26:B','{}').run();
 const rows=await listLineDeliveries(env);
 assert.deepEqual(rows.map(row=>row.type).sort(),['cash','order','shipment']);
 assert.ok(rows.every(row=>row.canSend));
 assert.ok(!JSON.stringify(rows).includes(group('b').id));
 const shipment=rows.find(row=>row.type==='shipment');
 let count=0;
 const fetcher=async (_url,{body})=>{
  count++;
  assert.equal(JSON.parse(body).to,group('a').id);
  return Response.json({});
 };
 await Promise.all([confirmLineDelivery(env,shipment.id,fetcher),confirmLineDelivery(env,shipment.id,fetcher)]);
 const confirmed=await confirmLineDelivery(env,shipment.id,fetcher);
 assert.equal(confirmed.status,'sent');
 assert.equal(confirmed.canSend,false);
 assert.equal(count,1);
 const unchanged=(await listLineDeliveries(env)).filter(row=>row.id!==shipment.id);
 assert.ok(unchanged.every(row=>row.status==='pending'));
 const expired={createdAt:Date.now()-24*60*60*1000,orderId:'expired',status:'failed',attempts:1,target:group('a'),botId:'BOT',retryKey:crypto.randomUUID()};
 const expiredId='line-new-order:expired';
 await env.DB.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1)').bind(expiredId,await sealLineConfig(expired,env.GH_LINE_CONFIG_KEY)).run();
 const held=await confirmLineDelivery(env,expiredId,fetcher);
 assert.match(held.hold,/พ้นช่วง/);
 assert.equal(count,1);
});

test('confirmation holds a cash report that has since been edited and retries monthly summaries with the same key',async()=>{
 const env=await setup({cashAlertsEnabled:true,cashTarget:{type:'group',id:'C'+'b'.repeat(32)}});
 await queueCashAlert(env,{id:'B',name:'ภูดอย'},'2026-11-26',{action:'approve',status:'approved',values:{}},1,'https://test.local');
 await env.DB.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,?)').bind('cash-close:2026-11-26:B','{}',2).run();
 const held=await confirmLineDelivery(env,'line-cash-close:2026-11-26:B:1',()=>assert.fail('stale report was sent'));
 assert.equal(held.canSend,false);
 assert.match(held.hold,/แก้ไขแล้ว/);
 let retryKey;
 const monthly=await sendMonthlyCashReport(env,'2026-11','Monthly report',['data:image/jpeg;base64,/9j/AA=='],'https://test.local',async(_url,{headers,body})=>{
  assert.equal(JSON.parse(body).messages[0].type,'image');
  retryKey=headers['X-Line-Retry-Key'];
  return Response.json({message:'Quota exceeded'},{status:429});
 });
 assert.equal(monthly.status,'failed');
 const job=(await listLineDeliveries(env)).find(row=>row.label==='สรุปปิดยอดเดือน 2026-11');
 assert.ok(job.canSend);
 const retried=await confirmLineDelivery(env,job.id,async(_url,{headers})=>{
  assert.equal(headers['X-Line-Retry-Key'],retryKey);
  return new Response('',{status:409,headers:{'x-line-accepted-request-id':'already-accepted'}});
 });
 assert.equal(retried.status,'sent');
});

test('LINE displays the short reference while retaining the full requisition key',async()=>{
 const env=await setup();
 const id='GH-261201-B05-f2246e8a-ff46-41da-8786-4432442ba412';
 const snapshot={...next,orders:[{...next.orders[0],id}]};
 assert.equal(await queueNewOrderAlerts(old,snapshot,env,'https://test.local'),1);
 const [{job}]=await recentOrderAlerts(env);
 assert.equal(job.orderId,id);
 assert.match(job.text,/ใบเบิก: F2246E8A\n/);
 assert.ok(!job.text.includes(id));
});

test('new order sends its grouped JPEG pages together and keeps the existing delivery deduplication',async()=>{
 const env=await setup();
 const jpeg='data:image/jpeg;base64,/9j/AA==';
 const report={orderId:next.orders[0].id,images:[jpeg,jpeg]};
 assert.equal(await queueNewOrderAlerts(old,next,env,'https://test.local',report),1);
 assert.equal(await queueNewOrderAlerts(old,next,env,'https://test.local',report),0);
 const [{job}]=await recentOrderAlerts(env);
 assert.equal(new Set(job.imageUrls).size,2);
 for(const url of job.imageUrls)assert.match(url,/^https:\/\/test.local\/cash-report-images\/[\da-f-]+\.jpg$/);
 let calls=0;
 const result=await flushOrderAlerts(env,async(_url,options)=>{
  calls++;
  const body=JSON.parse(options.body);
  assert.deepEqual(body.messages,job.imageUrls.map(url=>({type:'image',originalContentUrl:url,previewImageUrl:url})));
  return Response.json({});
 });
 assert.equal(result.sent,1);
 assert.equal(calls,1);
});

test('scheduled market reports exclude Pela and send once per Bangkok date; manual reports include Pela',async()=>{
 const {sendMarketLineReport}=await import('./line-delivery.js');
 const {marketReportDate}=await import('./market-report.js');
 const env=await setup(),date=marketReportDate();
 const rice={id:'RICE',name:'ข้าวสาร',unit:'ถุง',category:'วัตถุดิบ',ingredientSource:'market'};
 const marketOrder=(id,branch,qty)=>({...next.orders[0],id,branch,deliveryDate:date,items:[{id:rice.id,qty}]});
 const orders=[marketOrder('PELA','B08',4),marketOrder('OTHER','B01',2)];
 await env.DB.prepare('INSERT INTO documents VALUES(?,?,1)').bind('main',JSON.stringify({orders,products:[rice]})).run();
 const opts={range:'both',origin:'https://test.local',scheduled:true};
 const sent=[];
 const fetcher=async(_url,request)=>{
  const body=JSON.parse(request.body);
  assert.equal(body.to,'C'+'a'.repeat(32));
  sent.push(body.messages);
  return Response.json({});
 };
 assert.equal((await sendMarketLineReport(env,{...opts,preview:true},fetcher)).status,'ready');
 assert.equal(sent.length,0);
 assert.equal((await sendMarketLineReport(env,opts,fetcher)).status,'sent');
 assert.equal((await sendMarketLineReport(env,opts,fetcher)).duplicate,true);
 assert.equal(sent.length,1);
 assert.equal(sent[0].length,2);
 assert.ok(sent[0].every(m=>m.text.includes('ทุกสาขา ยกเว้นเพลา')));
 assert.match(sent[0][0].text,/ข้าวสาร — 2 ถุง/);
 assert.equal((await sendMarketLineReport(env,{range:'day',date,origin:opts.origin},fetcher)).status,'sent');
 assert.match(sent[1][0].text,/ข้าวสาร — 6 ถุง/);
});

test('new Pela market orders alert immediately for both regular and advance delivery',async()=>{
 const {marketReportDate}=await import('./market-report.js');
 const env=await setup();
 const rice={id:'RICE',name:'ข้าวสาร',unit:'ถุง',category:'วัตถุดิบ',ingredientSource:'market'};
 const stock={...rice,id:'STOCK',name:'ของคลัง',ingredientSource:'the-grands'};
 const regular={...next.orders[0],id:'PELA-TODAY',branch:'B08',deliveryDate:marketReportDate(),items:[{id:rice.id,qty:2},{id:stock.id,qty:8}]};
 const advance={...regular,id:'PELA-ADVANCE',advance:true,status:'scheduled',deliveryDate:'2099-12-07',items:[{id:rice.id,qty:4}]};
 const other={...advance,id:'OTHER-ADVANCE',branch:'B'};
 const stockOnly={...regular,id:'PELA-STOCK',items:[{id:stock.id,qty:8}]};
 const state={...next,branches:[...next.branches,{id:'B08',name:'เพลา'}],products:[rice,stock],orders:[regular,advance,other,stockOnly]};
 assert.equal(await queueNewOrderAlerts(old,state,env,'https://test.local'),4);
 assert.equal(await queueNewOrderAlerts(old,state,env,'https://test.local'),0);
 const jobs=new Map();
 const result=await flushOrderAlerts(env,async(_url,options)=>{
  const body=JSON.parse(options.body);
  const orderMessage=body.messages.at(-1).text;
  const id=orderMessage.match(/ใบเบิก: (.*)/)[1];
  jobs.set(id,body.messages);
  return Response.json({});
 });
 assert.equal(result.sent,4);
 assert.match(jobs.get(regular.id)[0].text,/สั่งตลาด · เพลา.*\n.*\n.*\nข้าวสาร — 2 ถุง/);
 assert.doesNotMatch(jobs.get(regular.id)[0].text,/ของคลัง|ทุกสาขา/);
 assert.match(jobs.get(advance.id)[0].text,/สั่งตลาดล่วงหน้า · เพลา/);
 assert.match(jobs.get(advance.id)[0].text,/7 ธ\.ค\./);
 assert.match(jobs.get(advance.id)[0].text,/ข้าวสาร — 4 ถุง/);
 assert.equal(jobs.get(other.id).length,1);
 assert.equal(jobs.get(stockOnly.id).length,1);
});

test('removed items, canceled orders, and new outside-catalog requests generate one itemized notice each',async()=>{
 const {queueOrderChangeAlerts}=await import('./line-delivery.js');
 const env=await setup();
 const first={...next.orders[0],id:'KEEP',items:[{id:'P',qty:2,productName:'เส้นใหญ่',productUnit:'ถุง'},{id:'C',qty:3}]};
 const canceled={...next.orders[0],id:'VOID',items:[{id:'C',qty:4}]};
 const before={...next,orders:[first,canceled],specialRequests:[]};
 const after={...before,products:[{id:'C',name:'หมูสับ',unit:'กก.'}],orders:[
  {...first,items:[first.items[1]]},{...canceled,status:'canceled'},
 ],specialRequests:[{id:'SPECIAL',branch:'B',status:'pending',date:'2026-11-06',name:'ใบตอง',qty:5,unit:'มัด'}]};
 await env.DB.prepare('INSERT INTO documents VALUES(?,?,1)').bind('main',JSON.stringify(after)).run();
 assert.equal(await queueOrderChangeAlerts(before,after,env,'https://test.local',2),3);
 assert.equal(await queueOrderChangeAlerts(before,after,env,'https://test.local',2),0);
 assert.equal(await queueOrderChangeAlerts(after,after,env,'https://test.local',3),0);
 const messages=[];
 const {sent}=await flushOrderAlerts(env,async(_url,options)=>{
  messages.push(JSON.parse(options.body).messages[0].text);
  return Response.json({});
 });
 assert.equal(sent,3);
 assert.ok(messages.some(text=>text.includes('ยกเลิกรายการในใบเบิก')&&text.includes('เส้นใหญ่ — 2 ถุง')&&!text.includes('หมูสับ')));
 assert.ok(messages.some(text=>text.includes('ยกเลิกใบเบิก')&&text.includes('หมูสับ — 4 กก.')));
 assert.ok(messages.some(text=>text.includes('ขอสินค้านอกแคตตาล็อก')&&text.includes('ใบตอง — 5 มัด')));
});

test('order image notifications over five images use separate LINE retry keys',async()=>{
 const env=await setup();
 await queueNewOrderAlerts(old,next,env,'https://test.local',{
  orderId:next.orders[0].id,images:Array(6).fill('data:image/jpeg;base64,/9j/AA=='),
 });
 const sizes=[],keys=[];
 const result=await flushOrderAlerts(env,async(_url,request)=>{
  const messages=JSON.parse(request.body).messages;
  assert.ok(messages.every(m=>m.type==='image'));
  sizes.push(messages.length);
  keys.push(request.headers['X-Line-Retry-Key']);
  return Response.json({});
 });
 assert.equal(result.sent,1);
 assert.deepEqual(sizes,[5,1]);
 assert.equal(new Set(keys).size,2);
});

test('out-of-catalog requests with a rendered report send a LINE image',async()=>{
 const {queueOrderChangeAlerts}=await import('./line-delivery.js');
 const env=await setup();
 const before={...next,specialRequests:[]};
 const after={...before,specialRequests:[{id:'SPECIAL-IMG',branch:'B',status:'pending',date:'2026-12-02',name:'ใบตอง',qty:5,unit:'มัด'}]};
 await queueOrderChangeAlerts(before,after,env,'https://test.local',2,{'SPECIAL-IMG':'data:image/jpeg;base64,/9j/AA=='});
 const result=await flushOrderAlerts(env,async(_url,options)=>{
  const message=JSON.parse(options.body).messages[0];
  assert.equal(message.type,'image');
  assert.match(message.originalContentUrl,/^https:\/\/test\.local\/cash-report-images\/.+\.jpg$/);
  return Response.json({});
 });
 assert.equal(result.sent,1);
});

test('daily purple PNG waits for eligible approvals and sends once',async()=>{
 const {queueDailyCashSummary}=await import('./line-delivery.js');
 const {dailyCashBranches}=await import('./daily-cash-summary.js');
 const {cashReportAsset}=await import('./cash-report-assets.js');
 const env=await setup({cashAlertsEnabled:true,cashTarget:{type:'group',id:'C'+'b'.repeat(32)}});
 const branches=[{id:'B08'},{id:'B07'},{id:'B09'}];
 assert.deepEqual(dailyCashBranches(branches,'2026-12-05').map(b=>b.id),['B08','B07']);
 assert.deepEqual(dailyCashBranches(branches,'2026-12-06').map(b=>b.id),['B08']);
 const day='2026-12-05',origin='https://test.local';
 const save=async(id)=>env.DB.prepare('INSERT INTO documents VALUES(?,?,1)').bind('cash-close:'+day+':'+id,JSON.stringify({events:[{status:'approved',values:{cashSales:30000}}]})).run();
 await save('B08');
 assert.equal(await queueDailyCashSummary(env,branches,day,origin),0);
 await save('B07');
 assert.equal(await queueDailyCashSummary(env,branches,day,origin),1);
 assert.equal(await queueDailyCashSummary(env,branches,day,origin),0);
 const result=await flushCashAlerts(env,async(_url,options)=>{
  const body=JSON.parse(options.body);
  assert.equal(body.to,'C'+'b'.repeat(32));
  assert.equal(body.messages[0].type,'image');
  const image=await cashReportAsset(new Request(body.messages[0].originalContentUrl),env);
  assert.equal(image.headers.get('content-type'),'image/png');
  assert.deepEqual(Array.from(new Uint8Array(await image.arrayBuffer()).slice(0,8)),[137,80,78,71,13,10,26,10]);
  return Response.json({});
 });
 assert.equal(result.sent,1);
});

test('requisition status uses the Bangkok order date, includes missing and skipped orders, and retries one image only',async()=>{
 const env=await setup();
 const saved={...next,products:[{id:'P',name:'ข้าวสาร'}],branches:[...next.branches,{id:'OTHER',name:'อีกสาขา'},{id:'EMPTY',name:'สาขาที่ไม่ได้เบิก'}]};
 const base={...next.orders[0],created:Date.parse('2026-12-02T17:08:00Z')};
 const sent={...base,id:'ALREADY-SENT',deliveryDate:'2026-12-08'};
 const failed={...base,id:'FAILED',deliveryDate:'2026-12-04'};
 const missing={...base,id:'NO-JOB',branch:'OTHER'};
 saved.orders=[sent,failed,missing,{...base,id:'CANCELED',status:'canceled'},{...base,id:'MANUAL-HISTORY',backdated:true},{...base,id:'YESTERDAY',created:base.created-86400000}];
 await env.DB.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1)').bind('main',JSON.stringify(saved)).run();
 await queueNewOrderAlerts(old,{...saved,orders:[sent,failed]},env,'https://test.local');
 await confirmLineDelivery(env,'line-new-order:ALREADY-SENT',async()=>Response.json({}));
 await confirmLineDelivery(env,'line-new-order:FAILED',async()=>Response.json({message:'Invalid access token'},{status:401}));
 const result=await requisitionLineStatus(env,'2026-12-03');
 assert.deepEqual(result.branches.map(branch=>[branch.id,branch.orders.map(order=>order.status)]),[
  ['B',['sent','failed','skipped','skipped']],['OTHER',['missing']],['EMPTY',[]],
 ]);
 assert.match(result.branches[0].orders[1].error,/HTTP 401/);
 assert.equal(result.branches[0].orders[0].deliveryDate,'2026-12-08');
 assert.equal(result.branches[1].orders[0].canSend,true);
 const source=await requisitionImageSource(env,missing.id);
 assert.equal(source.products[0].name,'ข้าวสาร');
 const args={origin:'https://test.local',revision:source.revision,report:{orderId:missing.id,images:['data:image/jpeg;base64,/9j/AA==']}};
 let calls=0;
 const send=async(_url,{body})=>{
  calls++;
  const payload=JSON.parse(body);
  assert.equal(payload.to,'C'+'a'.repeat(32));
  assert.deepEqual(payload.messages.map(message=>message.type),['image']);
  return Response.json({});
 };
 await assert.rejects(()=>sendRequisitionNotification(env,missing.id,{...args,revision:'stale'},send),/มีการแก้ไข/);
 await assert.rejects(()=>sendRequisitionNotification(env,missing.id,{...args,report:null},send),/สร้างภาพ/);
 await assert.rejects(()=>sendRequisitionNotification(env,'CANCELED',args,send),/ไม่ได้|ส่งแจ้งเตือนได้/);
 await Promise.all([sendRequisitionNotification(env,missing.id,args,send),sendRequisitionNotification(env,missing.id,args,send)]);
 assert.equal((await sendRequisitionNotification(env,missing.id,args,send)).status,'sent');
 assert.equal(calls,1);
 assert.equal((await requisitionLineStatus(env,'2026-12-03')).branches[1].orders[0].status,'sent');
 assert.equal((await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('main').first()).body,JSON.stringify(saved));
});

test('the image-saved marker is shared, idempotent, reversible and independent of LINE delivery',async()=>{
 const env=await setup();
 const order={...next.orders[0],created:Date.parse('2026-12-03T11:50:00Z')};
 const state={...next,orders:[order,{...order,id:'CANCELED',status:'canceled'}]};
 await env.DB.prepare('INSERT INTO documents(id,body,version) VALUES(?,?,1)').bind('main',JSON.stringify(state)).run();
 await queueNewOrderAlerts(old,{...state,orders:[order]},env,'https://test.local');
 await confirmLineDelivery(env,'line-new-order:'+order.id,async()=>Response.json({message:'You have reached your monthly limit.'},{status:429}));
 const current=async()=>(await requisitionLineStatus(env,'2026-12-03')).branches[0].orders.find(row=>row.orderId===order.id);
 assert.equal((await current()).imagesSavedAt,null);
 assert.equal(await setRequisitionImagesSaved(env,'CANCELED',true),null);
 assert.equal(await setRequisitionImagesSaved(env,'NOT-FOUND',true),null);
 const saved=await setRequisitionImagesSaved(env,order.id,true);
 assert.ok(saved.imagesSavedAt>0);
 assert.deepEqual(await setRequisitionImagesSaved(env,order.id,true),saved);
 const marked=await current();
 assert.equal(marked.imagesSavedAt,saved.imagesSavedAt);
 assert.equal(marked.status,'failed');
 assert.match(marked.error,/429/);
 assert.equal(marked.sentAt,null);
 await setRequisitionImagesSaved(env,order.id,false);
 assert.equal((await current()).imagesSavedAt,null);
 assert.equal((await current()).status,'failed');
 assert.equal((await env.DB.prepare('SELECT body FROM documents WHERE id=?').bind('main').first()).body,JSON.stringify(state));
});
