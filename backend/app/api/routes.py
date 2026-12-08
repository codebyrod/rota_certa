"""Endpoints GET.

A API é uma camada de consulta sobre o PostgreSQL: quem escreve os dados e
quem fala com o portal é o coletor. Única escrita da API: o sinal
`priority_requested_at` em GET /api/deliveries/{codigo} (hidratação sob demanda).
Todas as rotas ficam sob o prefixo /api (definido em app/main.py).
"""

import logging
import math
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse
from sqlalchemy import Numeric, cast, extract, func, or_, select, text, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, defer, selectinload

from app.api.deps import get_db, get_db_sinal
from app.core.config import get_settings
from app.models import Delivery, SyncState
from app.schemas.dashboard import (
    DashboardMetricsOut,
    PeriodoOut,
    TempoMedioEntregaOut,
    ValorSomaOut,
)
from app.schemas.delivery import (
    DeliveryDetailOut,
    DeliveryListItem,
    DeliveryListOut,
    HealthOut,
    StatusCountOut,
    StatusesOut,
    SyncStatusOut,
)

router = APIRouter()
logger = logging.getLogger("app.api")


def _escapar_like(termo: str) -> str:
    """Escapa %, _ e \\ para que a busca trate esses caracteres literalmente."""
    return termo.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# -----------------------------------------------------------------------------
# GET /api/health
# -----------------------------------------------------------------------------
@router.get("/health", response_model=HealthOut, responses={503: {"model": HealthOut}})
def health(db: Session = Depends(get_db)):
    """Verifica se a aplicação está de pé e se o banco responde (SELECT 1)."""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return JSONResponse(status_code=503, content={"status": "error", "database": "down"})
    return HealthOut(status="ok", database="up")


# -----------------------------------------------------------------------------
# GET /api/sync/status
# -----------------------------------------------------------------------------
@router.get("/sync/status", response_model=SyncStatusOut)
def sync_status(db: Session = Depends(get_db)):
    """Estado da sincronização (tabela sync_state) + total de entregas no banco."""
    estado = db.get(SyncState, 1)
    total = db.scalar(select(func.count()).select_from(Delivery)) or 0
    return SyncStatusOut(
        initial_load_completed=estado.initial_load_completed if estado else False,
        last_watermark_at=estado.last_watermark_at if estado else None,
        last_run_at=estado.last_run_at if estado else None,
        total_deliveries=total,
    )


# -----------------------------------------------------------------------------
# GET /api/statuses
# -----------------------------------------------------------------------------
@router.get("/statuses", response_model=StatusesOut)
def statuses(db: Session = Depends(get_db)):
    """Contagem de entregas por status (valor cru do portal)."""
    quantidade = func.count()
    linhas = db.execute(
        select(Delivery.status, quantidade)
        .group_by(Delivery.status)
        .order_by(quantidade.desc(), Delivery.status)
    ).all()
    itens = [StatusCountOut(status=status, count=qtd) for status, qtd in linhas]
    return StatusesOut(items=itens, total=sum(item.count for item in itens))


# -----------------------------------------------------------------------------
# GET /api/deliveries
# -----------------------------------------------------------------------------
@router.get("/deliveries", response_model=DeliveryListOut)
def listar_entregas(
    status_filtro: str | None = Query(
        default=None,
        alias="status",
        description=(
            "Filtra por igualdade exata no status. Aceita vários valores separados "
            "por vírgula (ex.: devolvida,cancelada)."
        ),
    ),
    q: str | None = Query(
        default=None,
        description="Busca (sem diferenciar maiúsculas) em código de rastreio, NF ou destinatário.",
    ),
    page: int = Query(default=1, ge=1),
    # Teto rígido de 100 itens por página para proteger a API.
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """Listagem paginada, com filtro por status e busca textual."""
    filtros = []
    valores = [s.strip() for s in (status_filtro or "").split(",") if s.strip()]
    if len(valores) == 1:
        filtros.append(Delivery.status == valores[0])
    elif valores:
        filtros.append(Delivery.status.in_(valores))
    if q and q.strip():
        padrao = f"%{_escapar_like(q.strip())}%"
        filtros.append(
            or_(
                Delivery.tracking_code.ilike(padrao, escape="\\"),
                Delivery.invoice_number.ilike(padrao, escape="\\"),
                Delivery.recipient_name.ilike(padrao, escape="\\"),
            )
        )

    total = db.scalar(select(func.count()).select_from(Delivery).where(*filtros)) or 0

    consulta = (
        select(Delivery)
        .where(*filtros)
        # raw_payload é pesado e não faz parte do resumo da lista.
        .options(defer(Delivery.raw_payload))
        # Ordem determinística: o desempate por tracking_code impede que
        # registros com o mesmo timestamp troquem de posição entre páginas.
        .order_by(Delivery.portal_updated_at.desc(), Delivery.tracking_code.asc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    entregas = db.scalars(consulta).all()

    return DeliveryListOut(
        items=[DeliveryListItem.model_validate(e) for e in entregas],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=math.ceil(total / page_size) if total else 0,
    )


# -----------------------------------------------------------------------------
# GET /api/deliveries/{tracking_code}  ·  hidratação sob demanda
# -----------------------------------------------------------------------------
def _carregar_entrega(db: Session, codigo: str) -> Delivery | None:
    """Carrega a entrega com ocorrências, ignorando o cache da Identity Map."""
    return db.scalar(
        select(Delivery)
        .where(Delivery.tracking_code == codigo)
        .options(selectinload(Delivery.occurrences))  # já ordenadas no relationship
        .execution_options(populate_existing=True)
    )


def _sinalizar_prioridade(db_sinal: Session, codigo: str) -> None:
    """Pede ao coletor que hidrate `codigo` agora (UPDATE atômico + commit).

    O filtro `priority_requested_at IS NULL` preserva o instante do primeiro
    pedido: vários usuários na mesma entrega não "furam a fila" uns dos outros (FIFO).
    """
    db_sinal.execute(
        update(Delivery)
        .where(
            Delivery.tracking_code == codigo,
            Delivery.details_synced_at.is_(None),
            Delivery.priority_requested_at.is_(None),
        )
        .values(priority_requested_at=func.now())
    )
    db_sinal.commit()


def _aguardar_detalhe(db: Session, codigo: str, timeout: float, intervalo: float) -> Delivery | None:
    """Short-polling: espera o coletor preencher details_synced_at.

    Devolve a entrega recarregada do banco (com ocorrências) ou None se o prazo
    esgotou antes de o coletor concluir.
    """
    limite = time.monotonic() + timeout
    while True:
        restante = limite - time.monotonic()
        if restante <= 0:
            return None
        time.sleep(min(intervalo, restante))
        db.expire_all()  # descarta o estado em cache da sessão
        db.rollback()  # encerra a transação de leitura: a próxima consulta vê o que o coletor commitou
        sincronizado = db.scalar(
            select(Delivery.details_synced_at).where(Delivery.tracking_code == codigo)
        )
        if sincronizado is not None:
            return _carregar_entrega(db, codigo)


@router.get("/deliveries/{tracking_code}", response_model=DeliveryDetailOut)
def detalhar_entrega(
    tracking_code: str,
    db: Session = Depends(get_db),
    db_sinal: Session = Depends(get_db_sinal),
):
    """Detalhe completo da entrega, com ocorrências da mais recente para a mais antiga.

    * Cache hit  (details_synced_at preenchido): responde direto do banco.
    * Cache miss (details_synced_at nulo): sinaliza prioridade ao coletor e espera
      (short-polling) até `DETAIL_WAIT_TIMEOUT_SECONDS`. Se o portal não responder
      a tempo, devolve 200 com os dados básicos e `occurrences: []`; o front segue
      atualizando e a linha do tempo aparece quando o coletor terminar.
    """
    codigo = tracking_code.strip().upper()  # os códigos são armazenados em maiúsculas
    entrega = _carregar_entrega(db, codigo)
    if entrega is None:
        raise HTTPException(status_code=404, detail="Entrega não encontrada")

    if entrega.details_synced_at is None:
        settings = get_settings()
        try:
            _sinalizar_prioridade(db_sinal, codigo)
        except SQLAlchemyError:
            # Sem o sinal não há o que esperar: responde com o que já existe.
            logger.exception("Falha ao sinalizar prioridade de %s", codigo)
            db_sinal.rollback()
        else:
            hidratada = _aguardar_detalhe(
                db,
                codigo,
                timeout=settings.detail_wait_timeout_seconds,
                intervalo=settings.detail_wait_poll_interval_ms / 1000,
            )
            # Mesmo no timeout, relê uma última vez: o coletor pode ter terminado agora.
            entrega = hidratada or _carregar_entrega(db, codigo) or entrega

    saida = DeliveryDetailOut.model_validate(entrega)
    if entrega.details_synced_at is None:
        # Fallback gracioso: dados básicos, sem histórico (ainda em sincronização).
        saida = saida.model_copy(update={"occurrences": []})
    return saida


# -----------------------------------------------------------------------------
# GET /api/dashboard/metrics
# -----------------------------------------------------------------------------
@router.get("/dashboard/metrics", response_model=DashboardMetricsOut)
def dashboard_metrics(
    days: int | None = Query(
        default=None,
        description=(
            "Janela móvel em dias (1 a 365), baseada em portal_updated_at. "
            "Sem o parâmetro, considera todas as entregas."
        ),
        # Os limites são validados na função (para devolver 422 em português);
        # aqui só alimentam a documentação OpenAPI.
        json_schema_extra={"minimum": 1, "maximum": 365},
    ),
    db: Session = Depends(get_db),
):
    """Métricas agregadas do dashboard, calculadas por uma única query no PostgreSQL.

    Uma consulta com GROUP BY status devolve, por status: contagem, soma/contagem de
    frete e de valor de mercadoria, entregas com delivered_at e a soma (em segundos) do
    tempo entre portal_created_at e delivered_at. Os totais gerais são somados em Python
    a partir dessas poucas linhas (uma por status), o que garante um retrato consistente
    e evita carregar entregas na memória.
    """
    if days is not None and not 1 <= days <= 365:
        raise HTTPException(
            status_code=422,
            detail="O parâmetro 'days' deve ser um número inteiro entre 1 e 365.",
        )

    agora = datetime.now(timezone.utc)
    desde = agora - timedelta(days=days) if days is not None else None

    filtros = []
    if desde is not None:
        filtros.append(Delivery.portal_updated_at >= desde)  # coluna indexada

    quantidade = func.count()
    # Segundos entre criação e entrega. Cast para NUMERIC mantém a soma exata.
    segundos = cast(extract("epoch", Delivery.delivered_at - Delivery.portal_created_at), Numeric)
    linhas = db.execute(
        select(
            Delivery.status,
            quantidade,
            func.count(Delivery.freight_value),
            func.coalesce(func.sum(Delivery.freight_value), 0),
            func.count(Delivery.merchandise_value),
            func.coalesce(func.sum(Delivery.merchandise_value), 0),
            func.count(Delivery.delivered_at),
            func.coalesce(func.sum(segundos), 0),
        )
        .where(*filtros)
        .group_by(Delivery.status)
        .order_by(quantidade.desc(), Delivery.status)  # mesma ordem de /api/statuses
    ).all()

    itens = [StatusCountOut(status=r[0], count=r[1]) for r in linhas]
    total = sum(item.count for item in itens)
    qtd_frete = sum(r[2] for r in linhas)
    soma_frete = sum((r[3] for r in linhas), Decimal(0))
    qtd_mercadoria = sum(r[4] for r in linhas)
    soma_mercadoria = sum((r[5] for r in linhas), Decimal(0))
    entregues = sum(r[6] for r in linhas)
    soma_segundos = sum((r[7] for r in linhas), Decimal(0))

    media_segundos = media_horas = None
    if entregues:
        media_segundos = (soma_segundos / entregues).quantize(Decimal("0.01"))
        media_horas = (soma_segundos / entregues / 3600).quantize(Decimal("0.01"))

    return DashboardMetricsOut(
        period=PeriodoOut(days=days, since=desde, until=agora),
        total_deliveries=total,
        statuses=StatusesOut(items=itens, total=total),
        freight_value=ValorSomaOut(count=qtd_frete, sum=soma_frete),
        merchandise_value=ValorSomaOut(count=qtd_mercadoria, sum=soma_mercadoria),
        delivered_count=entregues,
        delivery_time=TempoMedioEntregaOut(
            sample_size=entregues,
            average_seconds=media_segundos,
            average_hours=media_horas,
        ),
    )
