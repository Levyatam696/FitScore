import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'

/**
 * Testes de ponta a ponta: sobem a API com um banco temporário servindo o build
 * do frontend (rode `npm run build` antes). Navegadores ficam em .tools/ms-playwright.
 */
const PORTA = Number(process.env.FITSCORE_E2E_PORTA ?? 8799)
const backend = path.resolve(import.meta.dirname, '..', 'backend')
const python = process.env.FITSCORE_PYTHON ??
  path.join(backend, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORTA}`,
    locale: 'pt-BR',
    timezoneId: 'America/Maceio',
    serviceWorkers: 'block', // o service worker é testado à parte; aqui evita cache entre testes
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, grepInvert: /@celular/ },
    { name: 'celular', use: { ...devices['Pixel 7'] }, grep: /@celular/ },
  ],
  webServer: {
    command: `"${python}" scripts/servidor_e2e.py --porta ${PORTA}`,
    cwd: backend,
    url: `http://127.0.0.1:${PORTA}/api/saude`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
