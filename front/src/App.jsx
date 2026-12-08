import { useEffect, useState } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router-dom'
import { Menu, WifiOff } from 'lucide-react'
import Sidebar from './components/Sidebar.jsx'
import HeaderSyncStatus from './components/HeaderSyncStatus.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import DeliveriesPage from './pages/DeliveriesPage.jsx'
import DeliveryDetailPage from './pages/DeliveryDetailPage.jsx'
import DocsPage from './pages/DocsPage.jsx'
import { useSyncStatus } from './hooks/useSyncStatus.js'
import { useLocalStorageState } from './hooks/useLocalStorageState.js'

function NotFound() {
  return (
    <div className="state-panel">
      <h1 className="state-panel__title">Página não encontrada</h1>
      <p className="state-panel__text">O endereço acessado não existe nesta aplicação.</p>
      <Link className="btn btn--primary" to="/">
        Ir para o dashboard
      </Link>
    </div>
  )
}

export default function App() {
  const sync = useSyncStatus()
  const [collapsed, setCollapsed] = useLocalStorageState('rc.sidebar.collapsed', false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()

  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  return (
    <div className={`shell ${collapsed ? 'shell--collapsed' : ''}`}>
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((v) => !v)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} aria-hidden="true" />}

      <div className="shell__main">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn topbar__menu"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menu"
          >
            <Menu size={20} aria-hidden="true" />
          </button>
          <HeaderSyncStatus {...sync} />
        </header>

        {sync.online === false && (
          <div className="api-banner" role="status">
            <WifiOff size={16} aria-hidden="true" />
            <span>
              API indisponível. Os dados exibidos podem estar desatualizados; nova tentativa a cada 15 segundos.
            </span>
          </div>
        )}

        <main id="conteudo" className="content" tabIndex={-1}>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/entregas" element={<DeliveriesPage />} />
            <Route path="/entregas/:trackingCode" element={<DeliveryDetailPage />} />
            <Route path="/documentacao" element={<DocsPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}
