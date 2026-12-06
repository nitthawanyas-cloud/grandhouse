// Owner-supplied branch email reservations. These suggest branch access; approval remains explicit.
export const branchAssignments=[
 {name:'แกรนด์ปาร์ค',email:'branch01@example.com'},
 {name:'เพลา',email:'branch02@example.com'},
 {name:'เกษตรใหม่',email:'branch03@example.com'},
 {name:'ท่ารั้ว',email:'branch04@example.com'},
 {name:'ภูดอย',email:'branch05@example.com'},
 {name:'บ้านโจ้',email:'branch06@example.com'},
 {name:'สันทรายหลวง',email:'branch07@example.com'},
 {name:'แม่โจ้',email:'branch08@example.com'},
 {name:'กาดโซนเหลือง',email:'branch09@example.com'},
];
export function assignedBranch(email:string,branches:Array<{id:string,name:string,active?:boolean}>){const assignment=branchAssignments.find(a=>a.email===email.trim().toLowerCase());if(!assignment)return '';return branches.find(b=>b.active!==false&&b.name.trim()===assignment.name)?.id||''}
