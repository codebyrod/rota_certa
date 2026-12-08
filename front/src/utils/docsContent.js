// Conteúdo da página "Documentação". Edite aqui para atualizar a estrutura exibida no app.

export const DOC_SECTIONS = [
  { id: 'visao-geral', label: 'Visão geral' },
  { id: 'arquitetura', label: 'Arquitetura' },
  { id: 'estrutura', label: 'Estrutura de pastas' },
  { id: 'dados', label: 'Modelo de dados' },
  { id: 'api', label: 'Endpoints da API' },
  { id: 'coletor', label: 'Fluxo do coletor' },
  { id: 'front', label: 'Front-end' },
  { id: 'status', label: 'Status das entregas' },
  { id: 'execucao', label: 'Como executar' },
]

export const OVERVIEW = {
  summary:
    'O RotaCerta espelha as entregas do portal em um PostgreSQL local e as expõe por uma API REST somente leitura, consumida por um dashboard e por listagens filtráveis em React.',
  points: [
    { title: 'Coletor', text: 'Único processo que fala com o portal. Faz carga inicial, sincronização incremental e reconciliação.' },
    { title: 'API', text: 'FastAPI somente leitura. Única escrita: sinal de prioridade ao abrir uma entrega sem detalhe.' },
    { title: 'Front-end', text: 'React + Vite. Dashboard, listagem com atalhos por situação e detalhe com linha do tempo.' },
  ],
}

// Serviços e fluxo (usado no diagrama de blocos).
export const SERVICES = [
  { name: 'Portal RotaCerta', kind: 'externo', desc: 'Fonte dos dados (HTTP + JWT de curta duração).' },
  { name: 'collector', kind: 'worker', desc: 'Worker Python. Lê o portal e grava no banco.' },
  { name: 'db', kind: 'dados', desc: 'PostgreSQL 16, volume pgdata.' },
  { name: 'api', kind: 'api', desc: 'FastAPI + Uvicorn, porta 8000, somente leitura.' },
  { name: 'web', kind: 'front', desc: 'SPA React (Vite), porta 5173.' },
]

export const COMPOSE_ORDER = ['db (saudável)', 'migrate (alembic upgrade head)', 'api · collector · web']

// Árvore de pastas. type: 'dir' | 'file'.
export const TREE = [
  { name: 'rotacerta/', type: 'dir', note: 'raiz do projeto', depth: 0 },
  { name: 'docker-compose.yml', type: 'file', note: 'db, migrate, api, collector, web', depth: 1 },
  { name: '.env.example', type: 'file', note: 'modelo de variáveis de ambiente', depth: 1 },
  { name: 'docs/', type: 'dir', note: 'documentos de apoio (ex.: DASHBOARD_METRICS.md)', depth: 1 },
  { name: 'backend/', type: 'dir', note: 'Python 3.12', depth: 1 },
  { name: 'app/', type: 'dir', note: 'API FastAPI', depth: 2 },
  { name: 'main.py', type: 'file', note: 'criação da aplicação e prefixo /api', depth: 3 },
  { name: 'api/', type: 'dir', note: 'routes.py (endpoints), deps.py (sessões de banco)', depth: 3 },
  { name: 'models/', type: 'dir', note: 'Delivery, Occurrence, SyncState (SQLAlchemy)', depth: 3 },
  { name: 'schemas/', type: 'dir', note: 'contratos Pydantic (delivery, dashboard)', depth: 3 },
  { name: 'core/', type: 'dir', note: 'config, database, logging', depth: 3 },
  { name: 'collector/', type: 'dir', note: 'worker de sincronização', depth: 2 },
  { name: 'main.py', type: 'file', note: 'loop principal e encerramento limpo', depth: 3 },
  { name: 'sync.py', type: 'file', note: 'máquina de estados da sincronização', depth: 3 },
  { name: 'portal_client.py', type: 'file', note: 'login, JWT, backoff e ritmo das chamadas', depth: 3 },
  { name: 'mapper.py', type: 'file', note: 'payload do portal → colunas do banco', depth: 3 },
  { name: 'repository.py', type: 'file', note: 'upserts em lote e gravação de ocorrências', depth: 3 },
  { name: 'migrations/', type: 'dir', note: 'Alembic (0001 estrutura inicial, 0002 prioridade)', depth: 2 },
  { name: 'tests/', type: 'dir', note: 'pytest (dashboard, hidratação)', depth: 2 },
  { name: 'front/', type: 'dir', note: 'React 18 + Vite 5', depth: 1 },
  { name: 'src/pages/', type: 'dir', note: 'Dashboard, Entregas, Detalhe, Documentação', depth: 2 },
  { name: 'src/components/', type: 'dir', note: 'Sidebar, FilterBar, tabela, cartões, dashboard/', depth: 2 },
  { name: 'src/hooks/', type: 'dir', note: 'polling, debounce, sync status, localStorage', depth: 2 },
  { name: 'src/api/client.js', type: 'file', note: 'cliente HTTP único (somente GET)', depth: 2 },
  { name: 'src/utils/', type: 'dir', note: 'statusMap, formatadores, exportação CSV/PDF, docsContent', depth: 2 },
  { name: 'scripts/mock-api.mjs', type: 'file', note: 'API simulada para desenvolver o front sem banco', depth: 2 },
]

export const TABLES = [
  {
    name: 'deliveries',
    desc: 'Uma linha por entrega do portal.',
    columns: [
      ['tracking_code', 'varchar(32)', 'Código de rastreio. Único e indexado.'],
      ['invoice_number / order_number', 'varchar(32)', 'Nota fiscal e pedido do cliente.'],
      ['recipient_*  /  origin_*', 'varchar', 'Nome, cidade e UF de destinatário e origem.'],
      ['weight_kg · volumes', 'numeric · int', 'Peso e volumes.'],
      ['merchandise_value · freight_value', 'numeric(14,2)', 'Valores em decimal exato.'],
      ['status', 'varchar(50)', 'Valor cru do portal, sem tradução. Indexado.'],
      ['estimated_delivery_date · delivered_at', 'date · timestamptz', 'Previsão e data da entrega.'],
      ['portal_created_at · portal_updated_at', 'timestamptz', 'Datas do portal, gravadas em UTC.'],
      ['details_synced_at', 'timestamptz', 'Checkpoint da hidratação. Nulo = detalhe ainda não baixado.'],
      ['priority_requested_at', 'timestamptz', 'Pedido de prioridade feito pela API (fila FIFO).'],
      ['raw_payload', 'jsonb', 'JSON completo do portal.'],
    ],
  },
  {
    name: 'occurrences',
    desc: 'Histórico de ocorrências de cada entrega.',
    columns: [
      ['delivery_id', 'FK → deliveries.id', 'Exclusão em cascata.'],
      ['type · location', 'varchar', 'Sempre preenchidos (vazio quando ausentes) para manter a unicidade.'],
      ['description', 'text', 'Descrição da ocorrência.'],
      ['occurred_at', 'timestamptz', 'Instante da ocorrência.'],
    ],
    note: 'Único por (delivery_id, occurred_at, type, location): reprocessar não duplica.',
  },
  {
    name: 'sync_state',
    desc: 'Controle da sincronização (linha única, id = 1).',
    columns: [
      ['last_watermark_at', 'timestamptz', 'Maior portal_updated_at consolidado.'],
      ['initial_load_completed', 'boolean', 'Só vira true após a carga inicial completa.'],
      ['last_run_at', 'timestamptz', 'Fim da última rodada (monitoramento).'],
    ],
  },
]

export const ENDPOINTS = [
  { method: 'GET', path: '/api/health', desc: 'Saúde da aplicação e do banco (503 se o banco não responde).' },
  { method: 'GET', path: '/api/sync/status', desc: 'Estado da sincronização e total de entregas.' },
  { method: 'GET', path: '/api/statuses', desc: 'Contagem de entregas por status.' },
  {
    method: 'GET',
    path: '/api/deliveries',
    desc: 'Listagem paginada.',
    params: 'status (aceita vários, separados por vírgula) · q · page · page_size (máx. 100)',
  },
  { method: 'GET', path: '/api/deliveries/{tracking_code}', desc: 'Detalhe com ocorrências. Hidrata sob demanda se necessário.' },
  { method: 'GET', path: '/api/dashboard/metrics', desc: 'KPIs agregados.', params: 'days (1 a 365, opcional)' },
]

export const COLLECTOR_STEPS = [
  { title: 'Cold start', text: 'Garante sessão válida e atende pedidos prioritários feitos pela API.' },
  { title: 'Carga inicial', text: 'Varre a listagem, faz upsert em lote e hidrata cada entrega. É retomável.' },
  { title: 'Incremental', text: 'Lê do mais novo ao mais antigo e para no ponto de corte (watermark − overlap).' },
  { title: 'Reconciliação', text: 'A cada 60 ciclos compara o total do portal com o local e refaz a varredura se divergir.' },
]

export const FRONT_ROUTES = [
  { path: '/', page: 'DashboardPage', desc: 'KPIs, gráficos, mapa e radar de exceções.' },
  { path: '/entregas', page: 'DeliveriesPage', desc: 'Resumo por status, busca, filtros e exportação CSV/PDF.' },
  { path: '/entregas?status=…', page: 'DeliveriesPage', desc: 'Atalhos do submenu: apenas a tabela da situação escolhida.' },
  { path: '/entregas/:trackingCode', page: 'DeliveryDetailPage', desc: 'Dados da entrega e linha do tempo de ocorrências.' },
  { path: '/documentacao', page: 'DocsPage', desc: 'Esta página.' },
]

export const STATUS_DOC = [
  { raw: 'aguardando_coleta', label: 'Aguardando coleta', tone: 'gray' },
  { raw: 'coletado / coletada', label: 'Coletada', tone: 'blue' },
  { raw: 'em_transferencia', label: 'Em transferência', tone: 'blue' },
  { raw: 'em_transito', label: 'Em trânsito', tone: 'blue' },
  { raw: 'saiu_para_entrega / em_rota_entrega', label: 'Saiu para entrega', tone: 'amber' },
  { raw: 'entregue', label: 'Entregue', tone: 'green' },
  { raw: 'atrasada', label: 'Atrasada', tone: 'amber' },
  { raw: 'com_ocorrencia / ocorrencia', label: 'Ocorrência', tone: 'red' },
  { raw: 'devolvida', label: 'Devolvida', tone: 'orange' },
  { raw: 'cancelada', label: 'Cancelada', tone: 'red' },
]

export const RUN_STEPS = [
  { title: 'Configurar o ambiente', code: 'cp .env.example .env', text: 'Preencha PORTAL_LOGIN e PORTAL_PASSWORD.' },
  { title: 'Subir tudo', code: 'docker compose up --build', text: 'Cria as tabelas, sobe API, coletor e front.' },
  { title: 'Só o front, sem banco', code: 'cd front && npm install\nnpm run mock-api   # terminal 1\nnpm run dev        # terminal 2', text: 'Usa a API simulada em scripts/mock-api.mjs.' },
  { title: 'Testes do backend', code: 'cd backend && pytest', text: 'Usa testcontainers (requer Docker).' },
]

export const ENV_VARS = [
  ['PORTAL_BASE_URL · PORTAL_LOGIN · PORTAL_PASSWORD', 'Acesso ao portal.'],
  ['POSTGRES_DB · POSTGRES_USER · POSTGRES_PASSWORD · DATABASE_URL', 'Banco de dados.'],
  ['SYNC_INTERVAL_SECONDS · PAGE_SIZE · REQUEST_TIMEOUT_SECONDS · SAFETY_OVERLAP_SECONDS', 'Ritmo e janela da sincronização.'],
  ['DETAIL_WAIT_TIMEOUT_SECONDS · DETAIL_WAIT_POLL_INTERVAL_MS', 'Espera da hidratação sob demanda.'],
  ['VITE_API_BASE_URL', 'URL da API usada pelo front.'],
]
