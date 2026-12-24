import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Field } from '@/components/admin/form';
import { ConfirmDialog } from '@/components/admin/page';
import { radarBounds, radarKey, type Palette } from '@/components/overlay/radarTheme';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useRadarSrc } from '@/hooks/useRadarSrc';
import { zoneAt, type Zone } from '@/lib/zones';

const clamp = (v: number) => Math.min(1024, Math.max(0, Math.round(v)));
const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function Floor({ url, palette, zones, below, selected, onSelect, onMove, onAdd }: {
  url: string; palette: Palette; zones: Zone[]; below: boolean; selected: number;
  onSelect: (i: number) => void; onMove: (i: number, x: number, y: number) => void; onAdd: (x: number, y: number) => void
}) {
  const src = useRadarSrc(url, palette), svg = useRef<SVGSVGElement>(null), dragged = useRef(-1);
  const [left, top, right, bottom] = radarBounds(radarKey(url)), edge = 24;
  const place = (e: PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [clamp(p.x), clamp(p.y)] as const;
  };
  const press = (e: KeyboardEvent, i: number) => {
    const by = arrows[e.key], step = e.shiftKey ? 20 : 4;
    if (by) onMove(i, clamp(zones[i].x + by[0] * step), clamp(zones[i].y + by[1] * step));
    else if (e.key === 'Enter' || e.key === ' ') onSelect(i);
    else return;
    e.preventDefault();
  };
  return (
    <svg ref={svg} role="group" aria-label={below ? 'Zones on the lower level' : 'Zones'} viewBox={[left - edge, top - edge, right - left + 2 * edge, bottom - top + 2 * edge].join(' ')}
      className="max-h-[80vh] w-full cursor-crosshair touch-none rounded-md select-none" style={{ background: palette.Background }}
      onPointerDown={(e) => { if (e.button === 0) onAdd(...place(e)); }}
      onPointerMove={(e) => { if (dragged.current >= 0) onMove(dragged.current, ...place(e)); }}
      onPointerUp={() => { dragged.current = -1; }} onPointerCancel={() => { dragged.current = -1; }}>
      {src && <image href={src} width="1024" height="1024" />}
      {zones.map((z, i) => !!z.lower === below && (
        <g key={i} role="button" tabIndex={0} aria-pressed={i === selected} aria-label={`${z.name}, ${z.x} ${z.y}`} className="cursor-move outline-none focus-visible:[&_circle]:stroke-white"
          onKeyDown={(e) => press(e, i)}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.button) return;
            svg.current!.setPointerCapture(e.pointerId);
            dragged.current = i;
            onSelect(i);
          }}>
          <circle cx={z.x} cy={z.y} r="16" fill="transparent" stroke="none" />
          <circle cx={z.x} cy={z.y} r={i === selected ? 9 : 6} fill={zones[selected]?.name === z.name ? '#76e4c2' : '#fff'} stroke="#0b0f15" strokeWidth="3" />
          <text x={z.x} y={z.y - 12} textAnchor="middle" fontSize="15" fontWeight="600" fill="#fff" stroke="#0b0f15" strokeWidth="4" paintOrder="stroke">{z.name}</text>
        </g>))}
    </svg>
  );
}

/** Named points on the radar. `value` is null while the map uses the standard ones. */
export function ZoneEditor({ value, standard, url, lowerUrl, palette, onChange }: {
  value: Zone[] | null; standard: Zone[]; url: string; lowerUrl?: string; palette: Palette; onChange: (zones: Zone[] | null) => void
}) {
  const zones = value ?? standard;
  const [selected, select] = useState(-1);
  const [asking, ask] = useState(false);
  const input = useRef<HTMLInputElement>(null), added = useRef(false);
  useEffect(() => { if (added.current) { added.current = false; input.current?.focus(); input.current?.select(); } }, [selected]);
  const patch = (i: number, change: Partial<Zone>) => onChange(zones.map((z, j) => j === i ? { ...z, ...change } : z));
  const add = (below: boolean) => (x: number, y: number) => {
    added.current = true;
    onChange([...zones, { name: zoneAt(zones, x, y, below) || 'New zone', x, y, ...(below && { lower: true }) }]);
    select(zones.length);
  };
  const shared = { palette, zones, selected, onSelect: select, onMove: (i: number, x: number, y: number) => patch(i, { x, y }) };
  const zone = zones[selected];
  return (
    <div className="flex w-full flex-col gap-3.5">
      <Floor url={url} below={false} onAdd={add(false)} {...shared} />
      {lowerUrl && <Floor url={lowerUrl} below onAdd={add(true)} {...shared} />}
      <div className="flex flex-wrap items-end gap-2.5">
        {zone && <>
          <Field id="zone" label="Name of the zone" className="max-w-72"><Input ref={input} required maxLength={24} value={zone.name} onChange={(e) => patch(selected, { name: e.target.value })}
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
            onBlur={() => { if (!zone.name.trim()) patch(selected, { name: 'New zone' }); }} /></Field>
          <Button type="button" variant="destructive" onClick={() => { onChange(zones.filter((_, i) => i !== selected)); select(-1); }}>Remove point</Button>
        </>}
        {value && <Button type="button" variant="outline" className="ml-auto" onClick={() => ask(true)}>{standard.length ? 'Use standard zones' : 'Remove all zones'}</Button>}
        <ConfirmDialog open={asking} onOpenChange={ask} title={standard.length ? 'Use the standard zones?' : 'Remove all zones?'} action={standard.length ? 'Use standard zones' : 'Remove all zones'}
          onConfirm={() => { onChange(null); select(-1); }}>The zones you placed on this map go once you save it.</ConfirmDialog>
      </div>
    </div>
  );
}
