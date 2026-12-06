import assert from 'node:assert/strict';
import {mergeExpenseNames,defaultExpenseNames} from './cash-expense-names.js';
const names=mergeExpenseNames(defaultExpenseNames,[{ref:' ข้าว '},{ref:'ถุง  หูหิ้ว'},{ref:'ถุง หูหิ้ว'},{ref:'Paper'},{ref:'paper'},{ref:''},{ref:undefined}]);
assert.equal(names.filter(x=>x==='ข้าว').length,1);assert.equal(names.filter(x=>x==='ถุง หูหิ้ว').length,1);assert.equal(names.filter(x=>x.toLowerCase()==='paper').length,1);assert(!names.includes(''));assert.equal(mergeExpenseNames([],Array.from({length:550},(_,i)=>({ref:'ชื่อ'+i}))).length,500);
console.log('PASS reusable expense names normalize spaces, deduplicate and store names only');
