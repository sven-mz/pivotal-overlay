import {heat,type Spot} from './heat';

const GRID=256;
/** The heat as a picture. With `shape` it stays inside the drawn rooms of the radar. */
export async function heatUrl(spots:Spot[],colors:string[],reach:number,total:number,shape?:string){
  const small=document.createElement('canvas'),large=document.createElement('canvas');
  small.width=small.height=GRID;large.width=large.height=1024;
  small.getContext('2d')!.putImageData(new ImageData(heat(spots,colors,GRID,reach,total),GRID,GRID),0,0);
  const g=large.getContext('2d')!;
  g.imageSmoothingQuality='high';
  g.drawImage(small,0,0,1024,1024);
  if(shape){
    const image=new Image();
    image.src=shape;
    await image.decode();
    g.globalCompositeOperation='destination-in';
    g.drawImage(image,0,0,1024,1024);
  }
  return large.toDataURL();
}
