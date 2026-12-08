"""Testes de GET /api/dashboard/metrics (e de que as rotas antigas seguem intactas).

Banco de testes: PostgreSQL real (o modelo usa JSONB, então SQLite não serve).
O fixture escolhe, nesta ordem:

1. TEST_DATABASE_URL -> usa esse banco (ex.: um banco `rotacerta_test` no Postgres do
   docker-compose). ATENÇÃO: as tabelas são recriadas/limpas; nunca aponte para o banco real.
2. testcontainers   -> sobe um postgres:16-alpine descartável (precisa de Docker rodando).
3. Nenhum dos dois  -> os testes são pulados (skip), sem falhar.

Como rodar (a partir de backend/):
    pip install -r requirements-dev.txt
    pytest -v
"""

import os
from datetime import datetime, timedelta, timezone

# A engine do app é criada ao importar app.core.database e exige DATABASE_URL.
# É "preguiçosa" (não conecta), então um valor provisório basta; os testes
# substituem a sessão via dependency_overrides.
os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://x:x@localhost:5432/x")

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.api.deps import get_db  # noqa: E402
from app.core.database import Base  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Delivery  # noqa: E402

AGORA = datetime.now(timezone.utc)


# -----------------------------------------------------------------------------
# Infraestrutura: banco PostgreSQL de teste
# -----------------------------------------------------------------------------
@pytest.fixture(scope="session")
def url_banco():
    url = os.environ.get("TEST_DATABASE_URL")
    if url:
        yield url
        return
    try:
        from testcontainers.postgres import PostgresContainer

        container = PostgresContainer("postgres:16-alpine", driver="psycopg")
        container.start()
    except Exception as exc:  # Docker ausente, testcontainers não instalado etc.
        pytest.skip(f"Sem PostgreSQL de teste (defina TEST_DATABASE_URL ou ligue o Docker): {exc}")
    try:
        yield container.get_connection_url()
    finally:
        container.stop()


@pytest.fixture(scope="session")
def engines(url_banco):
    opcoes = "-c timezone=UTC"
    escrita = create_engine(url_banco, connect_args={"options": opcoes})
    # Leitura: igual à produção (default_transaction_read_only=on).
    leitura = create_engine(
        url_banco, connect_args={"options": opcoes + " -c default_transaction_read_only=on"}
    )
    Base.metadata.drop_all(escrita)
    Base.metadata.create_all(escrita)
    yield escrita, leitura
    Base.metadata.drop_all(escrita)
    escrita.dispose()
    leitura.dispose()


@pytest.fixture()
def banco(engines):
    """Sessão de escrita para popular os dados; limpa as tabelas a cada teste."""
    escrita, _ = engines
    with escrita.begin() as conn:
        conn.execute(text("TRUNCATE deliveries, occurrences RESTART IDENTITY CASCADE"))
    sessao = sessionmaker(bind=escrita, expire_on_commit=False)()
    yield sessao
    sessao.close()


@pytest.fixture()
def client(engines, banco):
    _, leitura = engines
    SessaoLeitura = sessionmaker(bind=leitura, expire_on_commit=False)

    def _get_db():
        db = SessaoLeitura()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _get_db
    yield TestClient(app)
    app.dependency_overrides.clear()


def _entrega(codigo, status, atualizado, criado, entregue=None, frete=None, mercadoria=None):
    return Delivery(
        tracking_code=codigo,
        status=status,
        portal_created_at=criado,
        portal_updated_at=atualizado,
        delivered_at=entregue,
        freight_value=frete,
        merchandise_value=mercadoria,
        raw_payload={},
    )


@pytest.fixture()
def populado(banco):
    """4 entregas com valores conhecidos (ver os comentários de cada uma)."""
    from decimal import Decimal as D

    criado_b = AGORA - timedelta(days=5)
    criado_a = AGORA - timedelta(days=10)
    banco.add_all(
        [
            # Entregue em exatamente 24 h; atualizada há 9 dias (fora de uma janela de 7 dias).
            _entrega("A1", "entregue", AGORA - timedelta(days=9), criado_a,
                     entregue=criado_a + timedelta(hours=24), frete=D("10.10"), mercadoria=D("100.00")),
            # Entregue em exatamente 12 h; atualizada há 4,5 dias.
            _entrega("B1", "entregue", criado_b + timedelta(hours=12), criado_b,
                     entregue=criado_b + timedelta(hours=12), frete=D("20.20"), mercadoria=D("200.50")),
            # Em trânsito, sem valor de mercadoria.
            _entrega("C1", "em_transito", AGORA - timedelta(days=1), AGORA - timedelta(days=2),
                     frete=D("5.05")),
            # Cancelada há muito tempo, sem frete.
            _entrega("D1", "cancelada", AGORA - timedelta(days=60), AGORA - timedelta(days=61),
                     mercadoria=D("50.00")),
        ]
    )
    banco.commit()


# -----------------------------------------------------------------------------
# Banco vazio
# -----------------------------------------------------------------------------
def test_banco_vazio_retorna_200_com_zeros(client):
    r = client.get("/api/dashboard/metrics")
    assert r.status_code == 200
    corpo = r.json()
    assert corpo["total_deliveries"] == 0
    assert corpo["statuses"] == {"items": [], "total": 0}
    assert corpo["freight_value"] == {"count": 0, "sum": 0}
    assert corpo["merchandise_value"] == {"count": 0, "sum": 0}
    assert corpo["delivered_count"] == 0
    assert corpo["delivery_time"] == {
        "sample_size": 0,
        "average_seconds": None,
        "average_hours": None,
    }
    assert corpo["period"]["days"] is None and corpo["period"]["since"] is None


def test_banco_vazio_com_days(client):
    r = client.get("/api/dashboard/metrics?days=30")
    assert r.status_code == 200
    assert r.json()["total_deliveries"] == 0
    assert r.json()["period"]["days"] == 30 and r.json()["period"]["since"] is not None


# -----------------------------------------------------------------------------
# Banco populado
# -----------------------------------------------------------------------------
def test_metricas_sem_filtro(client, populado):
    r = client.get("/api/dashboard/metrics")
    assert r.status_code == 200
    c = r.json()
    assert c["total_deliveries"] == 4
    # Mesma ordem de /api/statuses: contagem desc, depois status asc.
    assert c["statuses"] == {
        "items": [
            {"status": "entregue", "count": 2},
            {"status": "cancelada", "count": 1},
            {"status": "em_transito", "count": 1},
        ],
        "total": 4,
    }
    assert c["freight_value"] == {"count": 3, "sum": 35.35}
    assert c["merchandise_value"] == {"count": 3, "sum": 350.5}
    assert c["delivered_count"] == 2
    # (24 h + 12 h) / 2 = 18 h = 64 800 s
    assert c["delivery_time"] == {"sample_size": 2, "average_seconds": 64800.0, "average_hours": 18.0}


def test_statuses_do_dashboard_iguais_a_rota_statuses(client, populado):
    assert client.get("/api/dashboard/metrics").json()["statuses"] == client.get("/api/statuses").json()


def test_filtro_days_usa_portal_updated_at(client, populado):
    # Janela de 7 dias: só B1 (4,5 d) e C1 (1 d). A1 (9 d) e D1 (60 d) ficam de fora.
    c = client.get("/api/dashboard/metrics?days=7").json()
    assert c["total_deliveries"] == 2
    assert {i["status"] for i in c["statuses"]["items"]} == {"entregue", "em_transito"}
    assert c["freight_value"] == {"count": 2, "sum": 25.25}
    assert c["merchandise_value"] == {"count": 1, "sum": 200.5}
    assert c["delivered_count"] == 1
    assert c["delivery_time"]["average_hours"] == 12.0
    assert c["period"]["days"] == 7


def test_valores_monetarios_sao_numeros(client, populado):
    c = client.get("/api/dashboard/metrics").json()
    for campo in ("freight_value", "merchandise_value"):
        assert isinstance(c[campo]["sum"], (int, float)) and not isinstance(c[campo]["sum"], bool)
        # no máximo 2 casas decimais
        assert round(c[campo]["sum"], 2) == c[campo]["sum"]


# -----------------------------------------------------------------------------
# Validação de days
# -----------------------------------------------------------------------------
@pytest.mark.parametrize("valor", ["0", "-1", "366", "1000", "abc", "1.5"])
def test_days_invalido_retorna_422(client, valor):
    assert client.get(f"/api/dashboard/metrics?days={valor}").status_code == 422


def test_days_fora_do_intervalo_tem_mensagem_clara(client):
    r = client.get("/api/dashboard/metrics?days=366")
    assert "entre 1 e 365" in r.json()["detail"]


@pytest.mark.parametrize("valor", [1, 365])
def test_days_nos_limites_e_valido(client, valor):
    assert client.get(f"/api/dashboard/metrics?days={valor}").status_code == 200


# -----------------------------------------------------------------------------
# Somente leitura e rotas existentes intactas
# -----------------------------------------------------------------------------
@pytest.mark.parametrize("metodo", ["post", "put", "patch", "delete"])
def test_rota_nova_aceita_somente_get(client, metodo):
    assert getattr(client, metodo)("/api/dashboard/metrics").status_code == 405


def test_rotas_existentes_continuam_respondendo(client, populado):
    assert client.get("/api/health").json() == {"status": "ok", "database": "up"}
    assert client.get("/api/sync/status").json()["total_deliveries"] == 4
    assert client.get("/api/statuses").json()["total"] == 4
    lista = client.get("/api/deliveries?status=entregue").json()
    assert lista["total"] == 2 and lista["page"] == 1
    assert client.get("/api/deliveries/b1").status_code == 200  # case-insensitive no código
    assert client.get("/api/deliveries/NAO-EXISTE").status_code == 404
