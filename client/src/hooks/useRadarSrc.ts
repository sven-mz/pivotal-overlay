import { useEffect, useState } from 'react';
import { imageUrl } from '@/config';
import { radarKey, radarUrl, type Palette } from '@/components/overlay/radarTheme';

/** The radar picture in the colors of the theme. Empty until it is ready. */
export function useRadarSrc(url: string, palette: Palette) {
  const key = radarKey(url), [drawn, show] = useState({ url: '', src: '' });
  useEffect(() => {
    if (!key) return;
    let active = true;
    radarUrl(key, palette).catch(() => imageUrl(url)).then((src) => { if (active) show({ url, src: src ?? '' }); });
    return () => { active = false; };
  }, [key, url, palette]);
  return key ? drawn.url === url ? drawn.src : '' : imageUrl(url) ?? '';
}
