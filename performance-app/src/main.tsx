import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './lib/onwatch'
import App from './App'
import { AuthProvider } from './lib/auth'
import { startAutoSync } from './lib/sync'
import { startTheme } from './lib/theme'
import './index.css'

// Ask the browser to keep our offline data even when the phone is low on space.
void navigator.storage?.persist?.()
startAutoSync()
startTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
)
