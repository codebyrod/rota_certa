import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api/client.js'
import StatusCards from '../components/StatusCards.jsx'
import FilterBar from '../components/FilterBar.jsx'
import DeliveriesTable from '../components/DeliveriesTable.jsx'
import Pagination from '../components/Pagination.jsx'
import { useDebounce } from '../hooks/useDebounce.js'
import { usePolling } from '../hooks/usePolling.js'
import { exportToCsv, exportToPdf, fetchAllDeliveries } from '../utils/exportDeliveries.js'
import { findGroupByStatus, getStatusInfo } from '../utils/statusMap.js'

const PAGE_SIZE = 20

// /api/statuses pode devolver { total, items: [...] } ou a lista na raiz.
function normalizeStatuses(data) {
  const items = Array.isArray(data) ? data : data?.items || []
  const total = Array.isArray(data) ? items.reduce((sum, i) => sum + (i.count || 0), 0) : data?.total ?? 0
  return { total, items }
}

export default function DeliveriesPage() {
  const [params, setParams] = useSearchParams()
  const status = params.get('status') || ''
  const q = params.get('q') || ''
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1)

  const updateParams = useCallback(
    (changes, { replace = false } = {}) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          Object.entries(changes).forEach(([key, value]) => {
            if (value === '' || value === null || value === undefined || (key === 'page' && Number(value) <= 1)) {
              next.delete(key)
            } else {
              next.set(key, String(value))
            }
          })
          return next
        },
        { replace },
      )
    },
    [setParams],
  )

  // ----- Busca com debounce, sincronizada com ?q= -----
  const [text, setText] = useState(q)
  const debouncedText = useDebounce(text, 350)
  const lastWritten = useRef(q)

  useEffect(() => {
    const clean = debouncedText.trim()
    if (clean !== lastWritten.current) {
      lastWritten.current = clean
      updateParams({ q: clean, page: 1 }, { replace: true })
    }
  }, [debouncedText, updateParams])

  // Mudança de ?q= vinda de fora (voltar, limpar filtros): reflete no campo.
  useEffect(() => {
    if (q !== lastWritten.current) {
      lastWritten.current = q
      setText(q)
    }
  }, [q])

  // ----- Lista -----
  const [list, setList] = useState({ state: 'loading', data: null, error: null })
  const [refreshFailed, setRefreshFailed] = useState(false)
  const listRequest = useRef(0)

  const loadList = useCallback(
    async ({ silent = false } = {}) => {
      const id = ++listRequest.current
      if (!silent) setList((s) => ({ ...s, state: 'loading', error: null }))
      try {
        const data = await api.getDeliveries({ page, pageSize: PAGE_SIZE, status, q })
        if (id !== listRequest.current) return
        setList({ state: 'ready', data, error: null })
        setRefreshFailed(false)
      } catch (error) {
        if (id !== listRequest.current) return
        if (silent) {
          setRefreshFailed(true) // mantém os dados já exibidos
        } else {
          setList({ state: 'error', data: null, error })
        }
      }
    },
    [page, status, q],
  )

  useEffect(() => {
    loadList()
  }, [loadList])

  // ----- Resumo por status -----
  const [summary, setSummary] = useState({ loading: true, error: null, data: null })
  const loadSummary = useCallback(async ({ silent = false } = {}) => {
    try {
      const data = normalizeStatuses(await api.getStatuses())
      setSummary({ loading: false, error: null, data })
    } catch (error) {
      if (!silent) setSummary({ loading: false, error, data: null })
    }
  }, [])

  useEffect(() => {
    loadSummary()
  }, [loadSummary])

  // ----- Atualização silenciosa a cada 15 s (não mexe em página, filtro ou busca) -----
  usePolling(() => {
    loadList({ silent: true })
    loadSummary({ silent: true })
  })

  // Se a lista encolheu e a página atual deixou de existir, volta para a última.
  const totalPages = list.data?.total_pages ?? 0
  useEffect(() => {
    if (list.state === 'ready' && totalPages > 0 && page > totalPages) {
      updateParams({ page: totalPages }, { replace: true })
    }
  }, [list.state, totalPages, page, updateParams])

  // Nas páginas de atalho (submenu) o status é fixo: só a busca conta como filtro.
  const group = findGroupByStatus(status)
  const hasFilters = group ? Boolean(q || text.trim()) : Boolean(status || q || text.trim())
  const clearFilters = () => {
    lastWritten.current = ''
    setText('')
    updateParams({ status: group ? status : '', q: '', page: 1 })
  }

  // ----- Exportação (CSV / PDF) da consulta filtrada inteira, não só da página visível -----
  const [exporting, setExporting] = useState(null) // null | 'csv' | 'pdf'
  const [exportError, setExportError] = useState('')

  const handleExport = async (kind) => {
    if (exporting) return
    setExporting(kind)
    setExportError('')
    try {
      const records = await fetchAllDeliveries({ status, q })
      if (records.length === 0) {
        setExportError('Não há entregas para exportar com os filtros atuais.')
        return
      }
      if (kind === 'csv') {
        exportToCsv(records)
      } else {
        await exportToPdf(records, { statusLabel: status ? getStatusInfo(status).label : '', q })
      }
    } catch (error) {
      setExportError(error?.message || 'Não foi possível gerar o arquivo. Tente novamente.')
    } finally {
      setExporting(null)
    }
  }

  const statuses = (summary.data?.items || []).map((i) => i.status)
  const items = list.data?.items || []

  return (
    <div className="page">
      <div className="page__head">
        <h1 className="page__title">{group?.label || 'Entregas'}</h1>
        <p className="page__lead">Acompanhe a situação das entregas sincronizadas do portal RotaCerta.</p>
      </div>

      {!group && (
        <StatusCards
          summary={summary.data}
          loading={summary.loading}
          error={summary.error}
          activeStatus={status}
          onSelect={(value) => updateParams({ status: value, page: 1 })}
        />
      )}

      <section className="panel table-card" aria-label="Lista de entregas">
        <FilterBar
          text={text}
          onTextChange={setText}
          status={status}
          onStatusChange={(value) => updateParams({ status: value, page: 1 })}
          statuses={statuses}
          showStatus={!group}
          hasFilters={hasFilters}
          onClear={clearFilters}
          onExport={handleExport}
          exporting={exporting}
          exportDisabled={list.state !== 'ready' || items.length === 0}
        />
        {exportError && (
          <p className="inline-note inline-note--warn" role="alert">
            {exportError}
          </p>
        )}
        {refreshFailed && (
          <p className="inline-note inline-note--warn" role="status">
            Não foi possível atualizar agora. Exibindo os últimos dados carregados.
          </p>
        )}
        <DeliveriesTable
          state={list.state}
          items={items}
          error={list.error}
          onRetry={() => loadList()}
          hasFilters={hasFilters}
          onClear={clearFilters}
        />
        {list.state === 'ready' && (
          <Pagination
            page={list.data.page ?? page}
            pageSize={list.data.page_size ?? PAGE_SIZE}
            total={list.data.total ?? 0}
            totalPages={list.data.total_pages ?? 1}
            onChange={(next) => updateParams({ page: next })}
          />
        )}
      </section>
    </div>
  )
}
