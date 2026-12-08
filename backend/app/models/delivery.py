"""Modelo ORM da tabela `deliveries` (uma linha por entrega do portal)."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any

from sqlalchemy import CHAR, Date, DateTime, Index, Integer, Numeric, String, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:  # evita import circular em tempo de execução
    from app.models.occurrence import Occurrence


class Delivery(Base):
    __tablename__ = "deliveries"
    __table_args__ = (
        # Espelha a migration 0002: só indexa pedidos prioritários ainda não atendidos.
        Index(
            "ix_deliveries_priority_pending",
            "priority_requested_at",
            postgresql_where=text("details_synced_at IS NULL AND priority_requested_at IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Identificadores (codigo_rastreio, nota_fiscal, pedido_cliente).
    tracking_code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    invoice_number: Mapped[str | None] = mapped_column(String(32), index=True)
    order_number: Mapped[str | None] = mapped_column(String(32))

    # Destinatário e origem.
    recipient_name: Mapped[str | None] = mapped_column(String(255), index=True)
    recipient_city: Mapped[str | None] = mapped_column(String(120))
    recipient_state: Mapped[str | None] = mapped_column(CHAR(2))
    origin_city: Mapped[str | None] = mapped_column(String(120))
    origin_state: Mapped[str | None] = mapped_column(CHAR(2))

    # Pesos e valores: NUMERIC (decimal exato), nunca FLOAT.
    weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(12, 3))
    volumes: Mapped[int | None] = mapped_column(Integer)
    merchandise_value: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    freight_value: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))

    # Status CRU do portal (entregue, cancelada, devolvida...), sem tradução.
    status: Mapped[str] = mapped_column(String(50), nullable=False, index=True)

    estimated_delivery_date: Mapped[date | None] = mapped_column(Date)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Datas do portal (convertidas de -03:00 para UTC antes de gravar).
    portal_created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    portal_updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )

    # Checkpoint da hidratação: guarda o portal_updated_at para o qual o
    # endpoint de detalhe já foi baixado. NULL = detalhe ainda não baixado.
    details_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Hidratação sob demanda: a API grava NOW() aqui quando alguém abre uma entrega
    # sem detalhe; o coletor atende os pedidos em ordem FIFO e volta o campo a NULL.
    priority_requested_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, default=None
    )

    # JSON completo do portal (preserva canal_venda e campos futuros).
    raw_payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)

    # Auditoria interna da coleta.
    first_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    last_synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    # Ocorrências já ordenadas da mais recente para a mais antiga.
    occurrences: Mapped[list[Occurrence]] = relationship(
        back_populates="delivery",
        cascade="all, delete-orphan",
        passive_deletes=True,  # a exclusão em cascata fica a cargo do PostgreSQL
        order_by="[Occurrence.occurred_at.desc(), Occurrence.id.desc()]",
    )
