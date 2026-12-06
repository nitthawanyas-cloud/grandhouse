import vm from 'node:vm';import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
const html=readFileSync('worker/login.html','utf8'),elements=new Map(),buttons=[];
const el=id=>{if(!elements.has(id))elements.set(id,{id,dataset:{},type:['password','confirm'].includes(id)?'password':'',value:'',hidden:false,attributes:{},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,fn){this[k]=fn},querySelector(){return this.slash}});return elements.get(id)};
for(const id of ['password','confirm']){const b=el('toggle-'+id);b.dataset={togglePassword:id};b.slash={style:{}};buttons.push(b);assert(html.includes('aria-controls="'+id+'"'));}
const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('__AUTH_MODE__')).replace('__AUTH_MODE__','login');vm.runInNewContext(script,{document:{body:{dataset:{}},getElementById:el,querySelectorAll(){return buttons}},URLSearchParams,localStorage:{getItem:()=>null,setItem(){}},location:{hash:'',search:''},history:{replaceState(){}}});
assert.equal(el('password').type,'password');buttons[0].click();assert.equal(el('password').type,'text');assert.equal(buttons[0].attributes['aria-pressed'],'true');assert.equal(el('confirm').type,'password');buttons[0].click();assert.equal(el('password').type,'password');el('switch').onclick();assert.equal(el('confirm-wrap').hidden,false);buttons[1].click();assert.equal(el('confirm').type,'text');el('switch').onclick();assert.equal(el('confirm').type,'password');assert.equal(el('confirm-wrap').hidden,true);assert(html.includes('minlength="8"'));
console.log('PASS: independent show/hide controls; accessible labels and pressed states; hidden by default; mode changes re-hide both fields; 8-character form validation');
assert(!html.includes('id="branch-login"'));
assert(!script.includes('trial-login'));
el('email-login').onclick();
assert.match(html,/<input[^>]+id="password"[^>]+required/);
assert.match(el('title').textContent,/เว็บกลาง/);
el('personal-login').onclick();
assert.match(html,/<input[^>]+id="password"[^>]+required/);
assert.match(el('title').textContent,/ชื่อเล่น/);
