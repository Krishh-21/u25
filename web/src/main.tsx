import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import '@fontsource-variable/bricolage-grotesque/standard.css'
import '@fontsource-variable/dm-sans/index.css'
import './styles/base.css'
import './styles/public.css'
import './styles/workspace.css'
import './styles/connect.css'
import './styles/member.css'
import './styles/tools.css'
import { App } from './App.tsx'

const router = createBrowserRouter([{ path: '*', element: <App /> }])

createRoot(document.getElementById('root')!).render(<StrictMode><RouterProvider router={router} /></StrictMode>)
