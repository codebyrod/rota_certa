"""Modelo ORM da tabela `sync_state` (controle da sincronização; linha única id=1)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, Integer, false
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class SyncState(Base):
    __tablename__ = "sync_state"
    # Garante que só exista a linha de id = 1.
    __table_args__ = (CheckConstraint("id = 1", name="ck_sync_state_singleton"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False, default=1)

    # Maior portal_updated_at consolidado com sucesso.
    last_watermark_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Só vira true depois que TODAS as páginas e detalhes da carga inicial foram gravados.
    initial_load_completed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )

    # Atualizado ao final de cada rodada (monitoramento).
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
