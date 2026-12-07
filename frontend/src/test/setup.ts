import 'fake-indexeddb/auto'

// Ambiente "node" do Vitest: fornece o mínimo de window/document usado pelos módulos.
const alvo = new EventTarget()
const g = globalThis as Record<string, unknown>
if (!g.window) {
  g.window = Object.assign(alvo, { location: { origin: 'http://localhost' } })
}
if (!g.localStorage) {
  const mapa = new Map<string, string>()
  g.localStorage = {
    getItem: (k: string) => mapa.get(k) ?? null,
    setItem: (k: string, v: string) => void mapa.set(k, v),
    removeItem: (k: string) => void mapa.delete(k),
    clear: () => mapa.clear(),
  }
}
