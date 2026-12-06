import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const html=readFileSync('worker/portal.html','utf8');
const source=html.slice(html.indexOf("let dashboardBookId="),html.indexOf("\nlet photobookItems="));

function fixture(fail=false){
 const photos=[{id:'A',name:'บ้านโจ้',src:'/a.webp'},{id:'B',name:'ท่ารั้ว',src:'/b.webp'}];
 const image={},trigger={dataset:{photobookStore:'A'},querySelector:()=>image,setAttribute(){}};
 const branch={},count={},buttons=[{},{}],leaf={getAnimations:()=>[]};
 const elements={'[data-photobook-store]':trigger,'.gh-flip-branch':branch,'.gh-flip-counter':count,'.gh-flip-leaf':leaf};
 const book={dataset:{},isConnected:true,querySelector:key=>elements[key],querySelectorAll:()=>buttons};
 const errors=[];
 const context={
  storefrontPhotos:()=>photos,esc:String,
  document:{querySelector:()=>book,addEventListener(){}},
  Image:class{async decode(){if(fail)throw Error('missing image')}},
  matchMedia:()=>({matches:false}),toast:message=>errors.push(message),
 };
 const api=runInNewContext(source+';({stepDashboardBook,dashboardPhotobook})',context);
 return {api,trigger,image,branch,count,buttons,book,errors};
}
test('flipbook wraps both directions and keeps the chosen branch after a dashboard render',async()=>{
 const f=fixture();
 await f.api.stepDashboardBook(-1);
 assert.equal(f.trigger.dataset.photobookStore,'B');
 assert.equal(f.image.src,'/b.webp');
 assert.equal(f.branch.textContent,'ท่ารั้ว');
 assert.equal(f.count.textContent,'2 / 2');
 assert.ok(f.api.dashboardPhotobook().includes('data-photobook-store="B"'));
 await f.api.stepDashboardBook(1);
 assert.equal(f.trigger.dataset.photobookStore,'A');
 assert.ok(f.buttons.every(button=>button.disabled===false));
});
test('an unavailable next image preserves the current page and enables retry',async()=>{
 const f=fixture(true);
 await f.api.stepDashboardBook(1);
 assert.equal(f.trigger.dataset.photobookStore,'A');
 assert.equal(f.book.dataset.turning,undefined);
 assert.ok(f.buttons.every(button=>button.disabled===false));
 assert.equal(f.errors.length,1);
});
