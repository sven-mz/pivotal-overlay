import type { CS2Player } from '../types/gamestate';

/** What a player did lately that could explain a kill: the last shot and when each grenade left their hands. */
export interface Trace {
  shot?: { weapon: string; at: number };
  thrown: Record<string, number>;
}

/** Grenades that kill. Fire from both lands in the feed as one icon, as in CS2. */
const LETHAL: Record<string, string> = { weapon_hegrenade: 'hegrenade', weapon_molotov: 'inferno', weapon_incgrenade: 'inferno' };
/** How long after a throw a grenade can still kill: HE fuse and flight, fire burning on the floor. */
const REACH: Record<string, number> = { hegrenade: 4000, inferno: 10000 };
/** A shot counts for a kill that shows up this long after it. GSI updates come late now and then. */
const SHOT = 1500;

const list = (p?: CS2Player) => Object.values(p?.weapons ?? {});
const held = (p: CS2Player) => list(p).find(w => w.state !== 'holstered');
function count(p?: CS2Player) {
  const n: Record<string, number> = {};
  for (const w of list(p)) if (w.type === 'Grenade') n[w.name] = (n[w.name] ?? 0) + Math.max(1, w.ammo_reserve ?? 1);
  return n;
}

/** Updates a player's trace from two updates in a row. Only living players throw or shoot. */
export function observe(trace: Trace | undefined, before: CS2Player | undefined, after: CS2Player, now: number): Trace {
  const next: Trace = { shot: trace?.shot, thrown: { ...trace?.thrown } };
  if (!before || before.state.health <= 0 || after.state.health <= 0) return next;
  const was = count(before), is = count(after);
  for (const name in was) if ((is[name] ?? 0) < was[name] && LETHAL[name]) next.thrown[LETHAL[name]] = now;
  for (const w of list(after)) {
    const old = list(before).find(o => o.name === w.name);
    if (w.state === 'active' && w.ammo_clip !== undefined && old?.ammo_clip !== undefined && w.ammo_clip < old.ammo_clip) next.shot = { weapon: w.name, at: now };
  }
  return next;
}

/**
 * Who killed whom in one update. Certain only when a single player of a side has as many new kills as opponents died,
 * so a double kill and two players who kill each other count, two killers of one side do not.
 */
export function creditKills<K extends { team: string; killsGained: number }, V extends { team: string }>(killers: K[], dead: V[]): { killer: K; victim: V }[] {
  return killers.flatMap(killer => {
    const victims = dead.filter(v => v.team !== killer.team);
    const alone = killers.filter(k => k.team === killer.team).length === 1;
    return alone && victims.length === killer.killsGained ? victims.map(victim => ({ killer, victim })) : [];
  });
}

/** From here on a player counts as standing in smoke. The value fades out after they leave it. */
const SMOKED = 64;
/** Whether a bullet went through smoke: one of the two stood in it. Grenades and fire do not count. */
export const throughSmoke = (weapon: string, killer?: CS2Player, victim?: CS2Player) =>
  weapon !== 'hegrenade' && weapon !== 'inferno' && [killer, victim].some(p => (p?.state.smoked ?? 0) >= SMOKED);

/**
 * Best guess at the weapon of a kill. GSI does not report kills, so this reads what the killer did just before.
 * A headshot or a fresh shot names the gun, a recent HE or fire the grenade, otherwise the weapon in hand.
 * Empty when nothing fits, for example when the killer holds a grenade they did not throw.
 */
export function killWeapon(trace: Trace | undefined, killer: CS2Player, { headshot, burning }: { headshot: boolean; burning: boolean }, now: number): string {
  const hand = held(killer);
  const gun = hand && hand.type !== 'Grenade' && hand.type !== 'C4' ? hand.name : '';
  const shot = trace?.shot && now - trace.shot.at <= SHOT ? trace.shot.weapon : '';
  const recent = (icon: string) => now - (trace?.thrown[icon] ?? -Infinity) <= REACH[icon];
  if (headshot) return shot || gun;
  if (burning && recent('inferno') && !shot) return 'inferno';
  if (shot) return shot;
  if (recent('hegrenade')) return 'hegrenade';
  if (recent('inferno')) return 'inferno';
  return gun;
}
