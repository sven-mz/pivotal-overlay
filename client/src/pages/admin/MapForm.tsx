import { useParams } from 'react-router-dom';
import { imageUrl } from '@/config';
import { Field, FormPage, FormSection } from '@/components/admin/form';
import { MapShot, RadarPreview } from '@/components/admin/MapPreview';
import { ZoneEditor } from '@/components/admin/ZoneEditor';
import { readZones, standardZones, type Zone } from '@/lib/zones';
import { useRadarPalette } from '@/hooks/useRadarPalette';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useRecord } from '@/hooks/useEntity';
import { mapsApi } from '@/services/api';

const path = '/admin/maps';
const empty = { name: '', display_name: '', icon_url: '', radar_url: '', radar_lower_url: '', pos_x: '', pos_y: '', scale: '', threshold: '', in_active_pool: 1, zones: null as Zone[] | null };
const read = (m: Record<string, string | number | null>): typeof empty => ({
  name: String(m.name), display_name: String(m.display_name), icon_url: String(m.icon_url ?? ''), radar_url: String(m.radar_url ?? ''), radar_lower_url: String(m.radar_lower_url ?? ''),
  pos_x: String(m.pos_x ?? ''), pos_y: String(m.pos_y ?? ''), scale: String(m.scale ?? ''), threshold: String(m.threshold ?? ''), in_active_pool: Number(m.in_active_pool ?? 1),
  zones: readZones(m.zones as string | null),
});

export default function MapForm() {
  const { id } = useParams();
  const palette = useRadarPalette();
  const { value, change, page, save } = useRecord(mapsApi, 'map', path, id, empty, read);
  type Key = Exclude<keyof typeof empty, 'in_active_pool' | 'zones'>;
  const bind = (key: Key) => ({ value: value[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => change({ [key]: e.target.value }) });
  return (
    <FormPage title={id ? 'Edit ' + (value.display_name || 'map') : 'New map'} back={path} {...page} save={id ? 'Save map' : 'Create map'} onSave={() => save()}>
      <FormSection title="Map" hint="The code must match the name CS2 uses.">
        <Field id="display_name" label="Name"><Input required {...bind('display_name')} placeholder="Mirage" /></Field>
        <Field id="name" label="Code"><Input required pattern="\s*\S+\s*" data-error="Use the code without spaces." {...bind('name')} placeholder="de_mirage" /></Field>
        <label className="flex w-full items-center justify-between gap-3 pt-1 font-semibold"><span>In the active pool<span className="block text-[13px] leading-[17px] font-normal text-muted-foreground">Only active maps can be chosen in a veto.</span></span>
          <Switch checked={value.in_active_pool === 1} onCheckedChange={(on) => change({ in_active_pool: on ? 1 : 0 })} /></label>
      </FormSection>
      <FormSection title="Pictures" hint={<>The screenshot is found by the map code: <span className="break-all">/images/map_screenshots/{value.name || 'de_mirage'}.jpg</span></>}>
        <Field id="icon_url" label="Icon address" hint="A path on this server or a full https link." className="basis-full"><Input {...bind('icon_url')} placeholder="/images/map_icons/map_icon_de_mirage.svg" /></Field>
        <div className="flex flex-[1_1_200px] items-center gap-3">
          {value.icon_url && <img src={imageUrl(value.icon_url)} alt="Map icon" className="size-16 object-contain" />}
          <MapShot name={value.name} className="h-16 aspect-video rounded-md object-cover" />
        </div>
      </FormSection>
      <FormSection title="Radar" hint="The drawings in /images/radars take the colors of the active radar theme. Other pictures are shown as they are.">
        <Field id="radar_url" label="Radar address"><Input {...bind('radar_url')} placeholder="/images/radars/de_mirage.svg" /></Field>
        <Field id="radar_lower_url" label="Lower level address" hint="Only for maps with two levels."><Input {...bind('radar_lower_url')} /></Field>
        {(value.radar_url || value.radar_lower_url) && <div className="flex w-full flex-wrap gap-3.5">
          {value.radar_url && <RadarPreview url={value.radar_url} palette={palette} className="w-44" />}
          {value.radar_lower_url && <RadarPreview url={value.radar_lower_url} palette={palette} className="w-44" />}</div>}
      </FormSection>
      <FormSection title="Radar position" hint="Places players on the radar. Take the values from the game files.">
        <Field id="pos_x" label="Left edge (x)" className="flex-[1_1_120px]"><Input type="number" step="any" {...bind('pos_x')} /></Field>
        <Field id="pos_y" label="Top edge (y)" className="flex-[1_1_120px]"><Input type="number" step="any" {...bind('pos_y')} /></Field>
        <Field id="scale" label="Units per pixel" className="flex-[1_1_120px]"><Input type="number" step="any" min={0.0001} data-error="Use a number above 0." {...bind('scale')} /></Field>
        <Field id="threshold" label="Lower level below (z)" hint="Only for maps with two levels." className="flex-[1_1_120px]"><Input type="number" step="any" {...bind('threshold')} /></Field>
      </FormSection>
      {value.radar_url && <FormSection title="Zones" hint="Names for the areas of the map, for the positions of players. A place counts for the nearest point. Click the map to add a point, drag one to move it. Points with the same name belong together.">
        <ZoneEditor value={value.zones} standard={standardZones(value.name, value.radar_url)} url={value.radar_url} lowerUrl={value.radar_lower_url} palette={palette} onChange={(zones) => change({ zones })} />
      </FormSection>}
    </FormPage>
  );
}
