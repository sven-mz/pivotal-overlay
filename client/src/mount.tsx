import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/sofia-sans'
import './huds/pivotal-one/font.css'
import './index.css'
import { ToastProvider } from './contexts/ToastProvider'

/** Shows a page with the fonts, the colors and the messages that all of them share. */
export const mount = (page: ReactNode) => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>{page}</ToastProvider>
  </StrictMode>,
)
