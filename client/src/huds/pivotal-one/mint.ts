/** The light panel that marks the player on air. */
const MINT=[205,240,228];
const parse=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
const luminance=(rgb:number[])=>{
  const [r,g,b]=rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
};
const contrast=(a:number[],b:number[])=>{
  const [hi,lo]=[luminance(a),luminance(b)].sort((x,y)=>y-x);
  return (hi+.05)/(lo+.05);
};
/** The side colors are made for dark panels. This darkens one until it has the asked contrast on the mint panel, and keeps it vivid. */
function darker(hex:string,wanted:number){
  if(!/^#[0-9a-f]{6}$/i.test(hex))return hex;
  const rgb=parse(hex),max=Math.max(...rgb),min=Math.min(...rgb);
  // Stretching a color away from its grey keeps the hue, so orange does not turn brown.
  const vivid=max===min?rgb:rgb.map(v=>Math.max(0,max-(max-v)*Math.min(1.6,max/(max-min))));
  for(let k=1;k>0;k-=.02){
    const mixed=vivid.map(v=>Math.round(v*k));
    if(contrast(mixed,MINT)>=wanted)return '#'+mixed.map(v=>v.toString(16).padStart(2,'0')).join('');
  }
  return '#15171c';
}
/** A side color with its darker tones for text and for bars on mint. */
export const sideColors=(color:string)=>({'--side':color,'--deep':darker(color,4.6),'--deep-bar':darker(color,2.1)});
