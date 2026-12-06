import test from "node:test";
import assert from 'node:assert/strict';
import {staffBranchAccess} from './staff-branch-access.js';
const branches=[{id:'home',name:'Home'},{id:'other',name:'Other'},{id:'closed',name:'Closed',active:false}],m={branch:'home'};
for(const profile of [{},{staffType:'regular'},{staffType:'unknown'}]){
 const u=staffBranchAccess(m,profile,branches,'other');assert.equal(u.branch,'home');assert.deepEqual(u.allowedBranches.map(b=>b.id),['home']);
}
const roaming=staffBranchAccess(m,{staffType:'roaming'},branches,'other');assert.equal(roaming.branch,'other');assert.equal(roaming.staffType,'roaming');assert.deepEqual(roaming.allowedBranches.map(b=>b.id),['home','other']);
for(const chosen of ['closed','fake',undefined])assert.equal(staffBranchAccess(m,{staffType:'roaming'},branches,chosen).branch,'home');
// Demoting roaming to regular takes effect even with an old work-branch cookie.
assert.equal(staffBranchAccess(m,{staffType:'regular'},branches,'other').branch,'home');
console.log('staff branch permission checks passed');

test('regular staff can switch only to explicitly assigned active branches',()=>{
 const profile={staffType:'regular',assignedBranches:['other','closed','unknown','other']};
 const u=staffBranchAccess(m,profile,branches,'other');
 assert.equal(u.staffType,'regular');assert.equal(u.homeBranch,'home');assert.equal(u.branch,'other');
 assert.deepEqual(u.allowedBranches.map(b=>b.id),['home','other']);
 assert.equal(staffBranchAccess(m,profile,branches,'unknown').branch,'home');
 assert.equal(staffBranchAccess(m,{staffType:'regular',assignedBranches:[]},branches,'other').branch,'home');
});
