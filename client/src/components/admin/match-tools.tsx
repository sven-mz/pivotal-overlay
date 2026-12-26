import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { desktopApp, SERVER_URL } from '@/config'
import type { Health } from '@/director/useHealth'
import { deleteWarning, useMatchActions } from '@/hooks/useMatchActions'
import { connections } from '@/lib/readiness'
import { serverPC } from '@/lib/address'
import { matchName } from '@/lib/match'
import type { Match } from '@/types/catalog'
import { gsiApi } from '@/services/api'
import { AddToObs, StartCs2 } from './app-buttons'
import { InstallConfig } from './install-config'
import { ConfirmDialog } from './page'
import type { Tone } from './status'
import { cn } from '@/lib/utils'

function Group({ title, note, tone, children }: { title: string; note: ReactNode; tone?: Tone; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          {tone && <span aria-hidden className={cn('size-2 rounded-full', tone === 'ok' ? 'bg-ok' : tone === 'bad' ? 'bg-warning' : 'bg-muted-foreground/60')} />}{title}</h3>
        <p className="mt-0.5 text-[13px] leading-[17px] text-muted-foreground">{note}</p>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

/** The two files that hide and restore the HUD of CS2, for a PC where Install config cannot write them. */
export function HudConfigs({ size }: { size?: 'sm' }) {
  return <>{['hud_off.cfg', 'hud_on.cfg'].map((name) => (
    <Button key={name} asChild variant="outline" size={size}><a href={SERVER_URL + '/api/gsi/hud/' + name} download={name}>Download {name}</a></Button>
  ))}</>
}

/** Connects a match to OBS and CS2. With `health` it also tells whether both work. */
export function Connections({ match, health, data }: { match: Match; health?: Health; data?: { text: string; ok: boolean } }) {
  const { copyOverlay, saveConfig } = useMatchActions()
  const station = health?.station, closed = connections(health)?.obs
  const waiting: Tone = match.status === 'live' ? 'bad' : 'idle'
  return (
    <div className="grid w-full gap-x-14 gap-y-6 sm:grid-cols-2">
      <Group title="OBS overlay" tone={health && (health.outputs ? 'ok' : waiting)}
        note={health?.outputs ? `Open in OBS ${health.outputs === 1 ? 'once' : health.outputs + ' times'}.` : match.status === 'upcoming' && closed?.ok ? closed.note + '.' : desktopApp ? 'Open the scene for the match in OBS, then add the overlay.' : 'Add the link as a browser source, 1920 × 1080.'}>
        <AddToObs id={match.id} />
        <Button type="button" variant="outline" onClick={() => copyOverlay(match.id)}>Copy OBS link</Button>
        <Button asChild variant="outline"><Link to={'/overlay/' + match.id} target="_blank">Open overlay</Link></Button>
      </Group>
      <Group title="CS2 data" tone={data && (data.ok ? 'ok' : waiting)}
        note={data?.ok ? `Last data ${data.text}.` : station ? `The match is on ${station.name}, which has its own config.` : `Install the config on ${serverPC}, or download it for another one.`}>
        {station ? <Button asChild variant="outline"><Link to="/admin/stations">Open stations</Link></Button> : <>
          <InstallConfig install={(live) => gsiApi.install(match.id, live)} />
          <StartCs2 />
          <Button type="button" variant="outline" onClick={() => saveConfig(match)}>Download config</Button>
          <HudConfigs /></>}
      </Group>
    </div>
  )
}

export function DeleteMatch({ match, onDeleted }: { match: Match; onDeleted: () => void }) {
  const { remove } = useMatchActions()
  const [asking, ask] = useState(false)
  return (
    <>
      <Button type="button" variant="destructive" onClick={() => ask(true)}>Delete match</Button>
      <ConfirmDialog open={asking} onOpenChange={ask} title={'Delete ' + matchName(match) + '?'} action="Delete match" onConfirm={async () => { if (await remove(match)) onDeleted() }}>
        {deleteWarning(match)}
      </ConfirmDialog>
    </>
  )
}
