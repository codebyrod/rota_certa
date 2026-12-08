"""Testes da hidratação sob demanda (Lazy Hydration + Priority Preemption).

Reaproveita a infraestrutura de banco de test_dashboard.py (PostgreSQL real via
TEST_DATABASE_URL ou testcontainers; sem nenhum dos dois os testes são pulados).

Cobre:
  (a) cache hit imediato em GET /api/deliveries/{codigo};
  (b) sinalização de priority_requested_at + resposta após details_synced_at;
  (c) fallback gracioso (200 + occurrences vazio) no timeout;
  (d) seleção FIFO em buscar_proximo_prioritario, limpeza do sinal e preempção
      no Sincronizador (sem nenhuma chamada HTTP real ao portal).

Como rodar (a partir de backend/):  pytest -v
"""

import threading
import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

import app.api.routes as routes
from app.api.deps import get_db, get_db_sinal
from app.main import app
from app.models import Delivery, Occurrence
from collector import repository as repo
from collector import sync as sync_mod
from collector.portal_client import PortalHTTPError
from collector.sync import Sincronizador

# Fixtures de banco definidas em test_dashboard.py (o pytest as resolve por nome).
from tests.test_dashboard import banco, engines, url_banco  # noqa: F401

T0 = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)


# -----------------------------------------------------------------------------
# Infraestrutura
# -----------------------------------------------------------------------------
def _config(monkeypatch, timeout: float, intervalo_ms: int = 20) -> None:
    """Troca a configuração lida pela rota (get_settings é cacheado no processo)."""
    monkeypatch.setattr(
        routes,
        "get_settings",
        lambda: SimpleNamespace(
            detail_wait_timeout_seconds=timeout, detail_wait_poll_interval_ms=intervalo_ms
        ),
    )


@pytest.fixture()
def client(engines, banco):  # noqa: F811
    """TestClient com sessão de leitura (somente leitura, como em produção) e sessão do sinal."""
    escrita, leitura = engines
    SessaoLeitura = sessionmaker(bind=leitura, expire_on_commit=False)
    SessaoSinal = sessionmaker(bind=escrita, expire_on_commit=False)

    def _get_db():
        db = SessaoLeitura()
        try:
            yield db
        finally:
            db.close()

    def _get_db_sinal():
        db = SessaoSinal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_db_sinal] = _get_db_sinal
    yield TestClient(app)
    app.dependency_overrides.clear()


def _entrega(codigo: str, *, sincronizada: bool, prioridade: datetime | None = None, **extra):
    return Delivery(
        tracking_code=codigo,
        status="em_transito",
        portal_created_at=T0,
        portal_updated_at=T0,
        details_synced_at=T0 if sincronizada else None,
        priority_requested_at=prioridade,
        raw_payload={},
        **extra,
    )


def _estado(engines, codigo: str):
    escrita, _ = engines
    with sessionmaker(bind=escrita)() as s:
        return s.execute(
            select(Delivery.details_synced_at, Delivery.priority_requested_at).where(
                Delivery.tracking_code == codigo
            )
        ).one()


def _hidratar_como_coletor(engines, codigo: str) -> None:
    """Imitação do coletor: grava ocorrência, details_synced_at e limpa o sinal (1 transação)."""
    escrita, _ = engines
    with sessionmaker(bind=escrita).begin() as s:
        entrega = s.scalar(select(Delivery).where(Delivery.tracking_code == codigo))
        s.add(
            Occurrence(
                delivery_id=entrega.id,
                type="entregue",
                description="Entrega realizada",
                location="São Paulo",
                occurred_at=T0,
            )
        )
        entrega.details_synced_at = entrega.portal_updated_at
        entrega.priority_requested_at = None


# -----------------------------------------------------------------------------
# (a) Cache hit
# -----------------------------------------------------------------------------
def test_cache_hit_responde_na_hora_sem_sinalizar(client, banco, engines, monkeypatch):
    _config(monkeypatch, timeout=5)
    entrega = _entrega("RC1", sincronizada=True)
    banco.add(entrega)
    banco.flush()
    banco.add(
        Occurrence(
            delivery_id=entrega.id, type="postado", description="Postado", location="SP", occurred_at=T0
        )
    )
    banco.commit()

    inicio = time.monotonic()
    resposta = client.get("/api/deliveries/rc1")  # minúsculas: a rota normaliza
    duracao = time.monotonic() - inicio

    assert resposta.status_code == 200
    corpo = resposta.json()
    assert corpo["tracking_code"] == "RC1"
    assert corpo["details_synced_at"] is not None
    assert [o["type"] for o in corpo["occurrences"]] == ["postado"]
    assert duracao < 2  # nada de espera
    assert _estado(engines, "RC1").priority_requested_at is None  # nenhum sinal enviado


def test_entrega_inexistente_continua_404_e_nao_sinaliza(client, monkeypatch):
    _config(monkeypatch, timeout=5)
    assert client.get("/api/deliveries/NAOEXISTE").status_code == 404


# -----------------------------------------------------------------------------
# (b) Sinalização + resposta após o coletor preencher details_synced_at
# -----------------------------------------------------------------------------
def test_sinaliza_prioridade_e_devolve_dados_completos_apos_hidratacao(
    client, banco, engines, monkeypatch
):
    _config(monkeypatch, timeout=8, intervalo_ms=20)
    banco.add(_entrega("RC2", sincronizada=False))
    banco.commit()

    sinal_visto = threading.Event()

    def coletor_simulado():
        # Espera a API pedir prioridade e só então "baixa o detalhe do portal".
        for _ in range(400):
            if _estado(engines, "RC2").priority_requested_at is not None:
                sinal_visto.set()
                time.sleep(0.3)
                _hidratar_como_coletor(engines, "RC2")
                return
            time.sleep(0.02)

    fio = threading.Thread(target=coletor_simulado)
    fio.start()
    inicio = time.monotonic()
    resposta = client.get("/api/deliveries/RC2")
    duracao = time.monotonic() - inicio
    fio.join()

    assert sinal_visto.is_set(), "a API deveria ter gravado priority_requested_at"
    assert resposta.status_code == 200
    corpo = resposta.json()
    assert corpo["details_synced_at"] is not None
    assert [o["type"] for o in corpo["occurrences"]] == ["entregue"]
    assert 0.25 < duracao < 7  # esperou o coletor, mas não até o timeout
    assert _estado(engines, "RC2").priority_requested_at is None  # coletor limpou o sinal


def test_segundo_pedido_nao_muda_a_posicao_na_fila(client, banco, engines, monkeypatch):
    """O UPDATE só vale com priority_requested_at NULL: preserva o instante do 1º pedido (FIFO)."""
    _config(monkeypatch, timeout=0.1)
    primeiro_pedido = T0 - timedelta(minutes=5)
    banco.add(_entrega("RC3", sincronizada=False, prioridade=primeiro_pedido))
    banco.commit()

    assert client.get("/api/deliveries/RC3").status_code == 200
    assert _estado(engines, "RC3").priority_requested_at == primeiro_pedido


# -----------------------------------------------------------------------------
# (c) Fallback gracioso no timeout
# -----------------------------------------------------------------------------
def test_timeout_devolve_200_com_dados_basicos_e_occurrences_vazio(
    client, banco, engines, monkeypatch
):
    _config(monkeypatch, timeout=0.4, intervalo_ms=20)
    banco.add(_entrega("RC4", sincronizada=False, recipient_name="Maria"))
    banco.commit()

    inicio = time.monotonic()
    resposta = client.get("/api/deliveries/RC4")
    duracao = time.monotonic() - inicio

    assert resposta.status_code == 200  # nunca 500 por timeout
    corpo = resposta.json()
    assert corpo["recipient_name"] == "Maria"  # dados básicos já salvos
    assert corpo["details_synced_at"] is None
    assert corpo["occurrences"] == []
    assert duracao >= 0.4
    # O pedido continua na fila para o coletor atender quando o portal voltar.
    assert _estado(engines, "RC4").priority_requested_at is not None


def test_falha_ao_sinalizar_tambem_nao_gera_500(client, banco, monkeypatch):
    from sqlalchemy.exc import OperationalError

    _config(monkeypatch, timeout=5)
    banco.add(_entrega("RC5", sincronizada=False))
    banco.commit()

    def _quebrar(*_a, **_k):
        raise OperationalError("UPDATE", {}, Exception("banco indisponível"))

    monkeypatch.setattr(routes, "_sinalizar_prioridade", _quebrar)
    resposta = client.get("/api/deliveries/RC5")
    assert resposta.status_code == 200
    assert resposta.json()["occurrences"] == []


# -----------------------------------------------------------------------------
# (d) Repositório do coletor
# -----------------------------------------------------------------------------
def test_buscar_proximo_prioritario_respeita_fifo(banco):
    assert repo.buscar_proximo_prioritario(banco) is None  # nada pendente

    banco.add_all(
        [
            _entrega("NOVO", sincronizada=False, prioridade=T0 + timedelta(minutes=3)),
            _entrega("ANTIGO", sincronizada=False, prioridade=T0 + timedelta(minutes=1)),
            _entrega("MEIO", sincronizada=False, prioridade=T0 + timedelta(minutes=2)),
            # Não entram: já hidratada (mesmo com sinal antigo) e sem pedido prioritário.
            _entrega("HIDRATADA", sincronizada=True, prioridade=T0 - timedelta(hours=1)),
            _entrega("COMUM", sincronizada=False, prioridade=None),
        ]
    )
    banco.commit()

    atendidos = []
    while (codigo := repo.buscar_proximo_prioritario(banco)) is not None:
        atendidos.append(codigo)
        repo.limpar_prioridade(banco, codigo)
        banco.commit()

    assert atendidos == ["ANTIGO", "MEIO", "NOVO"]


def _detalhe_portal(codigo: str, atualizado: str = "2026-12-01T09:00:00-03:00") -> dict:
    return {
        "codigo_rastreio": codigo,
        "status": "em_transito",
        "criado_em": "2026-11-30T09:00:00-03:00",
        "atualizado_em": atualizado,
        "destinatario": {"nome": "Fulano", "cidade": "Santos", "uf": "SP"},
        "ocorrencias": [
            {"ocorrido_em": "2026-12-01T08:00:00-03:00", "tipo": "saida", "local": "CD SP"}
        ],
    }


def test_salvar_detalhe_limpa_prioridade_na_mesma_transacao(banco):
    banco.add(_entrega("RC6", sincronizada=False, prioridade=T0))
    banco.commit()

    from collector.mapper import mapear_entrega, mapear_ocorrencias

    payload = _detalhe_portal("RC6")
    repo.salvar_detalhe(banco, mapear_entrega(payload), mapear_ocorrencias(payload))
    banco.commit()

    banco.expire_all()
    entrega = banco.scalar(select(Delivery).where(Delivery.tracking_code == "RC6"))
    assert entrega.details_synced_at is not None
    assert entrega.priority_requested_at is None


def test_marcar_detalhe_indisponivel_limpa_prioridade(banco):
    banco.add(_entrega("RC7", sincronizada=False, prioridade=T0))
    banco.commit()

    repo.marcar_detalhe_indisponivel(banco, "RC7")
    banco.commit()

    banco.expire_all()
    entrega = banco.scalar(select(Delivery).where(Delivery.tracking_code == "RC7"))
    assert entrega.details_synced_at == entrega.portal_updated_at
    assert entrega.priority_requested_at is None


# -----------------------------------------------------------------------------
# (d) Preempção no Sincronizador (portal simulado: nenhuma chamada HTTP real)
# -----------------------------------------------------------------------------
class PortalFalso:
    """Substitui o PortalClient: registra a ordem das chamadas a obter_entrega."""

    def __init__(self, recusar: set[str] | None = None):
        self.chamadas: list[str] = []
        self.recusar = recusar or set()

    def obter_entrega(self, codigo: str) -> dict:
        self.chamadas.append(codigo)
        if codigo in self.recusar:
            raise PortalHTTPError(403, f"GET {codigo} -> HTTP 403")
        return _detalhe_portal(codigo)


@pytest.fixture()
def sincronizador(engines, banco, monkeypatch):  # noqa: F811
    """Sincronizador ligado ao banco de teste, com o portal trocado por um falso."""
    escrita, _ = engines
    monkeypatch.setattr(
        sync_mod, "SessionLocal", sessionmaker(bind=escrita, expire_on_commit=False, autoflush=False)
    )

    def _criar(portal: PortalFalso) -> Sincronizador:
        return Sincronizador(portal, SimpleNamespace(sync_interval_seconds=15, page_size=100))

    return _criar


def test_fila_prioritaria_atende_em_ordem_fifo_ate_esvaziar(banco, sincronizador):
    banco.add_all(
        [
            _entrega("B", sincronizada=False, prioridade=T0 + timedelta(seconds=2)),
            _entrega("A", sincronizada=False, prioridade=T0 + timedelta(seconds=1)),
            _entrega("C", sincronizada=False),  # fila comum: não deve ser tocada
        ]
    )
    banco.commit()

    portal = PortalFalso()
    sincronizador(portal)._processar_fila_prioritaria()

    assert portal.chamadas == ["A", "B"]
    banco.expire_all()
    estados = {
        e.tracking_code: (e.details_synced_at is not None, e.priority_requested_at)
        for e in banco.scalars(select(Delivery))
    }
    assert estados == {"A": (True, None), "B": (True, None), "C": (False, None)}


def test_hidratar_pendentes_ignora_codigo_ja_hidratado_por_prioridade(banco, sincronizador):
    """A fila comum alcança um código já atendido por prioridade: sem nova chamada, sem duplicar."""
    banco.add_all(
        [
            _entrega("P1", sincronizada=False),
            _entrega("P2", sincronizada=False, prioridade=T0),  # pedido urgente
            _entrega("P3", sincronizada=False),
        ]
    )
    banco.commit()

    portal = PortalFalso()
    sincronizador(portal)._hidratar_pendentes()

    # P2 passa na frente (preempção) e depois NÃO é rebaixado de novo pela fila comum.
    assert portal.chamadas[0] == "P2"
    assert sorted(portal.chamadas) == ["P1", "P2", "P3"]
    assert portal.chamadas.count("P2") == 1

    banco.expire_all()
    assert all(e.details_synced_at is not None for e in banco.scalars(select(Delivery)))
    total_ocorrencias = banco.scalar(select(func.count()).select_from(Occurrence))
    assert total_ocorrencias == 3  # 1 por entrega, nenhuma duplicada


def test_erro_http_nao_transitorio_descarta_so_a_prioridade(banco, sincronizador):
    banco.add_all(
        [
            _entrega("RUIM", sincronizada=False, prioridade=T0),
            _entrega("BOM", sincronizada=False, prioridade=T0 + timedelta(seconds=1)),
        ]
    )
    banco.commit()

    portal = PortalFalso(recusar={"RUIM"})
    sincronizador(portal)._processar_fila_prioritaria()  # termina, não trava no código ruim

    assert portal.chamadas == ["RUIM", "BOM"]
    banco.expire_all()
    ruim = banco.scalar(select(Delivery).where(Delivery.tracking_code == "RUIM"))
    bom = banco.scalar(select(Delivery).where(Delivery.tracking_code == "BOM"))
    assert ruim.priority_requested_at is None and ruim.details_synced_at is None  # volta à fila comum
    assert bom.details_synced_at is not None
