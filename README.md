# RotaCerta

<p>
  <img src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white" alt="Python 3.12">
  <img src="https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black" alt="React 18">
  <img src="https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white" alt="Vite 5">
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16">
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white" alt="Docker Compose">
</p>

Sistema **Full Stack** que espelha as entregas do portal **RotaCerta** em um PostgreSQL local e as expõe
em uma API REST somente leitura, com um dashboard executivo em React. Resolve o problema de o portal não
oferecer consulta ágil, histórico consolidado e métricas: aqui você tem listagem filtrável, linha do tempo
de ocorrências e KPIs (taxa de entrega, SLA, frete, valor movimentado) em tempo quase real.

## Principais funcionalidades

- **Coletor autônomo** — carga inicial retomável, sincronização incremental (a cada `SYNC_INTERVAL_SECONDS`)
  e reconciliação periódica, com tratamento de token JWT expirando, cold start do portal, `429`, `5xx` e timeouts.
- **API REST somente leitura** (FastAPI) — entregas paginadas com busca, status, detalhe com ocorrências
  (hidratação sob demanda) e métricas agregadas para o dashboard.
- **Dashboard executivo** (React + Chart.js + mapa SVG do Brasil) — KPIs, previstas × entregues,
  distribuição por status/UF, radar de exceções, atualização silenciosa a cada 15 s.
- **Sobe do zero com um comando** — `docker compose up --build` cria tabelas, sobe a API, o worker e o front.

## Arquitetura

```
┌──────────────┐  HTTP + JWT (3 min)   ┌──────────────┐   upserts    ┌──────────────┐
│    Portal    │ ◄──────────────────── │  collector   │ ───────────► │              │
│  RotaCerta   │                       │ (worker py)  │              │  PostgreSQL  │
└──────────────┘                       └──────────────┘              │      16      │
                                       ┌──────────────┐   SELECT     │              │
                    web (React) ◄────► │   api        │ ◄─────────── │              │
                    Vite :5173         │  (FastAPI)   │  (read-only) └──────────────┘
                                       └──────────────┘           :8000
```

| Serviço | Função |
|---|---|
| `db` | PostgreSQL 16 Alpine, dados em volume nomeado (`pgdata`), healthcheck `pg_isready` |
| `migrate` | Roda `alembic upgrade head` **uma vez** e encerra com código 0 |
| `api` | FastAPI + Uvicorn na porta **8000** (somente leitura) |
| `collector` | Worker contínuo: carga inicial → sincronização incremental → reconciliação |
| `web` | SPA React (Vite) na porta **5173**, depende do `api` saudável |

Ordem de subida: `db` saudável → `migrate` concluído com sucesso → `api`, `collector` e `web`.
Só o `migrate` mexe no esquema, então `api` e `collector` nunca disputam a criação de tabelas.

## Tecnologias por camada

| Camada | Tecnologias |
|---|---|
| **Frontend** | React 18, Vite 5, React Router 6, Chart.js 4, jspdf, lucide-react, @svg-maps/brazil |
| **Backend** | Python 3.12, FastAPI, Uvicorn, SQLAlchemy 2.0, Pydantic Settings, Alembic, httpx |
| **Banco de dados** | PostgreSQL 16 (driver `psycopg` 3) |
| **Infraestrutura** | Docker, Docker Compose, imagens `python:3.12-slim` e `node:20-alpine` |
| **Ferramentas** | pytest + testcontainers, Vite dev server com hot reload |

## Pré-requisitos

Para rodar com Docker (recomendado), instale:

| Ferramenta | Link oficial | Validar no terminal |
|---|---|---|
| Git | [git-scm.com](https://git-scm.com/downloads) | `git --version` |
| Docker Engine | [docs.docker.com/get-docker](https://docs.docker.com/get-docker/) | `docker --version` |
| Docker Compose v2 | [docs.docker.com/compose/install](https://docs.docker.com/compose/install/) | `docker compose version` |

Execução manual (sem Docker) exige também:

| Ferramenta | Link oficial | Validar |
|---|---|---|
| Python 3.12 | [python.org](https://www.python.org/downloads/) | `python --version` |
| Node.js 20 + npm | [nodejs.org](https://nodejs.org/) | `node --version && npm --version` |
| PostgreSQL 16 | [postgresql.org/download](https://www.postgresql.org/download/) | `psql --version` |

## Variáveis de ambiente

Copie o modelo e preencha suas credenciais do portal:

```bash
cp .env.example .env
```

| Variável | Descrição | Padrão / exemplo | Obrigatória |
|---|---|---|---|
| `PORTAL_BASE_URL` | URL base do portal RotaCerta | `https://rotacerta.solucoesterceirizadas.com.br` | ✅ |
| `PORTAL_LOGIN` | Login pessoal no portal | `seu_login_aqui` | ✅ |
| `PORTAL_PASSWORD` | Senha pessoal no portal | `sua_senha_aqui` | ✅ |
| `POSTGRES_DB` | Nome do banco | `rotacerta` | ✅ |
| `POSTGRES_USER` | Usuário do banco | `rotacerta` | ✅ |
| `POSTGRES_PASSWORD` | Senha do banco | `troque_esta_senha` | ✅ |
| `DATABASE_URL` | Conexão SQLAlchemy (host `db`) | `postgresql+psycopg://rotacerta:troque_esta_senha@db:5432/rotacerta` | ✅ |
| `DB_HOST_PORT` | Porta local exposta do Postgres (se a 6543 estiver ocupada) | `6543` | ❌ |
| `SYNC_INTERVAL_SECONDS` | Espera entre ciclos incrementais do coletor | `15` | ✅ |
| `PAGE_SIZE` | Itens por página na carga inicial / reconciliação | `100` | ✅ |
| `REQUEST_TIMEOUT_SECONDS` | Timeout por requisição ao portal | `15` | ✅ |
| `SAFETY_OVERLAP_SECONDS` | Recuo do watermark (evita perder registros no mesmo segundo) | `60` | ✅ |
| `DETAIL_WAIT_TIMEOUT_SECONDS` | Máx. de espera do detalhe sob demanda na API | `6.0` | ✅ |
| `DETAIL_WAIT_POLL_INTERVAL_MS` | Intervalo entre consultas nessa espera | `250` | ✅ |
| `LOG_LEVEL` | Nível de log do coletor (`DEBUG`, `INFO`...) | `INFO` | ❌ |
| `VITE_API_BASE_URL` | URL da API no front | `http://localhost:8000` | ✅ |

> ⚠️ Se a senha do banco tiver `@ : / # %`, codifique-os na `DATABASE_URL` (ex.: `@` → `%40`).
> O `.env` **não é versionado** (está no `.gitignore`); o `.env.example` é o modelo versionado.

### `.env.example` (backend)

```dotenv
# --- Portal -------------------------------------------------------------------
PORTAL_BASE_URL=https://rotacerta.solucoesterceirizadas.com.br
PORTAL_LOGIN=seu_login_aqui
PORTAL_PASSWORD=sua_senha_aqui

# --- PostgreSQL ---------------------------------------------------------------
POSTGRES_DB=rotacerta
POSTGRES_USER=rotacerta
POSTGRES_PASSWORD=troque_esta_senha
DATABASE_URL=postgresql+psycopg://rotacerta:troque_esta_senha@db:5432/rotacerta
# DB_HOST_PORT=6543

# --- Coletor ------------------------------------------------------------------
SYNC_INTERVAL_SECONDS=15
PAGE_SIZE=100
REQUEST_TIMEOUT_SECONDS=15
SAFETY_OVERLAP_SECONDS=60

# --- Hidratação sob demanda (API) ---------------------------------------------
DETAIL_WAIT_TIMEOUT_SECONDS=6.0
DETAIL_WAIT_POLL_INTERVAL_MS=250

# --- Geral --------------------------------------------------------------------
# LOG_LEVEL=INFO
```

### `.env.example` (frontend)

```dotenv
VITE_API_BASE_URL=http://localhost:8000
```

## Instalação e execução

### 1. Clone o repositório

```bash
git clone <url-do-repositorio>
cd rotacerta
```

### 2. Com Docker (recomendado)

```bash
cp .env.example .env   # preencha PORTAL_LOGIN e PORTAL_PASSWORD
docker compose up --build
```

Em segundo plano, com logs acessíveis:

```bash
docker compose up --build -d
docker compose logs -f api        # acompanhar a API
docker compose logs -f collector  # acompanhar a sincronização ao vivo
```

Derrubar tudo (mantém os dados):

```bash
docker compose down
```

Recomeçar do zero (**apaga o banco**):

```bash
docker compose down -v && docker compose up --build
```

Validação rápida:

```bash
curl localhost:8000/api/health
curl localhost:8000/api/sync/status
curl "localhost:8000/api/deliveries?status=entregue&page_size=5"
```

- API + Swagger: <http://localhost:8000/docs>
- Dashboard: <http://localhost:5173>

### 3. Manual, sem Docker

Requer PostgreSQL 16 rodando localmente com um banco `rotacerta` criado.

**Backend (API + migrations + coletor):**

```bash
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# ajuste DATABASE_URL para apontar para o seu Postgres local
alembic upgrade head

uvicorn app.main:app --host 0.0.0.0 --port 8000    # em um terminal (API)
python -m collector.main                            # em outro terminal (coletor)
```

**Frontend:**

```bash
cd front
npm install
npm run dev        # http://localhost:5173
```

Sem backend, para desenvolver a interface com dados fictícios: `npm run mock-api` (sobe uma API fake na porta 8000).

### 4. Migrations e seeds

- As migrations são aplicadas automaticamente pelo serviço `migrate` do Compose.
- Manualmente: `cd backend && alembic upgrade head`.
- Para criar uma nova migration: `alembic revision --autogenerate -m "descricao"`.
- **Seeds:** o projeto não usa seed manual — os dados vêm do coletor, que faz a carga inicial a partir do portal.

### 5. Testes

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

Os testes usam `testcontainers` para subir um PostgreSQL descartável — não tocam no banco de desenvolvimento.

## Endpoints da API

Base URL: `http://localhost:8000` · Documentação interativa (Swagger): **`/docs`**
Todos os endpoints são **GET** e não exigem autenticação (API local, somente leitura).

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/health` | `SELECT 1` no banco. `200` ok · `503` se o banco estiver inacessível |
| `GET` | `/api/sync/status` | `initial_load_completed`, `last_watermark_at`, `last_run_at`, `total_deliveries` |
| `GET` | `/api/statuses` | Contagem por status (valor cru do portal) + total |
| `GET` | `/api/deliveries` | Lista paginada. Params: `status`, `q`, `page`, `page_size` (máx. 100) |
| `GET` | `/api/deliveries/{codigo}` | Detalhe + ocorrências (mais recente primeiro); hidrata sob demanda. `404` se não existir |
| `GET` | `/api/dashboard/metrics?days=30` | Métricas agregadas do dashboard. `days`: int 1–365, opcional (sem ele, considera tudo; fora do intervalo → `422`) |

Exemplos:

```bash
curl "localhost:8000/api/deliveries?q=RC33&page=1&page_size=20"
curl "localhost:8000/api/deliveries/RC3320U9GMQD"
curl "localhost:8000/api/dashboard/metrics?days=7"
```

## Estrutura de pastas

```
rotacerta/
├── docker-compose.yml          # orquestra db, migrate, api, collector e web
├── .env.example                # modelo de variáveis de ambiente
├── backend/
│   ├── app/
│   │   ├── main.py             # instância FastAPI, CORS, registro de rotas
│   │   ├── api/                # rotas (somente leitura) e dependências
│   │   ├── core/               # config (pydantic-settings), database, logging
│   │   ├── models/             # SQLAlchemy: Delivery, Occurrence, SyncState
│   │   └── schemas/            # schemas Pydantic de resposta
│   ├── collector/              # worker: portal_client, sync, mapper, repository
│   ├── migrations/             # Alembic (versions/0001, 0002...)
│   ├── tests/                  # pytest + testcontainers
│   ├── requirements.txt
│   └── Dockerfile              # imagem única: api / migrate / collector
├── front/
│   ├── src/
│   │   ├── api/                # cliente HTTP (somente GET)
│   │   ├── components/         # Sidebar, tabelas, badges, dashboard
│   │   ├── hooks/              # usePolling, useDebounce, useSyncStatus...
│   │   ├── pages/              # DashboardPage, DeliveriesPage, DeliveryDetailPage
│   │   └── utils/              # formatters, statusMap, export, dashboardData
│   ├── scripts/mock-api.mjs    # API fictícia para desenvolver o front
│   ├── package.json
│   └── Dockerfile              # node:20-alpine + Vite dev server
└── docs/
    └── DASHBOARD_METRICS.md    # especificação da rota /api/dashboard/metrics
```

## Troubleshooting

| Problema | Causa provável | Solução |
|---|---|---|
| `docker compose` falha com `Defina POSTGRES_DB no arquivo .env` | Falta o `.env` ou faltam variáveis | `cp .env.example .env` e preencha tudo |
| `port is already allocated` na 6543 | Postgres local (ou outro container) usando a porta | Defina `DB_HOST_PORT=5432` (ou outra livre) no `.env` |
| `port is already allocated` na 8000 / 5173 | Processo antigo na porta | `docker compose down`, ou finalize o processo local (`lsof -i :8000`) |
| `migrate` falha e reinicia | Banco ainda não responde | Já tratado pelo `healthcheck` do `db`; se persistir, `docker compose down -v` e suba de novo |
| Coletor loga erro de autenticação (`401`) | `PORTAL_LOGIN`/`PORTAL_PASSWORD` inválidos ou expirados | Corrija o `.env` e rode `docker compose up -d --force-recreate collector` |
| API responde `503` no `/api/health` | Banco inacessível | `docker compose ps db` e `docker compose logs db`; aguarde o healthcheck ficar `healthy` |
| Dashboard sem dados | Carga inicial ainda em andamento | `docker compose logs -f collector` — a fase 1 é retomável e pode levar alguns minutos |
| Front não consegue falar com a API | `VITE_API_BASE_URL` errada | Deve apontar para `http://localhost:8000`; reinicie o serviço `web` após mudar |
| Erro de conexão com caracteres especiais na senha | `@ : / # %` quebram a URL | Codifique na `DATABASE_URL` (ex.: `@` → `%40`) |
| Hot reload do front não funciona no Docker (Windows/macOS) | Eventos de arquivo não chegam ao container | Já resolvido com `watch.usePolling: true` no `vite.config.js` |

---

## Licença

Projeto pessoal de estudo e uso interno. Uso das credenciais do portal sujeito aos termos do fornecedor.
