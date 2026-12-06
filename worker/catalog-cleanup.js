// Explicit user classification is authoritative; never guess duplicates from similar names.
export function retireMarkedDuplicates(state){
 const ids=new Set((state.subdepartments||[]).filter(s=>String(s.name).trim()==='รายการซ้ำ').map(s=>s.id));let changed=false;
 for(const p of state.products||[])if(ids.has(state.productSubdepartments?.[p.id])&&p.active!==false&&!p.duplicateRetiredAt){p.active=false;p.duplicateRetiredAt=new Date().toISOString();changed=true}
 return changed;
}
