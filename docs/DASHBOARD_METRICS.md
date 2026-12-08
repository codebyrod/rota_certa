# GET /api/dashboard/metrics

Rota nova, somente leitura. Nenhuma rota existente foi alterada.

## Parâmetros

| Parâmetro | Tipo | Descrição |
|-----------|------|-----------|
| `days`    | int (1–365), opcional | Janela móvel baseada em `portal_updated_at`. Sem o parâmetro: todas as entregas. Valor fora do intervalo ou não inteiro → **422**. |

Todas as métricas usam o mesmo conjunto de entregas (o já filtrado por `days`, se informado).

## Métricas

| Campo | Significado |
|-------|-------------|
| `total_deliveries` | Total de entregas |
| `statuses` | Mesmo formato e ordenação de `/api/statuses` |
| `freight_value`, `merchandise_value` | `sum` (NUMERIC exato; 0 se vazio) e `count` (entregas com o valor preenchido) |
| `delivered_count` | Entregas com `delivered_at` preenchido |
| `delivery_time` | Média de `delivered_at − portal_created_at` (segundos e horas) sobre `sample_size` entregas; `null` se não houver amostra |
| `period` | `days`, `since` e `until` (UTC) |

## Query

Uma única consulta `GROUP BY status` devolve, por status: `count(*)`, `count/sum(freight_value)`,
`count/sum(merchandise_value)`, `count(delivered_at)` e `sum(extract(epoch from delivered_at − portal_created_at))`.
Os totais gerais são somados em Python a partir dessas poucas linhas (uma por status), então tudo vem do
mesmo retrato do banco, nada é carregado na memória e o dinheiro nunca passa por float (somas em NUMERIC,
convertidas para número só na serialização JSON, via `NumeroDecimal`).
A média é `soma_segundos / entregues`, calculada a partir das somas (média das médias seria incorreta).

Índices: com `days`, o filtro usa `ix_deliveries_portal_updated_at` (confirmado com EXPLAIN: Bitmap Index Scan;
em tabelas minúsculas o planner pode preferir Seq Scan, o que é correto). Sem `days`, agregar a tabela inteira
exige ler todas as linhas por natureza; um índice não ajuda. **Nenhum índice novo, nenhuma migration.**

## Exemplo

```bash
curl -s "localhost:8000/api/dashboard/metrics?days=30"
```

```json
{
  "period": {"days": 30, "since": "2026-11-06T18:00:38.112560Z", "until": "2026-12-06T18:00:38.112560Z"},
  "total_deliveries": 476,
  "statuses": {
    "items": [
      {"status": "entregue", "count": 346},
      {"status": "em_transito", "count": 87},
      {"status": "cancelada", "count": 25},
      {"status": "devolvida", "count": 18}
    ],
    "total": 476
  },
  "freight_value": {"count": 476, "sum": 25381.36},
  "merchandise_value": {"count": 476, "sum": 2179876.82},
  "delivered_count": 346,
  "delivery_time": {"sample_size": 346, "average_seconds": 249700.58, "average_hours": 69.36}
}
```

Banco vazio: contagens `0`, somas `0`, `statuses.items: []`, `average_*: null`.
`days=0` → `422 {"detail": "O parâmetro 'days' deve ser um número inteiro entre 1 e 365."}`.

## Subir e validar

```bash
cp .env.example .env            # preencha as variáveis
docker compose up --build -d db migrate api
curl -s localhost:8000/api/health
curl -s localhost:8000/api/dashboard/metrics
curl -s "localhost:8000/api/dashboard/metrics?days=7"
curl -s -o /dev/null -w "%{http_code}\n" "localhost:8000/api/dashboard/metrics?days=0"   # 422
# rotas antigas
curl -s localhost:8000/api/statuses
curl -s "localhost:8000/api/deliveries?page_size=2"
curl -s localhost:8000/api/sync/status
```

## Testes (`backend/tests/test_dashboard.py`)

SQLite não serve (JSONB). A abordagem mais simples para um projeto pequeno: usar o próprio Postgres do Compose
com um banco separado de teste.

```bash
docker compose up -d db
docker compose exec db createdb -U rotacerta rotacerta_test
cd backend
pip install -r requirements-dev.txt
TEST_DATABASE_URL="postgresql+psycopg://rotacerta:SENHA@localhost:6543/rotacerta_test" pytest -v
```

Sem `TEST_DATABASE_URL`, os testes tentam subir um `postgres:16-alpine` descartável via testcontainers
(exige Docker) e, se não houver nenhum dos dois, são pulados. Os testes usam uma sessão somente leitura,
como em produção. **Nunca aponte `TEST_DATABASE_URL` para o banco real**: as tabelas são recriadas.
