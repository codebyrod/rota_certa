import { useEffect, useRef } from 'react'

export const POLL_INTERVAL_MS = 15000

// Executa `callback` a cada `intervalMs`, pausa com a aba oculta (document.hidden),
// atualiza ao voltar para a aba e limpa o timer ao desmontar.
export function usePolling(callback, intervalMs = POLL_INTERVAL_MS) {
  const saved = useRef(callback)
  useEffect(() => {
    saved.current = callback
  })

  useEffect(() => {
    let timer = null
    const stop = () => {
      if (timer) clearInterval(timer)
      timer = null
    }
    const start = () => {
      stop()
      timer = setInterval(() => {
        if (!document.hidden) saved.current()
      }, intervalMs)
    }
    const onVisibility = () => {
      if (document.hidden) {
        stop()
      } else {
        saved.current()
        start()
      }
    }
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [intervalMs])
}
