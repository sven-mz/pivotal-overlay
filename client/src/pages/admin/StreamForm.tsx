import { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Field, FormPage, FormSection } from '@/components/admin/form';
import { TeamLogo } from '@/components/admin/page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { useLive } from '@/contexts/LiveContext';
import { useRecord } from '@/hooks/useEntity';
import { useStreams } from '@/hooks/useStreams';
import { formatMatchDate, parseServerDate, toInputValue, upcomingOf } from '@/lib/dates';
import { matchName } from '@/lib/match';
import { streamsApi, type Stream } from '@/services/api';
import type { Match } from '@/types/catalog';

const LIST = '/admin/streams';
/** Completed matches offered, the latest first. Older ones are rarely added afterwards. */
const COMPLETED = 20;
/** `status` is only set once it is changed by hand. */
type Draft = { name: string; start_at: string; matches: string[]; status?: Stream['status'] };
const read = (s: Stream): Draft => ({ name: s.name, start_at: s.start_at ? toInputValue(parseServerDate(s.start_at)) : '', matches: s.matches });
const label = (m: Match) => matchName(m) + (m.status === 'live' ? ', live' : m.match_date ? ', ' + formatMatchDate(m.match_date) : '');

/** Name, start and running order of a stream. "?match=" starts with a match. */
export default function StreamForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { matches, live } = useLive();
  const { streams } = useStreams();
  const initial = useMemo((): Draft => ({ name: '', start_at: toInputValue(new Date()), matches: params.getAll('match') }), [params]);
  const { value: form, change, page, save } = useRecord<Draft>(streamsApi, 'stream', LIST, id, initial, read);
  const saved = streams?.find((s) => String(s.id) === id);

  // A match that is in another stream cannot be in this one too.
  const taken = new Set([...form.matches, ...(streams ?? []).filter((s) => String(s.id) !== id).flatMap((s) => s.matches)]);
  const free = (list: Match[]) => list.filter((m) => !taken.has(m.id));
  const ahead = free([...live, ...upcomingOf(matches)]), completed = free(matches.filter((m) => m.status === 'completed')).slice(0, COMPLETED);

  function move(from: number, by: number) {
    const next = [...form.matches];
    [next[from], next[from + by]] = [next[from + by], next[from]];
    change({ matches: next });
  }
  const submit = () => save((v) => ({ ...v, start_at: v.start_at ? new Date(v.start_at).toISOString() : null }));

  return (
    <FormPage title={id ? 'Edit ' + (saved?.name ?? 'stream') : 'New stream'} back={LIST} {...page} loading={page.loading || !!id && !saved} save={id ? 'Save stream' : 'Create stream'} onSave={submit}>
      <FormSection title="Stream" hint="Your local time.">
        <Field id="name" label="Name"><Input required maxLength={80} placeholder="Cup night, day 1" value={form.name} onChange={(e) => change({ name: e.target.value })} /></Field>
        <Field id="start_at" label="Start"><Input type="datetime-local" max="9999-12-31T23:59" value={form.start_at} onChange={(e) => change({ start_at: e.target.value })} /></Field>
      </FormSection>
      <FormSection title="Matches" hint="In the order they are shown.">
        {!!form.matches.length && (
          <ol className="w-full border-b">
            {form.matches.map((key, i) => {
              const m = matches.find((v) => v.id === key), name = m ? matchName(m) : 'match ' + (i + 1);
              return (
                <li key={key} className="flex min-h-[47px] items-center gap-2 border-t py-1.5">
                  <span className="w-6 shrink-0 text-muted-foreground tabular-nums">{i + 1}</span>
                  {m ? <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 font-semibold"><TeamLogo url={m.team1_logo_url} />{m.team1_name}<span className="font-normal text-muted-foreground">vs</span><TeamLogo url={m.team2_logo_url} />{m.team2_name}</span>
                    : <span className="flex-1 text-muted-foreground">Loading</span>}
                  {m && m.status !== 'upcoming' && <Button asChild variant="outline" size="sm"><Link to={`/admin/matches/${m.id}/history`} aria-label={'History of ' + name}>History</Link></Button>}
                  <Button type="button" variant="ghost" size="icon" className="size-8" disabled={!i} aria-label={'Move ' + name + ' up'} title="Move up" onClick={() => move(i, -1)}><ArrowUp /></Button>
                  <Button type="button" variant="ghost" size="icon" className="size-8" disabled={i === form.matches.length - 1} aria-label={'Move ' + name + ' down'} title="Move down" onClick={() => move(i, 1)}><ArrowDown /></Button>
                  <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={'Take ' + name + ' out of the stream'} title="Take out" onClick={() => change({ matches: form.matches.filter((v) => v !== key) })}><X /></Button>
                </li>
              );
            })}
          </ol>
        )}
        <Field id="add" label="Add a match" hint={<>Missing one? <Link className="underline" to="/admin/matches/new">Create the match</Link> first. A match can be in one stream only.</>}>
          <NativeSelect value="" disabled={!streams} onChange={(e) => change({ matches: [...form.matches, e.target.value] })}>
            <option value="">{ahead.length || completed.length ? 'Choose a match' : 'No free match'}</option>
            {!!ahead.length && <optgroup label="Live and upcoming">{ahead.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}</optgroup>}
            {!!completed.length && <optgroup label="Completed">{completed.map((m) => <option key={m.id} value={m.id}>{label(m)}</option>)}</optgroup>}
          </NativeSelect>
        </Field>
      </FormSection>
      {saved && (
        <FormSection title="Status" hint="Changes on its own. Only set it by hand if something went wrong. It does not start or stop OBS.">
          <Field id="status" label="Stream status">
            <NativeSelect value={form.status ?? saved.status} onChange={(e) => change({ status: e.target.value === saved.status ? undefined : e.target.value as Stream['status'] })}>
              <option value="planned">Planned</option><option value="live">On air</option><option value="over">Over</option>
            </NativeSelect>
          </Field>
          <div className="flex-[1_1_200px]" />
        </FormSection>
      )}
    </FormPage>
  );
}
