/** Font size that keeps one line of Sofia Sans Condensed inside `width`. */
export const fit=(text:string,max:number,width:number)=>Math.min(max,Math.floor(width/(Math.max(1,text.length)*.5)));
/** Sizes for names that stand together. All share the size of the longest one, but a single very long name shrinks no other below two thirds. */
export const fitAll=(names:string[],max:number,width:number)=>{
  const shared=Math.max(max*2/3,Math.min(max,...names.map(n=>fit(n,max,width))));
  return names.map(n=>fit(n,shared,width));
};
export const count=(n:number,word:string)=>n+' '+word+(n===1?'':'s');
export const clockText=(seconds:number)=>Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
