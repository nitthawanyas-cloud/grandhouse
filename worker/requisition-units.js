import {catalogGroup} from './catalog-groups.js';

const riceSackProductId='XL_GRAND_16';
const measurableGroups=new Set(['วัตถุดิบ','แพ็กเกจจิ้ง','ของใช้และเครื่องดื่ม']);
const weightPackages=new Set(['กระสอบ','ถุง','กระปุก','กระป๋อง','แพ็ค','กล่อง','ห่อ','ลัง','ปี๊บ','ถัง','ซอง','ขวด']);
const piecePackages=new Set([...weightPackages,'มัด','แผง','ชุด','โหล']);
const quantityPattern='(?<![0-9.,-])([0-9]+(?:[.][0-9]+)?)';
const piecePattern='ชิ้น|แผ่น|ลูก|ฟอง|ขวด|ม้วน|ใบ|ก้อน|ด้าม|คู่|ซอง|หลอด|แพ็ค';
function cleanUnit(unit){
 return String(unit||'').trim().toLowerCase().replace(/แพ็ก|แพค/g,'แพ็ค').replace(/[.\s]/g,'');
}
function unitName(unit){
 const normalized=cleanUnit(unit);
 if(['กก','กิโลกรัม','kg'].includes(normalized))return 'กก.';
 if(['ก','กรัม','g'].includes(normalized))return 'กรัม';
 if(['ล','ลิตร','l'].includes(normalized))return 'ลิตร';
 if(['มล','มิลลิลิตร','ml'].includes(normalized))return 'มล.';
 return normalized;
}
function inferredRequisitionUnit(product){
 const pack=cleanUnit(product.unit);
 if(product.id===riceSackProductId&&pack==='กระสอบ')return {unit:'กก.',units:45};
 const group=catalogGroup(product);
 if(!measurableGroups.has(group))return null;
 const unit=unitName(product.unit);
 const normalized=String(product.name||'').normalize('NFC').replace(/แพ็ก|แพค/g,'แพ็ค');
 if(unit==='กก.')return {unit:'กรัม',units:1000};
 if(unit==='ลิตร')return {unit:'มล.',units:1000};

 const unitCount=pack.match(new RegExp('^(?:ถุง|แพ็ค|ลัง|แผง|มัด|กล่อง|ห่อ)'+quantityPattern+'('+piecePattern+')$'));
 if(unitCount)return {unit:unitCount[2],units:Number(unitCount[1])};
 // A count expressly tied to the registered pack (e.g. 10 แพ็ค/มัด) is unambiguous.
 if(piecePackages.has(pack)){
  const count=normalized.match(new RegExp(quantityPattern+'\\s*('+piecePattern+')\\s*(?:ต่อ|/)\\s*(?:1\\s*)?'+pack+'(?![ก-๙])'));
  if(count&&cleanUnit(count[2])!==pack)return {unit:count[2],units:Number(count[1])};
  const singlePack=normalized.match(new RegExp('(?:^|[ (])'+pack+'\\s*'+quantityPattern+'\\s*('+piecePattern+')[ )]*$'));
  if(singlePack&&cleanUnit(singlePack[2])!==pack)return {unit:singlePack[2],units:Number(singlePack[1])};
  if(!/[×*+/]|\d\s*[xX]\s*\d/.test(normalized)){
   const packageCount=normalized.match(new RegExp('(?:^|[ (])'+quantityPattern+'\\s*('+piecePattern+')[ )]*$'));
   if(packageCount&&cleanUnit(packageCount[2])!==pack)
    return {unit:packageCount[2],units:Number(packageCount[1])};
  }
 }
 // Do not derive a total weight from a multipack, size, model number, or count per inner unit.
 if(group!=='วัตถุดิบ'||!weightPackages.has(pack)||/[×*+]|\d\s*[xX]\s*\d|\/\s*\d/.test(normalized))return null;
 const weight=normalized.match(new RegExp(quantityPattern+'\\s*(กิโลกรัม|ก\\.?ก\\.?|กรัม|ก\\.?|kg|g)[ )]*$','i'));
 if(!weight)return null;
 const size=Number(weight[1]);
 return {unit:'กก.',units:unitName(weight[2].toLowerCase())==='กรัม'?size/1000:size};
}

export function alternativeRequisitionUnit(product){
 if(!product)return null;
 const configured=product.alternateUnit!==undefined||product.unitsPerBase!==undefined;
 const option=configured?{unit:product.alternateUnit,units:product.unitsPerBase}:inferredRequisitionUnit(product);
 if(!option)return null;
 const {unit,units}=option;
 return typeof unit==='string'&&unit.trim()&&unitName(unit)!==unitName(product.unit)&&
  Number.isFinite(units)&&units>=0.000001&&units<=1000000?{unit:unit.trim(),factor:1/units}:null;
}

export function requisitionUnitFields(product,selected){
 const alternate=alternativeRequisitionUnit(product);
 if(alternate&&selected===alternate.unit)return {productUnit:alternate.unit,stockFactor:alternate.factor};
 return {productUnit:product.unit};
}

export function requisitionCostOnly(id){
 return id===riceSackProductId;
}
