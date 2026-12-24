const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export type Merged<T> = { value: T; clash: boolean };
/** Puts what was edited since `start` on top of what is saved now. `clash` is true when both sides changed the same field. */
export function merge<T extends object>(mine: T, start: T, theirs: T): Merged<T> {
  let clash = false;
  const value = { ...theirs };
  for (const key of Object.keys(mine) as (keyof T)[]) {
    if (same(mine[key], start[key])) continue;
    if (!same(theirs[key], start[key]) && !same(theirs[key], mine[key])) clash = true;
    value[key] = mine[key];
  }
  return { value, clash };
}

type Step = { veto_number: number; map_id?: string };
/** The maps that are in more than one step. */
export const twice = (vetoes: Step[]) => [...new Set(vetoes.map((v) => v.map_id).filter((id, i, all): id is string => !!id && all.indexOf(id) < i))];
/** Like `merge`, with the veto taken step by step. A step that both sides changed is a clash even in different fields. */
export function mergeVeto<S extends Step, T extends { vetoes: S[] }>(mine: T, start: T, theirs: T): Merged<T> {
  const form = merge({ ...mine, vetoes: [] }, { ...start, vetoes: [] }, { ...theirs, vetoes: [] });
  let clash = form.clash;
  const vetoes = theirs.vetoes.map((now) => {
    const step = (list: S[]) => list.find((v) => v.veto_number === now.veto_number);
    const own = step(mine.vetoes), old = step(start.vetoes);
    if (!own || !old || same(own, old)) return now;
    if (!same(now, old) && !same(now, own)) clash = true;
    return merge(own, old, now).value;
  });
  // Both sides may have put the same map into different steps.
  if (twice(vetoes).length) clash = true;
  return { value: { ...form.value, vetoes } as T, clash };
}

/** Like `merge`, with the lists in `keys` (JSON) taken entry by entry. What one side added or removed never clashes with the other. */
export function mergeLists<T extends object>(mine: T, start: T, theirs: T, keys: (keyof T)[]): Merged<T> {
  const lists = Object.fromEntries(keys.map((key) => {
    const [own, old, now] = [mine, start, theirs].map((v) => JSON.parse(String(v[key])) as unknown[]);
    return [key, JSON.stringify([...now.filter((v) => own.includes(v) || !old.includes(v)), ...own.filter((v) => !old.includes(v) && !now.includes(v))])];
  }));
  return merge({ ...mine, ...lists }, { ...start, ...pick(theirs, keys as string[]) }, theirs);
}

/** Like `merge`, with every theme taken color by color. */
export function mergeThemes<T extends { active: string; palettes: Record<string, object> }>(mine: T, start: T, theirs: T): Merged<T> {
  const active = merge({ active: mine.active }, { active: start.active }, { active: theirs.active });
  const palettes = Object.entries(theirs.palettes).map(([name, now]) => [name, merge(mine.palettes[name], start.palettes[name], now)] as const);
  return {
    value: { ...active.value, palettes: Object.fromEntries(palettes.map(([name, joined]) => [name, joined.value])) } as T,
    clash: active.clash || palettes.some(([, joined]) => joined.clash),
  };
}

type Failure = { response?: { data?: { changed?: boolean } } };
const isChanged = (error: unknown) => (error as Failure | undefined)?.response?.data?.changed === true;

/** `raw` is what the server sent for the form values in `form`. */
export type Loaded<T, R> = { form: T; raw: R };
/** Saves a form over a record that somebody else may have changed. Changes to other fields are joined and saved.
    When both changed the same field nothing is saved: `clash` holds the joined values, for the operator to check. */
export async function saveOver<T, R, D>(mine: T, from: Loaded<T, R>, send: (value: T, raw: R) => Promise<D>, load: () => Promise<Loaded<T, R>>,
  join: (mine: T, start: T, theirs: T) => Merged<T>): Promise<{ done: D } | { clash: T; from: Loaded<T, R> }> {
  for (let tries = 0; ; tries++) {
    try { return { done: await send(mine, from.raw) }; }
    catch (error) {
      if (!isChanged(error) || tries === 3) throw error;
      const next = await load();
      const joined = join(mine, from.form, next.form);
      mine = joined.value;
      from = next;
      if (joined.clash) return { clash: mine, from };
    }
  }
}
/** The fields of a record that a form can change, as the server sent them. */
export const pick = (row: object, keys: string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => keys.includes(key)));
export const clashText = (kind: string) => `Not saved: somebody else changed the same part of this ${kind}. The form keeps your values and takes over their other changes. Check it and save again.`;
