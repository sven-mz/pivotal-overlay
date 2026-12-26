// Script for settings.html: the settings window of the desktop app. The app serves it itself, so it also opens when the server does not start.
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { mount } from './mount'
import AppSettings from './pages/app/AppSettings'

const params = new URLSearchParams(location.search)
if (params.get('theme') === 'light') document.documentElement.dataset.theme = 'light'
// Forms need a router, for their links and the question about unsaved changes.
const router = createMemoryRouter([{ path: '/', element: <AppSettings /> }])
mount(<RouterProvider router={router} />)
