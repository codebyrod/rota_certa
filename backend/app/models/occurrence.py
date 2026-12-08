"""Modelo ORM da tabela `occurrences` (histórico de ocorrências de cada entrega)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class Occurrence(Base):
    __tablename__ = "occurrences"

    # Idempotência: o portal não envia um id por ocorrência, então a identidade
    # natural é (entrega, instante, tipo, local). Ao reprocessar uma entrega, o
    # coletor faz INSERT ... ON CONFLICT DO NOTHING sobre esta restrição.
    __table_args__ = (
        UniqueConstraint(
            "delivery_id",
            "occurred_at",
            "type",
            "location",
            name="uq_occurrences_delivery_occurred_type_location",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    delivery_id: Mapped[int] = mapped_column(
        ForeignKey("deliveries.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # `type` e `location` são sempre preenchidos (vazio quando ausentes no
    # portal): NULLs são "distintos" em UNIQUE no PostgreSQL e quebrariam a
    # idempotência acima.
    type: Mapped[str] = mapped_column(String(80), nullable=False, server_default="")
    description: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str] = mapped_column(String(160), nullable=False, server_default="")
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    delivery: Mapped["Delivery"] = relationship(back_populates="occurrences")  # noqa: F821
