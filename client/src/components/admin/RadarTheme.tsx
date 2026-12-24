import {RadarPreview} from './MapPreview';
import {useEffect, useRef, useState} from 'react';
import {Button} from '@/components/ui/button';
import {NativeSelect} from '@/components/ui/native-select';
import {FormSection} from './form';
import {SectionHeader} from './page';
import {presets, themeNames, readThemes, type ThemeName, layers, maxPadding, radarNames, radarLabel, type Palette} from '@/components/overlay/radarTheme';
import {useToast} from '@/contexts/ToastContext';
import {clashText, mergeThemes, saveOver, type Loaded} from '@/lib/merge';
import {retry} from '@/lib/retry';
import {useUnsaved} from '@/lib/unsaved';
import api, {apiError} from '@/services/api';

type Themes = ReturnType<typeof readThemes>;
/** `raw` is the saved setting, or null while nothing was ever saved. */
type Saved = Loaded<Themes, string | null>;
const readSaved = (data: Record<string, string>): Saved => ({form: readThemes(data.radar_theme || data.mirage_theme), raw: data.radar_theme ?? null});

export default function RadarTheme({live, onSaved}: {/** The live matches with a radar on their HUD. */ live?: string; onSaved: () => void}) {
  const {showToast} = useToast();
  const loaded = useRef<Saved>(undefined);
  const [palettes, setPalettes] = useState(presets);
  const [saved, setSaved] = useState(presets);
  const [selected, setSelected] = useState<ThemeName>('Pivotal Dark');
  const [activeTheme, setActiveTheme] = useState<ThemeName>('Pivotal Dark');
  const palette = palettes[selected];
  const dirty = selected !== activeTheme || JSON.stringify(palettes) !== JSON.stringify(saved);
  useUnsaved(dirty);
  function setPalette(next: Palette) {
    setPalettes(previous => ({...previous, [selected]: next}));
  }
  const [name, setName] = useState('de_mirage');
  const [status, setStatus] = useState('Loading');
  const [busy, setBusy] = useState(true);
  /** Shows `next` in the form over what is saved in `from`. */
  function take(next: Themes, from: Saved) {
    loaded.current = from;
    setPalettes(next.palettes);
    setSelected(next.active);
    setSaved(from.form.palettes);
    setActiveTheme(from.form.active);
  }
  useEffect(() => retry(() => api.get('/settings'), ({data}) => {
    const from = readSaved(data);
    take(from.form, from);
    setStatus('');
    setBusy(false);
  }, () => setStatus('Could not load colors. Trying again.')), []);

  // Changes by others show up on their own, unless something is being edited here.
  useEffect(() => {
    if (dirty || busy) return;
    let active = true;
    const timer = setInterval(() => api.get('/settings').then(({data}) => {
      const from = readSaved(data);
      if (!active || from.raw === loaded.current?.raw) return;
      take(from.form, from);
      setStatus('');
      onSaved();
    }, () => { /* The next try may work. */ }), 5000);
    return () => { active = false; clearInterval(timer); };
  }, [dirty, busy, onSaved]);

  async function save() {
    if (!loaded.current) return;
    setBusy(true);
    setStatus('Saving');
    try {
      const result = await saveOver({active: selected, palettes}, loaded.current, async (themes, was) => {
        const value = JSON.stringify(themes);
        await api.put('/settings/radar_theme', {value, was});
        return {form: themes, raw: value};
      }, async () => readSaved((await api.get('/settings')).data), mergeThemes);
      if ('clash' in result) {
        take(result.clash, result.from);
        setStatus('');
        return showToast(clashText('radar theme'), 'error');
      }
      take(result.done.form, result.done);
      setStatus('Saved for all maps.');
      onSaved();
    } catch (error) { setStatus(''); showToast(apiError(error, 'Could not save the radar theme.'), 'error'); }
    finally { setBusy(false); }
  }

  return <>
  <div className="pt-8 pb-3"><SectionHeader title="Radar theme" note="Shared by all maps. The preview shows it once it is saved."/>
    {live && <p className="mt-1 text-warning">On in a live match: {live}. What you save shows there at once.</p>}</div>
  <div>
    <FormSection title="Theme" hint="Each theme has its own colors and padding.">
      {themeNames.map(theme => <Button key={theme} disabled={busy} aria-pressed={selected === theme} variant="outline"
        className={selected === theme ? 'border-primary bg-accent text-accent-foreground' : ''} onClick={() => { setSelected(theme); setStatus(''); }}>
        {theme}{activeTheme === theme && <span className="font-normal">in use</span>}
      </Button>)}
    </FormSection>
    <FormSection title="Colors" hint="The map is only for the preview.">
      <div className="grid w-full max-w-[280px] content-start gap-2">
        <NativeSelect aria-label="Preview map" value={name} onChange={e => setName(e.target.value)}>
          {radarNames.map(key => <option key={key} value={key}>{radarLabel(key)}</option>)}
        </NativeSelect>
        <RadarPreview url={'/images/radars/'+name+'.svg'} palette={palette} className="w-full"/>
      </div>
      <fieldset disabled={busy} className="grid min-w-0 flex-[1_1_320px] grid-cols-[repeat(auto-fill,minmax(160px,1fr))] content-start gap-x-4 gap-y-2.5">
        {layers.map(key => <label key={key} className="flex items-center gap-2.5">
          <input type="color" className="h-8 w-10 cursor-pointer rounded-md border border-input bg-field" value={palette[key]}
            onChange={event => {
              setPalette({...palette, [key]: event.target.value});
              setStatus('Unsaved changes');
            }}/>
          <span>{key}<span className="block text-[13px] leading-4 text-muted-foreground">{palette[key]}</span></span>
        </label>)}
        <label className="col-span-full grid gap-1.5 pt-1">
          <span className="flex justify-between font-semibold">Space around the map <output>{palette.padding} px</output></span>
          <input type="range" min={0} max={maxPadding} step={1} value={palette.padding}
            className="w-full cursor-pointer" aria-label="Space around the map"
            onChange={event => {
              setPalette({...palette, padding: event.target.valueAsNumber});
              setStatus('Unsaved changes');
            }}/>
        </label>
      </fieldset>
    </FormSection>
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t bg-card py-3">
      <span className={'mr-auto '+(dirty && (!status || status === 'Unsaved changes') ? 'text-warning' : 'text-muted-foreground')} role="status">{status || (dirty ? 'Unsaved changes' : 'No changes')}</span>
      <Button disabled={busy} variant="outline" onClick={() => {
        setPalette(presets[selected]);
        setStatus('Defaults previewed. Save to apply.');
      }}>Reset to defaults</Button>
      <Button disabled={busy} onClick={save}>{selected === activeTheme ? 'Save theme' : 'Save and use '+selected}</Button>
    </div>
  </div>
  </>;
}
