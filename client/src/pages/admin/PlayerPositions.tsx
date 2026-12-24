import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Band, EmptyBand, PageHeader, Segmented } from '@/components/admin/page';
import { radarBounds, radarKey, type Palette } from '@/components/overlay/radarTheme';
import { NativeSelect } from '@/components/ui/native-select';
import { useRadarPalette } from '@/hooks/useRadarPalette';
import { useRadarSrc } from '@/hooks/useRadarSrc';
import { heatUrl } from '@/huds/pivotal-one/heatUrl';
import type { Hud } from '@/huds/state';
import { hudColors } from '@/lib/match';
import { isOutage, retry } from '@/lib/retry';
import { FEW, placer, shares } from '@/lib/zones';
import api, { playersApi, type Positions } from '@/services/api';
import type { Player } from '@/types/catalog';

type Dot = { x: number; y: number; ct: boolean; label: string; zone?: string };

/** One floor of a map with a dot for every round, and the heat below them. */
function Floor({ url, palette, dots, total, colors, name }: { url: string; palette: Palette; dots: Dot[]; total: number; colors: string[]; name: string }) {
  const src = useRadarSrc(url, palette), drawing = !!radarKey(url);
  const [heat, show] = useState('');
  const [left, top, right, bottom] = radarBounds(radarKey(url)), edge = 12;
  useEffect(() => {
    if (!src) return;
    let active = true;
    const spots = dots.map((d) => ({ x: d.x, y: d.y, team: d.ct ? 0 : 1, first: false }));
    const draw = async () => spots.length ? heatUrl(spots, colors, 36, total, drawing ? src : undefined) : '';
    draw().catch(() => '').then((url) => { if (active) show(url); });
    return () => { active = false; };
  }, [src, drawing, dots, colors, total]);
  return (
    <svg role="img" aria-label={name} viewBox={[left - edge, top - edge, right - left + 2 * edge, bottom - top + 2 * edge].join(' ')} className="max-h-[74vh] min-w-0 flex-[1_1_360px]">
      {src && <image href={src} width="1024" height="1024" style={{ filter: 'grayscale(1) brightness(.72)' }} />}
      {heat && <image href={heat} width="1024" height="1024" />}
      {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r="7" fill={colors[d.ct ? 0 : 1]} stroke="#0b0f15" strokeWidth="3"><title>{d.label}</title></circle>)}
    </svg>
  );
}

/** The zones a player was in most often on one side. */
function Habits({ side, color, dots }: { side: string; color: string; dots: Dot[] }) {
  const zones = shares(dots.map((d) => d.zone));
  if (!dots.length || !zones.length) return null;
  return (
    <section aria-label={'Zones as ' + side}>
      <h2 className="font-semibold">Usual zones as {side}</h2>
      {dots.length < FEW && <p className="text-[13px] text-warning">Too few rounds to show a habit</p>}
      <ul className="mt-2 flex flex-col gap-2">{zones.slice(0, 6).map((z) => (
        <li key={z.name}>
          <div className="flex justify-between gap-3 tabular-nums"><span>{z.name}</span><span className="text-muted-foreground">{z.rounds} of {dots.length}</span></div>
          <div aria-hidden className="mt-1 h-1.5 bg-track"><div className="h-full" style={{ width: z.rounds * 100 / dots.length + '%', background: color }} /></div>
        </li>))}</ul>
    </section>
  );
}

export default function PlayerPositions() {
  const { id = '' } = useParams();
  const palette = useRadarPalette();
  const [player, setPlayer] = useState<Player>();
  const [data, setData] = useState<Positions>();
  const [gone, setGone] = useState(false);
  const [failed, warn] = useState(false);
  const [colors, setColors] = useState(() => Object.values(hudColors()));
  const [chosen, setMap] = useState('');
  const [side, setSide] = useState<'both' | 'CT' | 'T'>('both');
  const [at, setAt] = useState<'5' | '10' | '15'>('10');
  useEffect(() => retry(() => playersApi.getOne(Number(id)), (r) => setPlayer(r.data), (e) => setGone(!isOutage(e))), [id]);
  /** Loaded again every few seconds, because a live match adds rounds. */
  useEffect(() => {
    let active = true, text = '';
    const load = () => playersApi.positions(id).then((r) => {
      if (!active) return;
      warn(false);
      // The same rounds must not draw the heat again.
      const next = JSON.stringify(r.data);
      if (next !== text) { text = next; setData(r.data); }
    }).catch(() => { if (active) warn(true); });
    load();
    const timer = setInterval(load, 10000);
    return () => { active = false; clearInterval(timer); };
  }, [id]);
  // A player belongs to no HUD, so the colors are those of Pivotal One, the first in the list.
  useEffect(() => retry(() => api.get<Hud[]>('/huds'), (r) => { const { CT, T } = hudColors(r.data[0]?.settings); setColors([CT, T]); }), []);

  const maps = data?.maps ?? [];
  const map = maps.find((m) => m.name === chosen) ?? maps[0];
  // The same list until the choice changes, so the heat is not drawn again before.
  const floors = useMemo((): { url: string; name: string; dots: Dot[] }[] => {
    const place = map && placer(map);
    if (!data || !place) return [];
    const spots = data.rounds.filter((r) => r.map === map.name && (side === 'both' || r.side === side) && r.at[at]).map((r) => {
      const spot = place(r.at[at]);
      return { ...spot, ct: r.side === 'CT', label: [spot.zone, `round ${r.n}`, r.side].filter(Boolean).join(', ') };
    });
    return !map.radar_lower_url || map.threshold == null ? [{ url: map.radar_url!, name: map.display_name, dots: spots }]
      : [{ url: map.radar_url!, name: map.display_name + ', upper floor', dots: spots.filter((s) => !s.below) },
        { url: map.radar_lower_url, name: map.display_name + ', lower floor', dots: spots.filter((s) => s.below) }];
  }, [data, map, side, at]);

  const total = floors.reduce((sum, f) => sum + f.dots.length, 0);
  const matches = new Set(data?.rounds.filter((r) => r.map === map?.name && (side === 'both' || r.side === side) && r.at[at]).map((r) => r.match)).size;
  return (
    <>
      <PageHeader title={player ? 'Positions of ' + player.nickname : 'Positions'} note={player?.team_name} back="/admin/players" />
      {failed && !gone && <p role="status" className="text-warning">Could not load the positions. Trying again.</p>}
      {gone ? <EmptyBand>This player no longer exists.</EmptyBand>
        : !data ? !failed && <EmptyBand>Loading positions</EmptyBand>
        : !map ? <EmptyBand>{player && !player.steam_id ? 'Add a Steam ID to this player to link the game data.' : 'No positions recorded yet. They are saved in every round that is seen from its buy time.'}</EmptyBand>
        : <>
          <Band className="flex flex-wrap items-center gap-2.5 !py-3">
            <NativeSelect aria-label="Map" className="w-44" value={map.name} onChange={(e) => setMap(e.target.value)}>
              {maps.map((m) => <option key={m.name} value={m.name}>{m.display_name}</option>)}
            </NativeSelect>
            <div className="w-56"><Segmented label="Side" value={side} onChange={setSide} options={[{ value: 'both', name: 'Both' }, { value: 'CT', name: 'CT' }, { value: 'T', name: 'T' }]} /></div>
            <div className="w-64"><Segmented label="Time after the buy time" value={at} onChange={setAt} options={[{ value: '5', name: '5 s' }, { value: '10', name: '10 s' }, { value: '15', name: '15 s' }]} /></div>
            <span className="text-muted-foreground" role="status">{total} {total === 1 ? 'round' : 'rounds'} in {matches} {matches === 1 ? 'match' : 'matches'}</span>
          </Band>
          <Band aria-label="Map">
            {floors.length ? <div className="flex flex-wrap gap-x-10 gap-y-6">
              <div className="flex min-w-0 flex-[3_1_360px] flex-wrap justify-center gap-4">
                {floors.map((f) => <Floor key={f.url} {...f} palette={palette} total={total} colors={colors} />)}
              </div>
              <div className="flex flex-[1_1_240px] flex-col gap-6">
                {(['CT', 'T'] as const).filter((s) => side === 'both' || side === s).map((s) => <Habits key={s} side={s} color={colors[s === 'CT' ? 0 : 1]} dots={floors.flatMap((f) => f.dots).filter((d) => d.ct === (s === 'CT'))} />)}
              </div>
            </div> : <p className="py-8 text-center text-muted-foreground">This map has no radar picture or position. Add them under Maps.</p>}
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
              {['CT', 'T'].map((s, i) => (side === 'both' || side === s) && <span key={s} className="flex items-center gap-1.5"><i aria-hidden className="size-3 rounded-full" style={{ background: colors[i] }} />{s}</span>)}
              <span>Each dot is one round. Players who had already died are left out.</span>
            </div>
          </Band>
        </>}
    </>
  );
}
