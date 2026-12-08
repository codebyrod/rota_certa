import { Link, NavLink, useLocation, useSearchParams } from 'react-router-dom'
import { BookOpen, LayoutDashboard, PackageSearch, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import symbol from '../assets/logo-symbol-reversed.png'
import { DELIVERY_GROUPS, findGroupByStatus, groupStatusValue } from '../utils/statusMap.js'

export default function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }) {
  const location = useLocation()
  const [params] = useSearchParams()

  const onList = location.pathname === '/entregas'
  const activeGroup = onList ? findGroupByStatus(params.get('status')) : null
  // O item "Entregas" fica ativo na lista e no detalhe, exceto quando um atalho do submenu está ativo.
  const entregasActive = location.pathname.startsWith('/entregas') && !activeGroup

  return (
    <aside className={`sidebar ${mobileOpen ? 'sidebar--open' : ''}`} aria-label="Menu principal">
      <div className="sidebar__brand">
        <img src={symbol} alt="" className="sidebar__symbol" width="34" height="34" />
        <div className="sidebar__wordmark">
          <span className="sidebar__name">
            <strong>Rota</strong>Certa
          </span>
          <span className="sidebar__tag">Logística</span>
        </div>
        <button type="button" className="icon-btn icon-btn--dark sidebar__close" onClick={onCloseMobile} aria-label="Fechar menu">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <nav className="sidebar__nav">
        <NavLink to="/" end className="nav-item" title="Dashboard">
          <LayoutDashboard size={18} aria-hidden="true" />
          <span className="nav-item__label">Dashboard</span>
        </NavLink>

        <div className="nav-group">
          <Link
            to="/entregas"
            className={`nav-item ${entregasActive ? 'active' : ''}`}
            title="Entregas"
            aria-current={entregasActive && onList ? 'page' : undefined}
          >
            <PackageSearch size={18} aria-hidden="true" />
            <span className="nav-item__label">Entregas</span>
          </Link>

          <ul className="nav-sub" aria-label="Atalhos de entregas">
            {DELIVERY_GROUPS.map((group) => {
              const active = activeGroup?.key === group.key
              return (
                <li key={group.key}>
                  <Link
                    to={`/entregas?status=${groupStatusValue(group)}`}
                    className={`nav-sub__item ${active ? 'active' : ''}`}
                    title={group.label}
                    aria-current={active ? 'page' : undefined}
                  >
                    <span className="nav-item__label">{group.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>

        <NavLink to="/documentacao" className="nav-item" title="Documentação">
          <BookOpen size={18} aria-hidden="true" />
          <span className="nav-item__label">Documentação</span>
        </NavLink>
      </nav>

      <div className="sidebar__foot">
        <p className="sidebar__note">Consulta somente leitura, com dados da API local.</p>
        <button
          type="button"
          className="icon-btn icon-btn--dark sidebar__collapse"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          title={collapsed ? 'Expandir menu' : 'Recolher menu'}
        >
          {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
        </button>
      </div>
    </aside>
  )
}
