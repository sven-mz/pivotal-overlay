// Built into the client, so the colors can be changed without loading anything from the server.
const files = import.meta.glob<string>('../../../../server/images/radars/*.svg', {query: '?raw', import: 'default'});
const sources = Object.fromEntries(Object.entries(files).map(([path, load]) => [path.slice(path.lastIndexOf('/') + 1, -4), load]));

export function radarKey(url?: string | null) {
  const name = url?.match(/^\/images\/radars\/(de_\w+)\.svg$/)?.[1];
  return name && sources[name] ? name : undefined;
}

export const radarNames = Object.keys(sources);
export function radarLabel(name: string) {
  const [base, level] = name.slice(3).split('_');
  return (base === 'cbble' ? 'Cobblestone' : base === 'dust2' ? 'Dust II' : base[0].toUpperCase()+base.slice(1)) + (level ? ' (lower)' : '');
}

// Outer pixel edges in the 1024px source. Both floors share the union of their bounds.
const bounds: Record<string, [number, number, number, number]> = {
  de_ancient: [128,77,873,937],
  de_anubis: [154,28,885,985],
  de_cache: [31,176,966,876],
  de_cbble: [33,0,945,987],
  de_dust2: [54,15,973,1005],
  de_inferno: [70,66,973,949],
  de_mirage: [105,157,944,874],
  de_nuke: [63,280,999,770],
  de_overpass: [163,20,935,1024],
  de_train: [29,69,1006,956],
  de_vertigo: [128,145,818,866],
};

export const maxPadding = 48;
const boundsOf = (name?: string) => name ? bounds[name.replace(/_lower$/, '')] : undefined;
/** The drawn part of a radar as left, top, right and bottom. An unknown picture counts as a whole. */
export const radarBounds = (name?: string) => boundsOf(name) ?? [0, 0, 1024, 1024];
export function radarFit(name: string | undefined, padding: number) {
  const box = boundsOf(name);
  if (!box) return {x: 0, y: 0, scale: 1};
  const [left, top, right, bottom] = box;
  // Fractional offsets work in both the 300px HUD and its high-DPI canvas.
  const scale = (1 - 2 * padding / 300) * 1024 / Math.max(right-left, bottom-top);
  return {x: .5 - scale*(left+right)/2048, y: .5 - scale*(top+bottom)/2048, scale};
}

const colorsOnly = {
  Background: '#101722', Ground: '#344459', Elevation: '#4a5b71',
  Lower: '#243346', Cover: '#9aaec3', Outlines: '#8496ab', Bombsites: '#ffbf61',
};
export const defaults = {...colorsOnly, padding: 12};
export type Palette = typeof defaults;
export const layers = Object.keys(colorsOnly) as (keyof typeof colorsOnly)[];

export const presets = {
  "Pivotal Dark": defaults,
  Minimal: {Background:"#161719", Ground:"#76797d", Elevation:"#888b8e", Lower:"#676a6e", Cover:"#424449", Outlines:"#bcbfc3", Bombsites:"#ffffff", padding:12},
  Blueprint: {Background:"#061e36", Ground:"#10426a", Elevation:"#185782", Lower:"#0b3356", Cover:"#4197bc", Outlines:"#76d5ff", Bombsites:"#54ffce", padding:12},
};
export type ThemeName = keyof typeof presets;
export const themeNames = Object.keys(presets) as ThemeName[];

export function readPalette(raw?: string, fallback: Palette = defaults): Palette {
  const palette = {...fallback};
  if (!raw) return palette;
  try {
    const saved = JSON.parse(raw);
    if (Number.isInteger(saved?.padding)) palette.padding = Math.min(maxPadding, Math.max(0, saved.padding));
    for (const key of layers) {
      const color = saved?.[key];
      if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) palette[key] = color;
    }
  } catch { return palette; }
  return palette;
}

export function readThemes(raw?: string) {
  const palettes = {...presets};
  let active: ThemeName = 'Pivotal Dark';
  try {
    const saved = JSON.parse(raw || '{}');
    if (themeNames.includes(saved?.active)) active = saved.active;
    for (const name of themeNames) {
      // Earlier settings contained a single flat Pivotal Dark palette.
      const legacy = name === 'Pivotal Dark' ? raw : undefined;
      palettes[name] = readPalette(JSON.stringify(saved?.palettes?.[name]) ?? legacy, presets[name]);
    }
  } catch { /* Invalid settings fall back to the built-in themes. */ }
  return {active, palettes};
}

export async function radarUrl(name: string, palette: Palette) {
  const svg = await sources[name]();
  // Replace all source colors in one pass so two layers can swap colors.
  const colors = new Map(layers.map(key => [defaults[key], palette[key]]));
  const themed = svg.replace(/#[0-9a-f]{6}/gi, hex => colors.get(hex) ?? hex);
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(themed);
}
