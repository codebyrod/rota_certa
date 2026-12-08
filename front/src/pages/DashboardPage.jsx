import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Inbox, RefreshCw } from "lucide-react";
import { useDashboard } from "../hooks/useDashboard.js";
import { useLocalStorageState } from "../hooks/useLocalStorageState.js";
import KpiCards from "../components/dashboard/KpiCards.jsx";
import VolumeChart from "../components/dashboard/VolumeChart.jsx";
import StatusDonut from "../components/dashboard/StatusDonut.jsx";
import BrazilMap, {
  MapSidePanel,
  METRICS,
} from "../components/dashboard/BrazilMap.jsx";
import {
  Cities,
  Corridors,
  UfStackedChart,
} from "../components/dashboard/RankCards.jsx";
import ExceptionsRadar from "../components/dashboard/ExceptionsRadar.jsx";
import { count, UF_NAMES } from "../utils/dashboardFormat.js";
import "../dashboard.css";

const PERIODS = [
  { value: 7, label: "7 dias" },
  { value: 30, label: "30 dias" },
  { value: 90, label: "90 dias" },
  { value: null, label: "Tudo" },
];

const clockFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function Card({ title, subtitle, action, className = "", children, ...rest }) {
  return (
    <section className={`dcard ${className}`} {...rest}>
      <header className="dcard__head">
        <div>
          <h2 className="dcard__title">{title}</h2>
          {subtitle && <p className="dcard__sub">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export default function DashboardPage() {
  const [days, setDays] = useLocalStorageState("rc.dashboard.period", 30);
  const [metric, setMetric] = useState("total");
  const [selectedUf, setSelectedUf] = useState(null);
  const { state, data, error, refreshFailed, reload } = useDashboard(days);

  const geo = data?.geo;
  const loading = state === "loading";
  const empty = state === "ready" && data.kpis.total === 0;

  const corridors = useMemo(
    () => geo?.corridorsFor(selectedUf) ?? [],
    [geo, selectedUf],
  );
  const cities = useMemo(
    () => geo?.citiesFor(selectedUf) ?? [],
    [geo, selectedUf],
  );
  const sampleTotal = geo?.sampleSize ?? 0;
  const corridorTotal = useMemo(
    () => [...(geo?.ufs.values() ?? [])].reduce((s, b) => s + b.total, 0),
    [geo],
  );

  const changePeriod = (value) => {
    setDays(value);
    setSelectedUf(null);
  };

  return (
    <div className="dash">
      <div className="dash__head">
        <div>
          <h1 className="page__title">Visão geral</h1>
          <p className="page__lead">
            Saúde financeira e operacional das entregas sincronizadas do portal
            RotaCerta.
          </p>
        </div>
        <div className="dash__tools">
          <div className="seg" role="group" aria-label="Período">
            {PERIODS.map((p) => (
              <button
                key={String(p.value)}
                type="button"
                className={`seg__btn ${days === p.value ? "is-active" : ""}`}
                aria-pressed={days === p.value}
                onClick={() => changePeriod(p.value)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="dash__refresh"
            onClick={reload}
            title="Atualizar agora"
            aria-label="Atualizar agora"
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>{data ? clockFormatter.format(data.loadedAt) : "—"}</span>
          </button>
        </div>
      </div>

      {refreshFailed && (
        <p
          className="inline-note inline-note--warn"
          role="status"
          style={{ margin: 0 }}
        >
          Não foi possível atualizar agora. Exibindo os últimos dados
          carregados.
        </p>
      )}

      {state === "error" ? (
        <div className="panel">
          <div className="state-panel state-panel--error" role="alert">
            <AlertTriangle size={22} aria-hidden="true" />
            <h2 className="state-panel__title">
              Não foi possível carregar o dashboard
            </h2>
            <p className="state-panel__text">
              {error?.message || "Ocorreu um erro inesperado."}
            </p>
            <button type="button" className="btn btn--primary" onClick={reload}>
              Tentar novamente
            </button>
          </div>
        </div>
      ) : empty ? (
        <div className="panel">
          <div className="state-panel">
            <Inbox size={22} aria-hidden="true" />
            <h2 className="state-panel__title">
              Nenhuma entrega neste período
            </h2>
            <p className="state-panel__text">
              {days
                ? `Nenhuma entrega foi atualizada nos últimos ${days} dias.`
                : "Ainda não há entregas na base local."}
            </p>
            {days && (
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => changePeriod(null)}
              >
                Ver todo o período
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <KpiCards
            loading={loading}
            kpis={data?.kpis}
            previous={data?.previous}
            geo={geo}
          />

          <div className="dash-grid">
            <Card
              className="span-7 dcard--dark"
              title="Mapa de entregas"
              subtitle="Por estado de destino"
              aria-busy={loading}
              action={
                <div
                  className="seg seg--dark"
                  role="group"
                  aria-label="Métrica do mapa"
                >
                  {METRICS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`seg__btn ${metric === m.id ? "is-active" : ""}`}
                      aria-pressed={metric === m.id}
                      onClick={() => setMetric(m.id)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              }
            >
              {loading ? (
                <div className="dcard__ph dcard__ph--dark" />
              ) : (
                <div className="mapcard">
                  <BrazilMap
                    ufs={geo.ufs}
                    metric={metric}
                    selected={selectedUf}
                    onSelect={setSelectedUf}
                  />
                  <MapSidePanel
                    ufs={geo.ufs}
                    metric={metric}
                    selected={selectedUf}
                    onSelect={setSelectedUf}
                    cities={cities}
                  />
                </div>
              )}
            </Card>

            <div className="span-5 dash-stack">
              <Card
                title={
                  selectedUf
                    ? `Corredores para ${UF_NAMES[selectedUf]}`
                    : "Principais corredores"
                }
                subtitle="Origem → destino, por volume"
              >
                {loading ? (
                  <div className="dcard__ph dcard__ph--sm" />
                ) : (
                  <Corridors
                    rows={corridors}
                    total={corridorTotal}
                    uf={selectedUf}
                  />
                )}
              </Card>
              <Card
                title={
                  selectedUf ? `Cidades de ${selectedUf}` : "Cidades de destino"
                }
                subtitle="Volume e % entregue"
              >
                {loading ? (
                  <div className="dcard__ph dcard__ph--sm" />
                ) : (
                  <Cities rows={cities} uf={selectedUf} />
                )}
              </Card>
            </div>

            <Card
              className="span-8"
              title="Previstas × entregues"
              subtitle="Últimos 14 dias · data prevista versus data da entrega"
              aria-busy={loading}
            >
              {loading ? (
                <div className="dcard__ph" />
              ) : (
                <VolumeChart series={geo.series} />
              )}
            </Card>

            <Card
              className="span-4"
              title="Entregas por situação"
              subtitle="Clique para ver as entregas"
              action={
                <Link to="/entregas" className="dcard__link">
                  Ver todas <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              }
              aria-busy={loading}
            >
              {loading ? (
                <div className="dcard__ph" />
              ) : (
                <StatusDonut
                  statuses={data.metrics.statuses.items}
                  total={data.metrics.total_deliveries}
                />
              )}
            </Card>

            <Card
              className="span-7"
              title="Atenção imediata"
              subtitle="Entregas críticas ou com prazo vencido · clique para abrir o detalhe"
              action={
                !loading && geo.exceptions.length > 0 ? (
                  <span className="count-pill" title="Total na amostra">
                    {count(geo.exceptions.length)}
                  </span>
                ) : null
              }
              aria-busy={loading}
            >
              {loading ? (
                <div className="dcard__ph" />
              ) : (
                <ExceptionsRadar items={geo.exceptions} />
              )}
            </Card>

            <Card
              className="span-5"
              title="Situação por UF"
              subtitle="Estados de maior volume"
            >
              {loading ? (
                <div className="dcard__ph" />
              ) : (
                <UfStackedChart ufs={geo.ufs} selected={selectedUf} />
              )}
            </Card>
          </div>

          {data?.truncated && (
            <p className="dash__foot">
              Totais, frete e valores usam toda a base. Mapa, prazos e gráficos
              diários consideram as {count(sampleTotal)} entregas mais recentes
              de {count(data.baseTotal)}.
            </p>
          )}
        </>
      )}
    </div>
  );
}
