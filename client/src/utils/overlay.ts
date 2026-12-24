// Shared overlay utility functions and icon paths

// ── Icon path constants ──────────────────────────────────────────────

// Equipment icons (relative to SERVER_URL)
export const EQUIPMENT_ICONS = {
  c4: '/images/equipment/c4.svg',
  planted_c4: '/images/equipment/planted_c4.svg',
} as const;

// Grenade icons keyed by GSI grenade type
export const GRENADE_ICONS: Record<string, string> = {
  smoke: '/images/equipment/smokegrenade.svg',
  flashbang: '/images/equipment/flashbang.svg',
  frag: '/images/equipment/hegrenade.svg',
  decoy: '/images/equipment/decoy.svg',
  incgrenade: '/images/equipment/incgrenade.svg',
  molotov: '/images/equipment/molotov.svg',
  firebomb: '/images/equipment/molotov.svg',
};

// Kill feed special icons (deathnotice)
export const DEATHNOTICE_ICONS = {
  headshot: '/images/deathnotice/icon_headshot.svg',
  blind_kill: '/images/deathnotice/blind_kill.svg',
  smoke_kill: '/images/deathnotice/smoke_kill.svg',
} as const;

// ── Utility functions ────────────────────────────────────────────────

export const formatWeaponName = (name: string) => {
  return name
    .replace('weapon_', '')
    .replace(/_/g, ' ')
    .replace('hkp2000', 'P2000')
    .replace('fiveseven', 'Five-SeveN')
    .replace('tec9', 'TEC-9')
    .replace('elite', 'Dual Berettas')
    .replace('deagle', 'Desert Eagle')
    .replace('glock', 'Glock-18')
    .replace('usp silencer', 'USP-S')
    .replace('m4a1 silencer', 'M4A1-S')
    .replace('m4a1', 'M4A4')
    .replace('ak47', 'AK-47')
    .replace('awp', 'AWP')
    .replace('sg556', 'SG 553')
    .replace('aug', 'AUG')
    .replace('ssg08', 'SSG 08')
    .replace('scar20', 'SCAR-20')
    .replace('g3sg1', 'G3SG1')
    .replace('nova', 'Nova')
    .replace('xm1014', 'XM1014')
    .replace('mag7', 'MAG-7')
    .replace('sawedoff', 'Sawed-Off')
    .replace('negev', 'Negev')
    .replace('m249', 'M249')
    .replace('mp9', 'MP9')
    .replace('mp7', 'MP7')
    .replace('mp5sd', 'MP5-SD')
    .replace('ump45', 'UMP-45')
    .replace('p90', 'P90')
    .replace('bizon', 'PP-Bizon')
    .replace('mac10', 'MAC-10')
    .replace('famas', 'FAMAS')
    .replace('galilar', 'Galil AR')
    .toUpperCase();
};

// Get equipment icon URL from weapon name (convention-based: strip weapon_ prefix, use .svg)
export const getEquipmentIconUrl = (weaponName: string): string => {
  const name = weaponName.replace('weapon_', '').replace(/^m4a4$/, 'm4a1');
  return `/images/equipment/${name}.svg`;
};

// Bundled logos drawn mostly in black. Inverting keeps inner details readable on dark panels.
const DARK_LOGOS = /\/images\/hltv\/team-(?:(4411|7020|7532|8297)\.\w+|9565\.png)$/;
export const getLogoFilter = (url: string) => DARK_LOGOS.test(url) ? 'invert(1)' : undefined;
/** CSS filter that paints every visible pixel of a logo in one color. Undefined without a color. */
export function tintFilter(color?: string): string | undefined {
  if (!color) return undefined;
  if (/^#f{6}$/i.test(color)) return 'brightness(0) invert(1)';
  const [r, g, b] = [1, 3, 5].map(i => (parseInt(color.slice(i, i + 2), 16) / 255).toFixed(3));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><filter id="tint" color-interpolation-filters="sRGB"><feColorMatrix values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} 0 0 0 1 0"/></filter></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}#tint")`;
}
// Logos with black and colored parts cannot be inverted. They have a second file for dark panels.
export const getLogoUrl = (url: string) => url.replace(/(\/images\/hltv\/team-8474)\.svg$/, '$1-dark.svg');
