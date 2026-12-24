import '@fontsource-variable/archivo/wdth.css'
import './styles.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { get, start } from './lib/store.ts'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
void start()
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', async () => {
  try {
    const had = !!navigator.serviceWorker.controller, reg = await navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js', { scope: import.meta.env.BASE_URL })
    const offer = () => { const w = reg.waiting; if (w && had) dispatchEvent(new CustomEvent('app-update', { detail: () => { if (get().job) return; navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); w.postMessage('go') } })) }
    offer(); reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', offer))
  } catch { /* the app still works, only not offline */ }
})
