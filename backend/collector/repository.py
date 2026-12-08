"""Acesso ao banco pelo coletor: upserts atômicos e controle de watermark.

Todas as funções recebem uma `Session` já aberta; quem controla a transação
(commit/rollback) é o chamador, via `with SessionLocal.begin() as sessao:`.
Assim, cada "unidade de trabalho" (ex.: entrega + ocorrências) é atômica.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import case, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models import Delivery, Occurrence, SyncState

# Colunas sobrescritas quando a entrega muda. Ficam de fora:
#   id, tracking_code (chave), first_seen_at (auditoria), details_synced_at (checkpoint)
#   e priority_requested_at (sinal da API; só o detalhe/indisponível o zera).
COLUNAS_ATUALIZAVEIS = [
    "invoice_number",
    "order_number",
    "recipient_name",
    "recipient_city",
    "recipient_state",
    "origin_city",
    "origin_state",
    "weight_kg",
    "volumes",
    "merchandise_value",
    "freight_value",
    "status",
    "estimated_delivery_date",
    "delivered_at",
    "portal_created_at",
    "portal_updated_at",
    "raw_payload",
]


def _agora() -> datetime:
    return datetime.now(timezone.utc)


# -----------------------------------------------------------------------------
# Estruturas de leitura (snapshots simples, independentes da sessão)
# -----------------------------------------------------------------------------
@dataclass(frozen=True)
class EstadoSync:
    last_watermark_at: datetime | None
    initial_load_completed: bool
    last_run_at: datetime | None


@dataclass(frozen=True)
class EstadoLocal:
    """Situação de uma entrega no banco local (para comparar com o portal)."""

    portal_updated_at: datetime
    details_synced_at: datetime | None
    status: str


# -----------------------------------------------------------------------------
# sync_state
# -----------------------------------------------------------------------------
def _obter_sync_state(sessao: Session) -> SyncState:
    estado = sessao.get(SyncState, 1)
    if estado is None:  # normalmente a migration já criou; isto é só uma rede de segurança
        estado = SyncState(id=1, initial_load_completed=False)
        sessao.add(estado)
        sessao.flush()
    return estado


def ler_sync_state(sessao: Session) -> EstadoSync:
    estado = _obter_sync_state(sessao)
    return EstadoSync(
        last_watermark_at=estado.last_watermark_at,
        initial_load_completed=estado.initial_load_completed,
        last_run_at=estado.last_run_at,
    )


def atualizar_sync_state(sessao: Session, **campos: Any) -> None:
    """Atualiza campos de sync_state (last_watermark_at, initial_load_completed, last_run_at)."""
    estado = _obter_sync_state(sessao)
    for nome, valor in campos.items():
        setattr(estado, nome, valor)


# -----------------------------------------------------------------------------
# Contagens e consultas auxiliares
# -----------------------------------------------------------------------------
def contar_entregas(sessao: Session) -> int:
    return sessao.scalar(select(func.count()).select_from(Delivery)) or 0


def _filtro_pendente_detalhe():
    """Entrega cujo detalhe nunca foi baixado ou ficou defasado em relação à lista."""
    return or_(
        Delivery.details_synced_at.is_(None),
        Delivery.details_synced_at < Delivery.portal_updated_at,
    )


def contar_pendentes(sessao: Session) -> int:
    return sessao.scalar(select(func.count()).select_from(Delivery).where(_filtro_pendente_detalhe())) or 0


def listar_pendentes_detalhe(sessao: Session) -> list[str]:
    """Códigos de rastreio que ainda precisam de GET no detalhe (mais antigos primeiro)."""
    consulta = (
        select(Delivery.tracking_code)
        .where(_filtro_pendente_detalhe())
        .order_by(Delivery.portal_updated_at.asc(), Delivery.id.asc())
    )
    return list(sessao.scalars(consulta))


def esta_pendente_detalhe(sessao: Session, codigo: str) -> bool:
    """True se a entrega existe e ainda precisa do GET de detalhe (usado para pular duplicatas)."""
    return (
        sessao.scalar(
            select(Delivery.id).where(Delivery.tracking_code == codigo, _filtro_pendente_detalhe())
        )
        is not None
    )


def buscar_proximo_prioritario(sessao: Session) -> str | None:
    """Código do pedido prioritário mais antigo (FIFO) ainda sem detalhe, ou None.

    Atendida pelo índice parcial ix_deliveries_priority_pending.
    """
    return sessao.scalar(
        select(Delivery.tracking_code)
        .where(Delivery.priority_requested_at.is_not(None), Delivery.details_synced_at.is_(None))
        .order_by(Delivery.priority_requested_at.asc(), Delivery.id.asc())
        .limit(1)
    )


def limpar_prioridade(sessao: Session, codigo: str) -> None:
    """Descarta o pedido prioritário sem marcar a entrega como hidratada.

    Usado quando o portal recusa o detalhe com erro não transitório: evita que o
    mesmo código trave a fila prioritária; ele volta à fila comum.
    """
    sessao.execute(
        update(Delivery).where(Delivery.tracking_code == codigo).values(priority_requested_at=None)
    )


def buscar_estado_local(sessao: Session, codigos: list[str]) -> dict[str, EstadoLocal]:
    """Situação local das entregas informadas (as inexistentes não aparecem no resultado)."""
    if not codigos:
        return {}
    linhas = sessao.execute(
        select(
            Delivery.tracking_code,
            Delivery.portal_updated_at,
            Delivery.details_synced_at,
            Delivery.status,
        ).where(Delivery.tracking_code.in_(codigos))
    ).all()
    return {
        codigo: EstadoLocal(atualizado, detalhes, status)
        for codigo, atualizado, detalhes, status in linhas
    }


# -----------------------------------------------------------------------------
# Escrita
# -----------------------------------------------------------------------------
def upsert_lista(sessao: Session, entregas: list[dict[str, Any]]) -> int:
    """Upsert em lote dos dados básicos vindos da LISTAGEM.

    * Só sobrescreve uma linha existente quando o portal_updated_at recebido é
      mais novo. Assim, reprocessar uma página não troca o `raw_payload`
      completo (com ocorrências, vindo do detalhe) pelo resumo da lista.
    * `details_synced_at` nunca é tocado aqui: se o portal_updated_at mudou, ele
      fica menor que o novo valor e a entrega volta sozinha para a fila de
      hidratação; entregas novas começam com ele nulo.
    """
    if not entregas:
        return 0

    # O mesmo código duas vezes no lote faria o ON CONFLICT DO UPDATE falhar:
    # mantemos só a versão mais recente de cada um.
    unicas: dict[str, dict[str, Any]] = {}
    for entrega in entregas:
        atual = unicas.get(entrega["tracking_code"])
        if atual is None or entrega["portal_updated_at"] >= atual["portal_updated_at"]:
            unicas[entrega["tracking_code"]] = entrega

    agora = _agora()
    linhas = [{**e, "first_seen_at": agora, "last_synced_at": agora} for e in unicas.values()]

    comando = pg_insert(Delivery).values(linhas)
    mudou = Delivery.portal_updated_at < comando.excluded.portal_updated_at
    conjunto = {
        coluna: case(
            (mudou, comando.excluded[coluna]),
            else_=Delivery.__table__.c[coluna],
        )
        for coluna in COLUNAS_ATUALIZAVEIS
    }
    conjunto["last_synced_at"] = comando.excluded.last_synced_at

    sessao.execute(comando.on_conflict_do_update(index_elements=["tracking_code"], set_=conjunto))
    return len(linhas)


def salvar_detalhe(sessao: Session, entrega: dict[str, Any], ocorrencias: list[dict[str, Any]]) -> int:
    """Grava a entrega COMPLETA e suas ocorrências (chamar dentro de UMA transação).

    * Atualiza `deliveries` por inteiro (inclui o raw_payload completo) e marca
      `details_synced_at = portal_updated_at`.
    * Zera `priority_requested_at` no MESMO comando (mesma transação): o pedido
      prioritário só some se o detalhe foi realmente gravado.
    * Insere as ocorrências com ON CONFLICT DO NOTHING: reprocessar a mesma
      entrega nunca duplica linhas.
    Devolve o id da entrega.
    """
    agora = _agora()
    valores = {
        **entrega,
        "details_synced_at": entrega["portal_updated_at"],
        "priority_requested_at": None,
        "first_seen_at": agora,
        "last_synced_at": agora,
    }
    comando = pg_insert(Delivery).values(**valores)
    conjunto = {c: comando.excluded[c] for c in COLUNAS_ATUALIZAVEIS}
    conjunto["details_synced_at"] = comando.excluded.details_synced_at
    conjunto["priority_requested_at"] = None
    conjunto["last_synced_at"] = comando.excluded.last_synced_at

    delivery_id = sessao.execute(
        comando.on_conflict_do_update(index_elements=["tracking_code"], set_=conjunto).returning(
            Delivery.id
        )
    ).scalar_one()

    if ocorrencias:
        sessao.execute(
            pg_insert(Occurrence)
            .values([{**o, "delivery_id": delivery_id} for o in ocorrencias])
            .on_conflict_do_nothing(index_elements=["delivery_id", "occurred_at", "type", "location"])
        )
    return delivery_id


def marcar_detalhe_indisponivel(sessao: Session, codigo: str) -> None:
    """Dá a entrega por "hidratada" quando o detalhe não pode ser obtido (ex.: 404).

    Sem isso, ela ficaria pendente para sempre e a carga inicial nunca fecharia.
    Também zera `priority_requested_at` (mesma transação), senão a API ficaria
    esperando por um pedido que o coletor já resolveu.
    """
    sessao.execute(
        update(Delivery)
        .where(Delivery.tracking_code == codigo)
        .values(details_synced_at=Delivery.portal_updated_at, priority_requested_at=None)
    )
