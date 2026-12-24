import {useEffect, useState} from 'react';
import api from '@/services/api';
import {retry} from '@/lib/retry';
import {defaults, readThemes} from '@/components/overlay/radarTheme';

export function useRadarPalette() {
  const [palette, setPalette] = useState(defaults);
  useEffect(() => {
    return retry(() => api.get('/settings'), ({data}) => {
      const themes = readThemes(data.radar_theme || data.mirage_theme);
      setPalette(themes.palettes[themes.active]);
    }, () => console.warn('Using default radar colors'));
  }, []);
  return palette;
}
