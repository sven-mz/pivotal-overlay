import {useEffect, useState} from 'react';
import {SERVER_URL, imageUrl} from '@/config';
import {radarFit, radarKey, radarLabel, radarUrl, type Palette} from '@/components/overlay/radarTheme';

export function MapShot({name, className}: {name: string; className: string}) {
  const [failed, setFailed] = useState('');
  if (!name || failed === name) return <span className="text-muted-foreground">No screenshot</span>;
  return <img loading="lazy" className={className} alt={name+' screenshot'}
    src={SERVER_URL+'/images/map_screenshots/'+encodeURIComponent(name)+'.jpg'}
    onError={() => setFailed(name)}/>;
}

export function RadarPreview({url, palette, className}: {url: string; palette: Palette; className: string}) {
  const name = radarKey(url);
  const [image, setImage] = useState<{name: string; src: string; upper?: string}>();
  useEffect(() => {
    if (!name) return;
    let active = true;
    Promise.all([radarUrl(name, palette), name === 'de_nuke_lower' ? radarUrl('de_nuke', palette) : undefined])
      .then(([src, upper]) => {if (active) setImage({name, src, upper});})
      .catch(() => {if (active) setImage({name, src: imageUrl(url)});});
    return () => {active = false;};
  }, [name, palette, url]);
  const fit = radarFit(name, palette.padding);
  const style = {left: fit.x*100+'%', top: fit.y*100+'%', width: fit.scale*100+'%'};
  const shown = image?.name === name ? image : undefined;
  return <div className={'relative aspect-square overflow-hidden rounded-lg '+className} style={{backgroundColor: palette.Background}}>
    {shown?.upper && <img alt="" className="absolute max-w-none opacity-[.16]" style={style} src={shown.upper}/>}
    <img className="absolute max-w-none" alt={name ? radarLabel(name)+' radar' : 'Radar preview'}
      style={style} src={name ? shown?.src : imageUrl(url)}/>
  </div>;
}
