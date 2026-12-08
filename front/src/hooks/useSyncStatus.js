import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { usePolling } from './usePolling.js'

// Saúde da API + estado do coletor, atualizados a cada 15 s em qualquer tela.
export function useSyncStatus() {
  const [state, setState] = useState({ online: null, sync: null, checkedAt: null })

  const load = useCallback(async () => {
    const [health, sync] = await Promise.allSettled([api.getHealth(), api.getSyncStatus()])
    const online = health.status === 'fulfilled' && health.value?.status === 'ok'
    setState((prev) => ({
      online,
      sync: sync.status === 'fulfilled' ? sync.value : prev.sync,
      checkedAt: Date.now(),
    }))
  }, [])

  useEffect(() => {
    load()
  }, [load])
  usePolling(load)

  return state
}
