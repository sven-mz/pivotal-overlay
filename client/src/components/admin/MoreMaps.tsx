import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {FormSection} from './form';

/** A prompt that has a coding assistant draw the radars of further maps. */
export default function MoreMaps() {
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState('');
  const maps = input.toLowerCase().split(/[,\s]+/).filter(Boolean);
  const invalid = maps.some(map => !/^de_[a-z0-9_]+$/.test(map) || map.endsWith('_lower'));
  const scope = maps.length ? 'the following maps: ' + [...new Set(maps)].join(', ')
    : 'all maps missing an SVG for at least one floor';
  const prompt = `In PivotalOverlay, convert the radar images for ${scope}. Use the provided files in server/images/overheadmaps/ (<map>_radar_psd.png and, where available, <map>_lower_radar_psd.png). Keep the PNGs as sources and leave existing SVGs unchanged.

1. Create a vector SVG for each missing floor in server/images/radars/. Name the files <map>.svg and <map>_lower.svg. Use de_mirage.svg and de_nuke.svg as references. Preserve the original position in the 1024 × 1024 coordinate system, proportions and cutouts. Compare the silhouette against the source at a 50% alpha threshold and document any image artifacts you remove.
2. Use separate layers for ground, elevated areas, lower areas, cover, outlines and bombsites. Use the base colors from radarTheme.ts so all themes work. Verify the A and B labels against the source. Add the combined bounds of both floors to radarTheme.ts and use the existing padding slider with its 12 px default.
3. Check the map catalog, image paths and calibration. The radar addresses of each map must point to the new SVGs (/images/radars/<map>.svg and <map>_lower.svg). Use verified values for the origin, scale and floor transition threshold. Report any missing files or values. Add suitable player routes to the simulation in client/src/huds/pivotal-one/simulation.ts and routes.json.
4. Check each new floor on the HUD and Maps pages and in the match simulation. Verify that players, the bomb and grenades line up with the radar. Run npm run build and npm test in the client directory, then share direct links to the simulation.`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setNotice('Prompt copied.');
    } catch {
      setNotice('Open the prompt below and copy it manually.');
    }
  }
  return <FormSection title="More maps" hint="Put the radar PNGs into server/images/overheadmaps, then give this prompt to a coding assistant.">
    <label className="grid min-w-48 flex-1 gap-1 text-[13px] font-semibold">Map codes (optional)
      <Input placeholder="de_tuscan, de_season" value={input} aria-invalid={invalid} onChange={event => {setInput(event.target.value); setNotice('');}}/>
    </label>
    <Button className="self-end" variant="outline" disabled={invalid} onClick={copy}>Copy prompt</Button>
    <p role="status" className="w-full text-[13px] text-muted-foreground">{invalid ? 'Use base map codes such as de_tuscan. Lower floors are included automatically.' : notice || 'Leave blank to convert all missing radars.'}</p>
    <details className="w-full">
      <summary className="font-semibold">View prompt</summary>
      <textarea readOnly aria-label="Conversion prompt" className="mt-2 h-56 w-full rounded-md border border-input bg-field p-3" value={prompt} onFocus={event => event.target.select()}/>
    </details>
  </FormSection>;
}
