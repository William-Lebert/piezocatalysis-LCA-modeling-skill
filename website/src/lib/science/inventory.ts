export const units = {
 mg:['mass',.001],g:['mass',1],kg:['mass',1000],mL:['volume',.001],L:['volume',1],m3:['volume',1000],
 Wh:['energy',.001],kWh:['energy',1],MJ:['energy',1/3.6],min:['time',1/60],h:['time',1],
 'mg/L':['concentration',1],'µg/L':['concentration',.001],'g/L':['concentration',1000],
} as const;
export type Unit=keyof typeof units;
export function numeric(text:string,positive=false) {
 const s=text.trim(), n=Number(s);
 if (!/^[+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s) || !Number.isFinite(n) ||
   (n===0 && (positive || /[1-9]/.test(s.split(/e/i)[0])))) throw Error('number');
 return n;
}
function checked(value:number,nonzero:boolean) {
 if (!Number.isFinite(value) || (value===0 && nonzero)) throw Error('range');
 return value;
}
const multiply=(a:number,b:number)=>checked(a*b,a!==0 && b!==0);
function divide(a:number,b:number){if(b===0) throw Error('number');return checked(a/b,a!==0)}
export function convert(value:string,from:Unit,to:Unit) {
 if (!Object.hasOwn(units,from) || !Object.hasOwn(units,to) || units[from][0]!==units[to][0]) throw Error('dimension');
 return multiply(numeric(value),units[from][1]/units[to][1]);
}
export function removal(volume:string,cin:string,cout:string,energy:string,exact:boolean) {
 if (!exact) throw Error('basis');
 const v=numeric(volume,true),start=numeric(cin),end=numeric(cout);
 if(end>start)throw Error('reverse');
 const mass=multiply(start-end,v), electric=energy.trim()===''?null:numeric(energy);
 return {mass,percent:start===0?null:multiply(divide(start-end,start),100),
   intensity:electric===null || mass===0?null:divide(electric,divide(mass,1000))};
}
export interface Segment {power:string;hours:string}
export function electricity(segments:Segment[],metered:boolean) {
 if (!metered || !segments.length) throw Error('meter');
 return segments.reduce((sum,{power,hours})=>checked(sum+multiply(multiply(numeric(power),.001),numeric(hours)),false),0);
}
export interface Flow {name:string;amount:string;unit:Unit;linear:boolean}
export function scale(dryYield:string,target:string,flows:Flow[]) {
 const factor=divide(numeric(target,true),numeric(dryYield,true));
 if(!flows.length) throw Error('flow');
 const rows=flows.map(flow=>{
   if(!flow.name.trim() || !Object.hasOwn(units,flow.unit) || !['mass','volume','energy'].includes(units[flow.unit][0])) throw Error('flow');
   const value=flow.amount.trim()===''?null:numeric(flow.amount);
   return {...flow,value:value===null || !flow.linear?null:multiply(value,factor)};
 });
 return {factor,rows};
}
