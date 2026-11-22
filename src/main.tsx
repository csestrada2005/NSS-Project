import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './neoPaper.css'
import App from './App.tsx'
import { AuthProvider } from './contexts/AuthContext'
import { Toaster } from 'sonner'
import { installClientErrorReporting } from './utils/reportClientError'

installClientErrorReporting()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
        <Toaster position="bottom-right" className="np-toaster" />
        <App />
    </AuthProvider>
  </StrictMode>,
)
