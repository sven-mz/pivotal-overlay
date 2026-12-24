/** A kill on the radar image: where the victim fell, the team that got it (0 or 1), and whether it was the first of the round. */
export type Spot={x:number;y:number;team:number;first:boolean};
const rgb=(hex:string)=>/^#[0-9a-f]{6}$/i.test(hex)?[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)):[174,182,194];

/** Heat of the kills as RGBA pixels, `size` by `size` for the 1024px radar. The color shows which team wins an area,
    the strength how much happens there. `reach` is how far one kill spreads. `total` keeps a full map as readable as one half. */
export function heat(spots:Spot[],colors:string[],size:number,reach:number,total=spots.length){
  const data=new Uint8ClampedArray(size*size*4),step=1024/size,inks=colors.map(rgb),each=.3*55/Math.max(55,total);
  for(let row=0;row<size;row++)for(let col=0;col<size;col++){
    const x=(col+.5)*step,y=(row+.5)*step,sum=[0,0];
    for(const s of spots){
      const near=((x-s.x)**2+(y-s.y)**2)/(2*reach*reach);
      if(near<8)sum[s.team]+=Math.exp(-near);
    }
    const all=sum[0]+sum[1];
    if(all<.02)continue;
    // Even fights blend both colors. A clear lead shows only one.
    const mix=Math.min(1,Math.max(0,(sum[1]/all-.5)*3+.5)),at=(row*size+col)*4;
    for(let k=0;k<3;k++)data[at+k]=inks[0][k]*(1-mix)+inks[1][k]*mix;
    data[at+3]=230*Math.min(1,1.1*(1-Math.exp(-all*each)));
  }
  return data;
}
