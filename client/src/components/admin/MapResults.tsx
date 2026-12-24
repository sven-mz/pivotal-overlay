import { Fragment, useEffect, useState } from 'react'
import type { MatchMap } from '@/types/catalog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useToast } from '@/contexts/ToastContext'
import { useGameState } from '@/hooks/useGameState'
import { retry } from '@/lib/retry'
import { apiError, matchesApi, matchMapsApi } from '@/services/api'
import { FormSection } from './form'
import { ConfirmDialog, EmptyRow } from './page'

type Fields = { score1: string; score2: string; winner: string }
/** What is typed, and the map as it was then. */
type Draft = Fields & { from: MatchMap }
/** The result that counts now, or null while the map is open. */
const resultOf = (m: MatchMap) => m.status === 'completed' ? { winner: m.winner_team ?? null, score1: m.team1_score ?? 0, score2: m.team2_score ?? 0 } : null
const sameResult = (a: MatchMap, b: MatchMap) => JSON.stringify(resultOf(a)) === JSON.stringify(resultOf(b))
const saved = (m: MatchMap): Fields => {
  const open = m.status === 'upcoming'
  return { score1: open ? '' : String(m.team1_score ?? 0), score2: open ? '' : String(m.team2_score ?? 0), winner: String(m.winner_team ?? '') }
}

/** A draft belongs to the map, not only to the veto step: another map in the same step starts empty. */
const keyOf = (m: MatchMap) => m.id + '/' + m.map_id

/** Results of the maps in the saved veto. CS2 fills them in, and every one can be set by hand. Each row saves on its own.
    `onPending` hears whether a result is typed but not saved, `onState` the status of the match and its maps whenever they change. */
export function MapResults({ id, names, onPending, onState }: { id: string; names: string[]; onPending: (pending: boolean) => void; onState: (status: string, maps: MatchMap[]) => void }) {
  const { showToast } = useToast()
  const { gameState: game, revision } = useGameState(id)
  const [maps, setMaps] = useState<MatchMap[]>()
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [busy, setBusy] = useState(false)
  /** Another number loads the maps again. */
  const [turn, again] = useState(0)
  const [asking, ask] = useState<{ map: MatchMap; clear: boolean }>()
  const map = game?.map
  useEffect(() => retry(() => Promise.all([matchesApi.getOne(id), matchMapsApi.getAll(id)]), ([{ data }, rows]) => { setMaps(rows.data); onState(data.status, rows.data) }),
    [id, onState, revision, turn, map?.name, map?.phase, map?.team_ct.score, map?.team_t.score])

  const rows = maps?.filter((m) => m.map_name && m.veto_type !== 'ban') ?? []
  const pending = Object.keys(drafts).length > 0
  /** Typed for a map that is no longer in the veto. */
  const lost = maps ? Object.entries(drafts).filter(([key]) => !rows.some((m) => keyOf(m) === key)) : []
  // A question is about the map as it was. Once CS2 or somebody else changed that, it goes.
  const asked = asking && rows.find((m) => keyOf(m) === keyOf(asking.map))
  const moved = !!asking && (!asked || asked.status !== asking.map.status || !sameResult(asked, asking.map))
  useEffect(() => { if (moved) showToast('This map just changed. Check its result and try again.', 'error') }, [moved, showToast])
  useEffect(() => onPending(pending), [onPending, pending])
  const drop = (row: string) => setDrafts((old) => Object.fromEntries(Object.entries(old).filter(([key]) => key !== row)))
  function edit(m: MatchMap, patch: Partial<Fields>) {
    const next = { ...(drafts[keyOf(m)] ?? { ...saved(m), from: m }), ...patch }
    // The team with more rounds is the winner. Only an equal score, such as 0 : 0 for a forfeit, needs a choice.
    const lead = Number(next.score1) - Number(next.score2)
    if (!('winner' in patch) && lead) next.winner = lead > 0 ? '1' : '2'
    setDrafts((old) => ({ ...old, [keyOf(m)]: next }))
  }
  async function send(m: MatchMap, winner: 1 | 2 | null, score1 = 0, score2 = 0) {
    setBusy(true)
    try {
      const { data } = await matchMapsApi.setResult(id, m.id, { winner, score1, score2, was: { map_id: m.map_id!, result: resultOf(m), live: m.status === 'live' } })
      const { data: fresh } = await matchMapsApi.getAll(id)
      setMaps(fresh)
      drop(keyOf(m))
      onState(data.status, fresh)
      showToast(winner ? 'Result saved' : 'Result removed', 'success')
    } catch (error) { showToast(apiError(error, 'Could not save the result.'), 'error'); again((n) => n + 1) }
    finally { setBusy(false) }
  }
  function save(m: MatchMap) {
    const d = drafts[keyOf(m)]
    return d && send(m, d.winner === '1' ? 1 : 2, Number(d.score1), Number(d.score2))
  }

  return (
    <FormSection title="Map results" hint="CS2 fills these in. Set one by hand for a forfeit, an advantage or a wrong result. The maps won and the match status follow.">
      <div className="w-full min-w-0">
        <Table className="min-w-[540px] table-fixed [&_td]:h-[43px] [&_td]:py-1 [&_td]:pl-0 [&_th]:h-7 [&_th]:pl-0">
          <TableHeader><TableRow><TableHead className="w-[18%]">Map</TableHead><TableHead className="w-[15%]">{names[0]}</TableHead><TableHead className="w-[15%]">{names[1]}</TableHead><TableHead className="w-[24%]">Winner</TableHead><TableHead className="w-[28%]"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {!rows.length && <EmptyRow columns={5}>{maps ? 'Choose the maps in the veto and save the match first.' : 'Loading the results'}</EmptyRow>}
            {rows.map((m) => {
              const name = m.map_display_name || m.map_name, typed = drafts[keyOf(m)], d = typed ?? saved(m)
              const clash = !!typed && !sameResult(typed.from, m), now = resultOf(m)
              const ready = !!typed && !!d.winner && [d.score1, d.score2].every((s) => /^\d{0,3}$/.test(s)) && !busy
              const submit = () => m.status === 'live' ? ask({ map: m, clear: false }) : save(m)
              const score = (key: 'score1' | 'score2', team: string) => (
                <Input className="h-8" type="number" min="0" max="999" placeholder="0" aria-label={`${name}, rounds of ${team}`} value={d[key]}
                  onChange={(e) => edit(m, { [key]: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (ready && !clash) submit() } }} />
              )
              return (
                <Fragment key={m.id}><TableRow>
                  <TableCell>{name}{m.status === 'live' && <span className="block text-[13px] leading-[17px] text-muted-foreground">Live</span>}</TableCell>
                  <TableCell>{score('score1', names[0])}</TableCell>
                  <TableCell>{score('score2', names[1])}</TableCell>
                  <TableCell><NativeSelect className="h-8" aria-label={`${name}, winner`} value={d.winner} onChange={(e) => edit(m, { winner: e.target.value })}>
                    <option value="" disabled>Open</option><option value="1">{names[0]}</option><option value="2">{names[1]}</option></NativeSelect></TableCell>
                  <TableCell><div className="flex gap-1.5">
                    {typed ? <>
                      <Button type="button" size="sm" disabled={!ready || clash} onClick={submit}>Save</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => drop(keyOf(m))}>Undo</Button>
                    </> : m.status === 'completed' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => ask({ map: m, clear: true })}>Remove</Button>}
                  </div></TableCell>
                </TableRow>
                {/* Apart from Save, so a click on that never replaces a result which arrived in the same moment. */}
                {clash && <TableRow><TableCell colSpan={5}><div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="text-warning">{now ? `${name} was just saved as ${now.score1} : ${now.score2}${now.winner ? ' for ' + names[now.winner - 1] : ''}.` : `The result of ${name} was just removed.`}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => drop(keyOf(m))}>{now ? 'Keep that' : 'Leave it open'}</Button>
                  <Button type="button" size="sm" variant="outline" disabled={!ready} onClick={submit}>{now ? 'Replace with mine' : 'Save mine'}</Button></div></TableCell></TableRow>}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
        {lost.map(([key, d]) => <div key={key} role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t pt-2">
          <span className="text-warning">{d.from.map_display_name || d.from.map_name} is no longer in this step of the veto. Your result {d.score1 || 0} : {d.score2 || 0} is not saved.</span>
          <Button type="button" size="sm" variant="outline" onClick={() => drop(key)}>Discard it</Button></div>)}
      </div>
      <ConfirmDialog open={!!asking && !moved} onOpenChange={(open) => { if (!open) ask(undefined) }}
        title={asking?.clear ? 'Remove this result?' : 'End this map now?'} action={asking?.clear ? 'Remove result' : 'End map'}
        onConfirm={() => asking && (asking.clear ? send(asking.map, null) : save(asking.map))}>
        {asking?.clear ? 'The map counts as not played and CS2 can fill it in again. If it decided the match, the match is open again.'
          : 'CS2 is still playing this map. Its further rounds are ignored and the overlay shows the result.'}
      </ConfirmDialog>
    </FormSection>
  )
}
