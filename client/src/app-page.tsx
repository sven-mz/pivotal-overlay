// Script for app.html: the windows of the desktop app that must also open when no server runs. The app serves them itself.
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { LeaveGuard } from './components/admin/leave-guard'
import { mount } from './mount'
import AppSettings from './pages/app/AppSettings'
import ThisPc from './pages/app/ThisPc'

const params = new URLSearchParams(location.search), settings = params.get('page') === 'settings'
if (params.get('theme') === 'light') document.documentElement.dataset.theme = 'light'
document.title = settings ? 'Settings' : 'Pivotal Overlay'
// Forms need a router, for their links and the question about unsaved changes.
const router = createMemoryRouter([{ path: '/', element: (
  <div className="app h-screen overflow-y-auto">
    <LeaveGuard />
    <div className="page">{settings ? <AppSettings /> : <ThisPc />}</div>
  </div>
) }])
mount(<RouterProvider router={router} />)
