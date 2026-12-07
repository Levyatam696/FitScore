import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { Toaster } from 'sonner'
import App from './App'
import { ProvedorReferencia, ProvedorSessao } from './contexto'
import './index.css'

if (navigator.storage?.persist) {
  // Pede ao navegador para não apagar os dados offline sob pressão de espaço.
  void navigator.storage.persist().catch(() => undefined)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ProvedorSessao>
        <ProvedorReferencia>
          <App />
          <Toaster position="top-center" theme="dark" richColors closeButton toastOptions={{ className: 'font-sans' }} />
        </ProvedorReferencia>
      </ProvedorSessao>
    </BrowserRouter>
  </StrictMode>,
)
