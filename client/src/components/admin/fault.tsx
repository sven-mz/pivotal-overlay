import { Link, useRouteError } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Band, PageHeader } from './page'

/** Takes the place of a page that broke. The overlay runs in its own window and is not touched. */
export function PageFault() {
  const error = useRouteError()
  return (
    <>
      <PageHeader title="This page has a fault" />
      <Band className="grid justify-items-start gap-3">
        <p>What is on air is not affected. Load the page again. If that does not help, open another page.</p>
        <Button onClick={() => location.reload()}>Load again</Button>
        <details><summary className="font-semibold">Details</summary><p className="mt-1.5 break-words text-muted-foreground">{error instanceof Error ? error.message : String(error)}</p></details>
      </Band>
    </>
  )
}

/** The same for a window without the menu around it, such as the Director. */
export function WindowFault() {
  return <div className="app min-h-dvh bg-background"><div className="page"><PageFault /><p><Link className="underline" to="/admin/dashboard">Go to the dashboard</Link></p></div></div>
}

export function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" />
      <Band className="grid justify-items-start gap-3">
        <p>There is no page at this address. Check the link.</p>
        <Button asChild variant="outline"><Link to="/admin/dashboard">Go to the dashboard</Link></Button>
      </Band>
    </>
  )
}
