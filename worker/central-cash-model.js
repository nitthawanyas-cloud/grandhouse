export const CASH_START='2026-12-05';
export const DENOMINATIONS=[100000,50000,10000,5000,2000,1000,500,200,100,50,25];
export const cashStages={waiting:'รอรับเงิน',received:'รับเงินแล้ว',awaiting_count:'รอตรวจนับ',counting:'กำลังตรวจนับ',counted:'ตรวจนับแล้ว',approved:'ยืนยันยอดแล้ว',notified:'แจ้งยอดกลับสาขาแล้ว',closed:'ปิดร้าน / ไม่มีการขาย',canceled:'ยกเลิกรายการ'};
export const cashMoney=raw=>{if(typeof raw!=='string'||!/^\d{1,8}(\.\d{1,2})?$/.test(raw))throw Error('กรอกยอดเงินให้ครบ เป็นจำนวนไม่ติดลบและไม่เกิน 2 ทศนิยม');return Math.round(Number(raw)*100)};
export function validDay(day){return typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day}
export function cashMode(branch,day,settings={}){
 const rules=(settings.branches?.[branch.id]?.rules||[]).filter(r=>r.effective<=day).sort((a,b)=>b.effective.localeCompare(a.effective));
 return rules[0]?.mode||(day>=CASH_START&&branch.id!=='B08'?'A':'B');
}
export function cashOperating(branch,day,settings={}){
 const s=settings.branches?.[branch.id]||{};
 const open=s.openDate||branch.openDate||branch.openingDate||(branch.id==='B09'?'9999-12-31':'0000-01-01');
 const close=s.closeDate||branch.closeDate||branch.closingDate||(branch.id==='B07'?'2026-12-05':'9999-12-31');
 return branch.active!==false&&day>=open&&day<=close;
}
export function cashPermissions(user,settings={}){
 if(user.trial||user.role==='branch')return [];
 if(user.centralEditsLocked)return ['report'];
 if(user.role==='admin'||user.email==='chananchida'||user.canManageCentralEditAccess)return ['receive','count','approve','edit','settings','report'];
 const grants=settings.roles?.[user.id];
 if(Array.isArray(grants))return grants.filter(p=>['receive','count','approve','edit','report'].includes(p));
 return user.role==='manager'?['receive','count','report']:[];
}
export function countDenominations(raw={}){let sum=0;const counts={};for(const denomination of DENOMINATIONS){const value=raw[denomination]??'';if(value==='')continue;if(!/^\d{1,7}$/.test(String(value)))throw Error('จำนวนธนบัตรและเหรียญต้องเป็นจำนวนเต็มไม่ติดลบ');counts[denomination]=Number(value);sum+=Number(value)*denomination}if(sum>9999999999)throw Error('ยอดเงินเกินขอบเขต');return {counts,sum}}
export function centralCountValues(raw,setting={}){
 const breakdown=countDenominations(raw.denominations);
 if(!['total','denominations'].includes(raw.countMode))throw Error('เลือกวิธีตรวจนับเงิน');
 if(raw.countMode==='denominations'&&!Object.keys(breakdown.counts).length)throw Error('กรอกจำนวนธนบัตรหรือเหรียญอย่างน้อยหนึ่งช่อง');
 if(!['yes','no'].includes(raw.includesFloat))throw Error('เลือกว่าในถุงรวมเงินทอนต้นวันหรือไม่');
 const values={centralCount:true,closeMode:'central-count',countMode:raw.countMode,denominations:breakdown.counts,includesFloat:raw.includesFloat==='yes'};
 values.counted=raw.countMode==='total'?cashMoney(raw.counted):breakdown.sum;
 values.float=cashMoney(raw.float); // Unknown is never silently zero.
 for(const k of ['cashTopup','cashRemoved','cashOther','transferSales','grabSales','lineManSales','retainedCash'])values[k]=cashMoney(raw[k]??'0');
 if(!setting.grabEnabled&&values.grabSales)throw Error('สาขานี้ไม่เปิด Grab');
 if(!setting.lineManEnabled&&values.lineManSales)throw Error('สาขานี้ไม่เปิด LINE MAN');
 values.expenseLines=(raw.expenseLines||[]).map(l=>{const ref=String(l.ref||'').trim().slice(0,160);const amount=cashMoney(l.amount);if(amount&&!ref)throw Error('ระบุชื่อค่าใช้จ่าย');return {ref,amount,note:String(l.note||'').slice(0,240)}}).filter(l=>l.ref||l.amount);
 if(values.expenseLines.length>100)throw Error('ค่าใช้จ่ายเกิน 100 รายการ');
 values.expenses=values.expenseLines.reduce((s,l)=>s+l.amount,0);values.expenseRef=values.expenseLines.map(l=>l.ref).join(' / ');
 values.cashSales=values.counted-(values.includesFloat?values.float:0)-values.cashTopup-values.cashOther+values.expenses+values.cashRemoved;
 if(values.cashSales<0)throw Error('ยอดขายเงินสดติดลบ กรุณาตรวจเงินทอนและรายการเงินเข้าออก');
 if(raw.lineManBasis==='net'||raw.grabBasis==='net')throw Error('กรอกยอดแพลตฟอร์มก่อนหักค่าธรรมเนียมในหน้าตรวจนับ ข้อมูลสุทธิเดิมยังคงอ่านตามวิธีเดิม');
 values.lineManBasis='gross';values.grabBasis='gross';
 values.lineManFee=values.lineManBasis==='net'?0:Math.round(values.lineManSales*(setting.lineManRate??32.2)/100);
 values.grabFee=values.grabBasis==='net'?0:Math.round(values.grabSales*(setting.grabRate??0)/100);
 values.platformFees=values.lineManFee+values.grabFee;
 values.depositCash=values.counted-(values.includesFloat?values.float:0)-values.retainedCash;
 if(values.depositCash<0)throw Error('เงินสดนำฝากติดลบ ตรวจเงินที่กันไว้');
 values.currentFloat=values.includesFloat?values.float:0;values.grossSales=values.cashSales+values.transferSales+values.grabSales+values.lineManSales;
 return values;
}
export function cashBranchSetting(branch,settings={}){
 const s=settings.branches?.[branch.id]||{};
 return {grabEnabled:branch.id==='B04'||branch.id==='B08',lineManEnabled:branch.id==='B08',lineManRate:32.2,grabRate:0,standardFloat:null,...s};
}
export function cashReportTotals(records){const sums={gross:0,cashSales:0,transferSales:0,platformSales:0,platformFees:0,expenses:0,counted:0,float:0,deposit:0};for(const r of records.filter(r=>r.status==='approved')){const v=r.values||{};sums.cashSales+=v.cashSales||0;sums.transferSales+=(v.transferSales||0)+(v.splitSales||0);sums.platformSales+=(v.grabSales||0)+(v.lineManSales||0);sums.platformFees+=(v.grabFee||0)+(v.lineManFee||0);sums.expenses+=v.expenses||0;sums.counted+=v.counted||0;sums.float+=v.float??v.currentFloat??0;sums.deposit+=v.depositCash??((v.cashSales||0)-(v.expenses||0))}sums.gross=sums.cashSales+sums.transferSales+sums.platformSales;return sums}
