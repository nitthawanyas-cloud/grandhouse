export const cashChannelKeys=['cashSales','transferSales','splitSales','grabSales','lineManSales'];
export function defaultCashColumns(month,branchName){const online=branchName===undefined||['บ้านโจ้','เพลา','ภูดอย'].includes(String(branchName).trim());return cashChannelKeys.filter(k=>(k!=='splitSales'||month<'2026-12')&&(!['grabSales','lineManSales'].includes(k)||online))}
export function validateCashColumns(input,user,branchName){
 if(!['admin','manager'].includes(user.role)||user.centralEditsLocked)throw Error('ไม่มีสิทธิ์จัดการคอลัมน์');
 if(typeof input.month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month))throw Error('เดือนไม่ถูกต้อง');
 if(!Array.isArray(input.columns)||!input.columns.length||input.columns.length>cashChannelKeys.length||new Set(input.columns).size!==input.columns.length||input.columns.some(k=>!cashChannelKeys.includes(k)))throw Error('เลือกคอลัมน์รายรับอย่างน้อย 1 คอลัมน์');
 const permitted=defaultCashColumns(input.month,branchName);if(input.columns.some(k=>!permitted.includes(k)))throw Error('60/40 ใช้ถึงพฤศจิกายน 2569 และออนไลน์ใช้เฉพาะบ้านโจ้ เพลา ภูดอย');
 return cashChannelKeys.filter(k=>input.columns.includes(k));
}
