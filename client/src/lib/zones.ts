/** A named point on the radar picture, in its 1024 pixels. A place counts for the nearest one on its floor.
    Several points may share a name, for zones around a corner. */
export type Zone = { name: string; x: number; y: number; lower?: boolean };

// Placed by eye on the radar drawings. A map can have its own ones in the catalog.
const points: Record<string, Record<string, [number, number][]>> = {
  de_ancient: {
    'A site': [[310, 270], [210, 250], [185, 320]], 'CT spawn': [[515, 150]], 'CT to A': [[415, 215], [390, 158]], Temple: [[315, 160]],
    'CT mid': [[485, 270], [487, 350], [485, 420]], Mid: [[500, 480], [490, 560], [410, 585], [580, 590]], Donut: [[315, 500], [280, 465], [350, 465], [318, 370], [410, 465]],
    'A main': [[230, 540], [230, 470], [165, 480], [190, 410]], 'Outside A': [[210, 610], [300, 725], [390, 750]], 'T spawn': [[495, 800], [495, 890]],
    'Outside B': [[620, 800], [715, 800]], 'B main': [[810, 690]], 'B ramp': [[820, 580], [735, 580]], 'Cave': [[640, 540], [680, 430]],
    'B site': [[780, 420], [780, 475], [785, 370]], 'CT to B': [[600, 270], [720, 260], [845, 300]],
  },
  de_anubis: {
    'A site': [[765, 270], [710, 345], [820, 250]], 'B site': [[360, 510], [270, 520], [410, 490], [330, 570]], 'CT spawn': [[450, 130], [560, 70]],
    'CT to A': [[600, 180], [640, 270]], 'CT to B': [[310, 290], [305, 390], [380, 320]], 'B connector': [[380, 425], [480, 425], [495, 330]], 'CT mid': [[540, 340], [585, 390], [645, 385]],
    Mid: [[580, 460], [520, 560], [585, 530], [515, 500]], 'Mid to B': [[410, 600], [460, 600]], Canal: [[720, 540], [650, 600], [580, 600], [680, 640]], 'Bottom mid': [[500, 690], [420, 720], [580, 730]],
    'A main': [[805, 620], [740, 715], [800, 720], [805, 545], [860, 430]], 'Outside A': [[645, 780]], 'B main': [[210, 620], [290, 680], [350, 760], [200, 570]], 'T spawn': [[500, 930], [640, 880], [350, 870]],
  },
  de_cache: {
    'A site': [[325, 270], [400, 290], [260, 355]], 'B site': [[345, 830], [345, 730]], 'CT spawn': [[90, 450], [100, 580]], Highway: [[195, 440], [195, 370]], 'CT to B': [[210, 620], [210, 720], [265, 700]],
    'CT mid': [[330, 450], [350, 560], [440, 540]], Mid: [[595, 560], [490, 560]], Vents: [[350, 650], [425, 650]], 'A main': [[483, 290], [483, 390], [525, 320], [505, 465]], Squeaky: [[420, 197], [505, 197], [560, 255]],
    'Outside A': [[578, 350], [620, 460]], 'B main': [[440, 720], [490, 775], [590, 720]], Checkers: [[510, 835]], 'Sun room': [[563, 645]], Garage: [[730, 460], [725, 560]], 'Outside B': [[730, 740]], 'T spawn': [[910, 600], [815, 580]],
  },
  de_dust2: {
    'A site': [[815, 170], [720, 140], [870, 80]], 'A cross': [[890, 230], [820, 245]], 'B site': [[210, 130], [110, 220], [105, 70], [190, 260]], 'B doors': [[300, 200], [390, 210]],
    'CT spawn': [[570, 250], [640, 220], [735, 235]], 'CT mid': [[460, 250], [465, 340]], Mid: [[490, 440], [490, 530]], 'Top mid': [[470, 620], [560, 640], [625, 660]], Short: [[575, 405], [650, 380], [650, 310]],
    'Upper tunnels': [[110, 460], [230, 470], [185, 545]], 'Lower tunnels': [[310, 415], [390, 410]], 'Outside tunnels': [[180, 660]], Suicide: [[460, 780]], 'T spawn': [[200, 880], [400, 930], [570, 930], [620, 860]],
    'Outside long': [[690, 750], [625, 760]], 'Long doors': [[708, 610]], Long: [[885, 400], [885, 320], [820, 510], [730, 510]], Pit: [[885, 640], [945, 610], [810, 640]],
  },
  de_inferno: {
    'A site': [[835, 700], [835, 780], [890, 680]], 'B site': [[490, 225], [440, 150], [530, 110], [500, 285]], 'CT to B': [[640, 230], [720, 210]], Construction: [[620, 145]], 'CT spawn': [[850, 240], [840, 430], [910, 330], [765, 330]],
    Banana: [[590, 330], [540, 380], [470, 470], [452, 560]], 'Bottom banana': [[450, 620], [450, 670]], Mid: [[530, 670], [350, 620]], 'Top mid': [[600, 690], [595, 780], [600, 850]], 'Second mid': [[430, 815], [530, 830]],
    Arch: [[660, 685], [715, 640], [720, 570], [800, 555]], Library: [[925, 500], [950, 550]], 'Long A': [[895, 580]], Short: [[715, 720], [720, 785], [790, 785]], 'T ramp': [[270, 660], [275, 750], [270, 830]],
    'T spawn': [[105, 700], [190, 680], [130, 815], [220, 860]], Apartments: [[350, 880], [440, 882], [540, 922], [640, 920], [680, 860]], Balcony: [[750, 855]], Pit: [[900, 860]], Graveyard: [[940, 740]],
  },
  de_mirage: {
    'A site': [[555, 780], [620, 700], [600, 810]], Palace: [[780, 770], [845, 700]], 'A ramp': [[725, 660], [790, 630], [850, 565]], 'T spawn': [[900, 370], [905, 270], [900, 480]], 'Top mid': [[710, 440], [705, 340], [700, 240], [640, 490], [790, 225]],
    Mid: [[560, 470], [490, 460], [550, 420]], Window: [[412, 460], [405, 540]], Connector: [[512, 550]], Jungle: [[430, 625], [400, 610]], Stairs: [[515, 640]], Short: [[475, 340], [420, 300], [425, 370]],
    'CT spawn': [[310, 725], [260, 720], [325, 650]], 'CT to B': [[325, 560], [370, 510]], 'Ticket booth': [[430, 820], [370, 800]], Market: [[300, 460], [220, 455]], 'B site': [[235, 290], [310, 350], [140, 280], [220, 365], [360, 260]],
    'B apartments': [[580, 180], [500, 240], [420, 210], [300, 187], [190, 195]], 'Back alley': [[730, 175]],
  },
  de_nuke: {
    'A site': [[590, 515], [580, 600]], Hut: [[545, 555]], Lobby: [[490, 485], [490, 545], [490, 595]], Radio: [[437, 550]], Trophy: [[520, 420]], Ramp: [[585, 350], [585, 420]], Heaven: [[667, 510], [650, 425]], Mini: [[587, 650]],
    'T yard': [[400, 570], [425, 620]], Silo: [[505, 650]], Outside: [[560, 730], [470, 690], [680, 610], [640, 720]], Garage: [[745, 690], [690, 740]], 'CT spawn': [[930, 490], [830, 470], [750, 490], [740, 590]], 'T spawn': [[100, 550], [210, 570], [310, 565]],
  },
};
const lower: typeof points = {
  de_nuke: {
    'B site': [[587, 560], [585, 480], [585, 440]], Ramp: [[585, 345]], 'Control room': [[670, 490], [682, 550]], Decon: [[520, 620], [590, 645]], Secret: [[653, 600], [655, 665], [700, 685], [712, 735]],
  },
};
const list = (zones: Record<string, [number, number][]> = {}, below = false): Zone[] =>
  Object.entries(zones).flatMap(([name, at]) => at.map(([x, y]) => ({ name, x, y, ...(below && { lower: true }) })));

/** The zones that come with a map. They fit only its own drawing. */
export const standardZones = (map: string, radar?: string | null) =>
  radar === `/images/radars/${map}.svg` ? [...list(points[map]), ...list(lower[map], true)] : [];

/** The zones saved with a map, or null where it uses the standard ones. */
export function readZones(saved?: string | null): Zone[] | null {
  try { return saved ? JSON.parse(saved) as Zone[] : null; } catch { return null; }
}

export function zoneAt(zones: Zone[], x: number, y: number, below = false) {
  let best: Zone | undefined, near = Infinity;
  for (const z of zones) {
    const d = (z.x - x) ** 2 + (z.y - y) ** 2;
    if (!!z.lower === below && d < near) { best = z; near = d; }
  }
  return best?.name;
}

/** How often each name appears, the most frequent first. */
export function shares(names: (string | undefined)[]) {
  const count = new Map<string, number>();
  for (const n of names) if (n) count.set(n, (count.get(n) ?? 0) + 1);
  return [...count].map(([name, rounds]) => ({ name, rounds })).sort((a, b) => b.rounds - a.rounds || a.name.localeCompare(b.name));
}

type Mapped = { name: string; radar_url?: string | null; radar_lower_url?: string | null; pos_x?: number | null; pos_y?: number | null; scale?: number | null; threshold?: number | null; zones?: string | null };
/** Turns a position of the game into its place on the radar picture and its zone. Nothing for a map without a radar. */
export function placer(map: Mapped) {
  const { pos_x, pos_y, scale } = map;
  if (!map.radar_url || pos_x == null || pos_y == null || !scale) return undefined;
  const split = map.radar_lower_url ? map.threshold ?? null : null, zones = readZones(map.zones) ?? standardZones(map.name, map.radar_url);
  return ([wx, wy, z]: number[]) => {
    const x = (wx - pos_x) / scale, y = (pos_y - wy) / scale, below = split != null && z < split;
    return { x, y, below, zone: zoneAt(zones, x, y, below) };
  };
}

type OfMatch = { map_name: string; map_radar_url?: string | null; map_radar_lower_url?: string | null; map_pos_x?: number | null; map_pos_y?: number | null; map_scale?: number | null; map_threshold?: number | null; map_zones?: string | null };
/** The same for a map of a match. */
export const placeOn = (m: OfMatch) => placer({ name: m.map_name, radar_url: m.map_radar_url, radar_lower_url: m.map_radar_lower_url,
  pos_x: m.map_pos_x, pos_y: m.map_pos_y, scale: m.map_scale, threshold: m.map_threshold, zones: m.map_zones });

/** Rounds on one side from which a habit is worth naming. */
export const FEW = 10;
/** The zone a player starts most rounds in. Only with enough rounds, and at least half of them there. */
export function habit(zones: (string | undefined)[]) {
  const [first] = shares(zones);
  return first && zones.length >= FEW && first.rounds * 2 >= zones.length ? { ...first, of: zones.length } : undefined;
}
