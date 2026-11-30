import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { showScrollbarsWhileScrolling } from './lib/scrollbars'
import { fadeScrollEdges } from './lib/scrollFades'

showScrollbarsWhileScrolling()
fadeScrollEdges()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
