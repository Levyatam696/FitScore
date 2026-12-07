/** Símbolo do FitScore: bloco Blood Red com uma linha de pulso que termina em tendência de alta. */
export function Logo({ className = 'size-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="16" fill="#E10620" />
      <rect x="0.5" y="0.5" width="63" height="63" rx="15.5" fill="none" stroke="#fff" strokeOpacity=".14" />
      <path d="M11 37 H21 L26 27 L32 43 L38 23 L42.5 31 H46 L53 20" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function Marca({ claro = true, compacta }: { claro?: boolean; compacta?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <Logo className="size-9 drop-shadow-[0_6px_16px_rgb(225_6_32/0.25)]" />
      <span className={claro ? 'text-white' : 'text-tinta'}>
        <span className="block text-[17px] font-bold leading-none tracking-[-0.03em]">Fit<span className="text-white/90">Score</span></span>
        <span className={`${compacta ? 'hidden' : 'block'} mt-1 text-[10px] font-semibold uppercase leading-none tracking-[0.16em] text-tinta-fraca`}>Avaliação física</span>
      </span>
    </span>
  )
}

/** Tela de espera enquanto o aplicativo carrega uma parte (antes de existir o layout). */
export function CarregandoApp() {
  return (
    <div className="grid min-h-dvh place-items-center bg-fundo" role="status">
      <div className="flex flex-col items-center gap-5">
        <Logo className="size-12 animate-pulse" />
        <span className="h-0.5 w-24 overflow-hidden rounded-full bg-white/10">
          <span className="block h-full w-1/3 animate-[deslizar_1.1s_ease-in-out_infinite] rounded-full bg-marca" />
        </span>
        <span className="sr-only">Carregando…</span>
      </div>
    </div>
  )
}
