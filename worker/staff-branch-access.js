// Only the central-managed staff profile grants branch switching.
export function staffBranchAccess(member,profile,branches,selected){
 const staffType=profile?.staffType==='roaming'?'roaming':'regular';
 const assigned=Array.isArray(profile?.assignedBranches)?profile.assignedBranches:[];
 const allowedBranches=branches.filter(b=>b.active!==false&&(staffType==='roaming'||b.id===member.branch||assigned.includes(b.id))).map(({id,name})=>({id,name}));
 const branch=allowedBranches.some(b=>b.id===selected)?selected:member.branch;
 return {staffType,homeBranch:member.branch,allowedBranches,branch};
}
