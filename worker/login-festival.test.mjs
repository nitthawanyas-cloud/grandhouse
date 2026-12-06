import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const html=readFileSync('worker/login.html','utf8');
const source=html.slice(html.indexOf('function loginFestival('),html.indexOf('\nupdateLoginFestival();'));

test('seasonal images follow Bangkok dates, including year and lunar boundaries',()=>{
 const {loginFestival}=runInNewContext(source+';({loginFestival})');
 const theme=iso=>loginFestival(new Date(iso))?.[2];
 assert.equal(theme('2026-12-23T16:59:59Z'),undefined);
 assert.equal(theme('2026-12-23T17:00:00Z'),'christmas');
 assert.equal(theme('2026-12-26T17:00:00Z'),undefined);
 assert.equal(theme('2026-12-30T17:00:00Z'),'new-year');
 assert.equal(theme('2027-01-02T17:00:00Z'),'new-year');
 assert.equal(theme('2027-01-03T17:00:00Z'),undefined);
 assert.equal(theme('2027-04-12T17:00:00Z'),'songkran');
 assert.equal(theme('2027-04-15T17:00:00Z'),undefined);
 assert.equal(theme('2026-11-23T17:00:00Z'),'loy-krathong');
 assert.equal(theme('2027-11-12T17:00:00Z'),'loy-krathong');
 assert.equal(theme('2027-11-23T17:00:00Z'),undefined);
});

test('season changes update only decoration and restore the everyday image',()=>{
 const image={dataset:{},src:'',alt:''},banner={hidden:true,textContent:''};
 const fields={username:'ชื่อเล่น',password:'draft-password',remember:true};
 const before=structuredClone(fields);
 const context={document:{body:{dataset:{}},getElementById:id=>{
  if(id==='login-resin-image')return image;
  if(id==='login-festival')return banner;
  throw Error('Unexpected form access');
 }}};
 const update=runInNewContext(source+';updateLoginFestival',context);
 update(new Date('2027-04-13T00:00:00+07:00'));
 assert.equal(image.src,'/login-resin/songkran.webp');
 assert.equal(banner.hidden,false);
 assert.match(banner.textContent,/สงกรานต์/);
 assert.equal(context.document.body.dataset.festival,'songkran');
 update(new Date('2027-04-16T00:00:00+07:00'));
 assert.equal(image.src,'/login-resin/default.webp');
 assert.equal(banner.hidden,true);
 assert.equal(context.document.body.dataset.festival,undefined);
 assert.deepEqual(fields,before);
});
