export function shortOrderReference(id){
 const reference=String(id);
 const match=/^GH-\d{6}-[^-]+-([a-z0-9]+)/i.exec(reference);
 return match?match[1].slice(0,8).toUpperCase():reference;
}
