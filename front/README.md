# RotaCerta — Frontend

SPA React + JavaScript (Vite) de **consulta** de entregas. Conversa apenas com a API FastAPI local
(`VITE_API_BASE_URL`, padrão `http://localhost:8000`), nunca com o PostgreSQL nem com o portal.

```
Portal RotaCerta → collector → PostgreSQL (db) ← api (FastAPI) ← front (React + JS)
```

## Executar

Com Docker (serviço `web` no `docker-compose.yml` da raiz):

```yaml
  web:
    build: ./front
    ports:
      - "5173:5173"
    environment:
      - VITE_API_BASE_URL=${VITE_API_BASE_URL:-http://localhost:8000}
    depends_on:
      - api
```

Acesse http://localhost:5173. Documente `VITE_API_BASE_URL=http://localhost:8000` no `.env.example` da raiz.

Sem Docker:

```bash
cd front
npm install
npm run dev
```

Sem backend, para ver a interface: `npm run mock-api` (porta 8000, dados fictícios, apenas para desenvolvimento).

## Telas

- `/` — **Dashboard executivo** (Chart.js + mapa SVG do Brasil): KPIs (taxa de entrega, SLA, frete, valor movimentado) com variação vs. período anterior,
  previstas × entregues (14 dias), rosca por situação (clique abre `/entregas?status=`), mapa por UF, corredores, cidades, radar de exceções e situação por UF.
  Período 7/30/90 dias/Tudo, atualização silenciosa a cada 15 s. Usa `/api/dashboard/metrics` (totais exatos) e uma amostra de até 1.000 entregas recentes
  de `/api/deliveries` para geografia, prazos e séries diárias (nenhuma rota nova no backend).
- `/entregas` — cartões por status (clicáveis), busca com debounce de 350 ms, filtro de situação, tabela paginada e atualização silenciosa a cada 15 s.
  Filtros e página ficam na URL (`/entregas?status=entregue&q=RC33&page=1`).
- `/entregas/:trackingCode` — dados cadastrais, carga, valores, prazos e linha do tempo de ocorrências, também com atualização a cada 15 s.

O polling pausa com a aba oculta, não reseta página, filtro nem busca, e não mostra tela de carregamento. O cabeçalho consulta
`/api/health` e `/api/sync/status` a cada 15 s em todas as telas.

## Organização

```
src/
  api/client.js          cliente HTTP (somente GET) e ApiError
  utils/formatters.js    datas (America/Sao_Paulo), moeda BRL, peso, nulos → "—"
  utils/statusMap.js     status cru → rótulo e cor; status novos são formatados automaticamente
  hooks/                 usePolling, useDebounce, useSyncStatus, useLocalStorageState
  components/            Sidebar, HeaderSyncStatus, StatusCards, FilterBar, DeliveriesTable, Pagination, OccurrenceTimeline, StatusBadge
  pages/                 DashboardPage, DeliveriesPage, DeliveryDetailPage
  components/dashboard/  KpiCards, VolumeChart, StatusDonut, BrazilMap, RankCards, ExceptionsRadar, chartSetup
  dashboard.css          estilos do dashboard
  index.css              tokens de design, base, badges e responsividade
  assets/                logotipos recortados de print-new-logo.png
```

Os tokens (cores, tipografia, espaçamento, raios) ficam no topo de `src/index.css`.

## Fora do escopo

- Tela de login ou controle de acesso (uso local na máquina do candidato).
- Gráficos analíticos e mapas interativos.
- WebSocket ou Server-Sent Events (o polling de 15 s atende).
- Exportação de relatórios (CSV/PDF) e qualquer ação de escrita.
