import ServerImage from '@/components/ServerImage';
import ct from './silhouette-ct.webp';
import t from './silhouette-t.webp';

/** Player photo. Without one, the silhouette of the side, or the initials when the side is not known. */
export default function Portrait({name,url,side}:{name:string;url?:string;side?:string}) {
  const blank=side==='CT'||side==='T'?<img className="cp-blank" src={side==='CT'?ct:t} alt=""/>:
    <b>{Array.from(name).slice(0,2).join('').toUpperCase()}</b>;
  return <div className="cp-photo" aria-hidden="true">{url?<ServerImage url={url} fallback={blank}/>:blank}</div>;
}
