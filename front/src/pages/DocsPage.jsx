import { useEffect, useState } from 'react'
import { FileText, Folder } from 'lucide-react'
import '../docs.css'
import {
  COLLECTOR_STEPS,
  COMPOSE_ORDER,
  DOC_SECTIONS,
  ENDPOINTS,
  ENV_VARS,
  FRONT_ROUTES,
  OVERVIEW,
  RUN_STEPS,
  SERVICES,
  STATUS_DOC,
  TABLES,
  TREE,
} from '../utils/docsContent.js'

function Section({ id, title, lead, children }) {
  return (
    <section id={id} className="panel doc-section" aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`} className="doc-section__title">
        {title}
      </h2>
      {lead && <p className="doc-section__lead">{lead}</p>}
      {children}
    </section>
  )
}

export default function DocsPage() {
  const [active, setActive] = useState(DOC_SECTIONS[0].id)

  // Destaca no índice a seção visível.
  useEffect(() => {
    const els = DOC_SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean)
    if (!('IntersectionObserver' in window) || els.length === 0) return undefined
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActive(visible[0].target.id)
      },
      { rootMargin: '-80px 0px -60% 0px' },
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])

  return (
    <div className="page">
      <div className="page__head">
        <h1 className="page__title">Documentação</h1>
        <p className="page__lead">Estrutura do projeto RotaCerta: arquitetura, dados, API, coletor e front-end.</p>
      </div>

      <div className="docs">
        <nav className="docs__index panel" aria-label="Índice da documentação">
          <ol>
            {DOC_SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className={active === s.id ? 'is-active' : ''} aria-current={active === s.id ? 'true' : undefined}>
                  {s.label}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="docs__body">
          <Section id="visao-geral" title="Visão geral" lead={OVERVIEW.summary}>
            <div className="doc-cards">
              {OVERVIEW.points.map((p) => (
                <div key={p.title} className="doc-card">
                  <h3>{p.title}</h3>
                  <p>{p.text}</p>
                </div>
              ))}
            </div>
          </Section>

          <Section id="arquitetura" title="Arquitetura" lead="Cinco serviços no Docker Compose. Só o coletor escreve dados; a API apenas lê.">
            <ol className="doc-flow" aria-label="Fluxo dos serviços">
              {SERVICES.map((s) => (
                <li key={s.name} className={`doc-node doc-node--${s.kind}`}>
                  <strong>{s.name}</strong>
                  <span>{s.desc}</span>
                </li>
              ))}
            </ol>
            <p className="doc-note">
              <strong>Fluxo dos dados:</strong> {SERVICES.map((s) => s.name).join(' → ')}.
            </p>
            <p className="doc-note">
              <strong>Ordem de subida:</strong> {COMPOSE_ORDER.join(' → ')}. Só o <code>migrate</code> altera o esquema.
            </p>
          </Section>

          <Section id="estrutura" title="Estrutura de pastas" lead="Onde cada responsabilidade mora no repositório.">
            <ul className="doc-tree" aria-label="Árvore de pastas">
              {TREE.map((n, i) => (
                <li key={`${n.name}-${i}`} style={{ paddingLeft: `${n.depth * 20}px` }}>
                  {n.type === 'dir' ? <Folder size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                  <code className={n.type === 'dir' ? 'is-dir' : ''}>{n.name}</code>
                  <span>{n.note}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="dados" title="Modelo de dados" lead="Três tabelas no PostgreSQL, criadas pelas migrations do Alembic.">
            {TABLES.map((t) => (
              <div key={t.name} className="doc-table">
                <h3>
                  <code>{t.name}</code>
                  <span>{t.desc}</span>
                </h3>
                <div className="doc-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Coluna</th>
                        <th>Tipo</th>
                        <th>Descrição</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.columns.map(([col, type, desc]) => (
                        <tr key={col}>
                          <td>
                            <code>{col}</code>
                          </td>
                          <td>{type}</td>
                          <td>{desc}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {t.note && <p className="doc-note">{t.note}</p>}
              </div>
            ))}
          </Section>

          <Section id="api" title="Endpoints da API" lead="Todos sob o prefixo /api, apenas GET.">
            <div className="doc-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Método</th>
                    <th>Rota</th>
                    <th>Descrição</th>
                  </tr>
                </thead>
                <tbody>
                  {ENDPOINTS.map((e) => (
                    <tr key={e.path}>
                      <td>
                        <span className="doc-method">{e.method}</span>
                      </td>
                      <td>
                        <code>{e.path}</code>
                      </td>
                      <td>
                        {e.desc}
                        {e.params && <div className="doc-params">Parâmetros: {e.params}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section id="coletor" title="Fluxo do coletor" lead="A cada rodada o worker decide o que fazer conforme o estado salvo em sync_state.">
            <ol className="doc-steps">
              {COLLECTOR_STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="doc-steps__n">{i + 1}</span>
                  <div>
                    <strong>{s.title}</strong>
                    <p>{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Section>

          <Section id="front" title="Front-end" lead="Rotas da aplicação React.">
            <div className="doc-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Rota</th>
                    <th>Página</th>
                    <th>O que mostra</th>
                  </tr>
                </thead>
                <tbody>
                  {FRONT_ROUTES.map((r) => (
                    <tr key={r.path}>
                      <td>
                        <code>{r.path}</code>
                      </td>
                      <td>{r.page}</td>
                      <td>{r.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section id="status" title="Status das entregas" lead="O banco guarda o status cru do portal; o front traduz para rótulo e cor.">
            <div className="doc-status">
              {STATUS_DOC.map((s) => (
                <div key={s.raw} className="doc-status__row">
                  <span className={`badge badge--${s.tone}`}>{s.label}</span>
                  <code>{s.raw}</code>
                </div>
              ))}
            </div>
            <p className="doc-note">
              Novos status do portal aparecem automaticamente em cinza. Para dar rótulo e cor, edite <code>src/utils/statusMap.js</code>.
            </p>
          </Section>

          <Section id="execucao" title="Como executar" lead="Comandos principais.">
            <ol className="doc-run">
              {RUN_STEPS.map((s) => (
                <li key={s.title}>
                  <strong>{s.title}</strong>
                  <pre>
                    <code>{s.code}</code>
                  </pre>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
            <h3 className="doc-sub">Variáveis de ambiente</h3>
            <div className="doc-scroll">
              <table>
                <tbody>
                  {ENV_VARS.map(([k, v]) => (
                    <tr key={k}>
                      <td>
                        <code>{k}</code>
                      </td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </div>
      </div>
    </div>
  )
}
