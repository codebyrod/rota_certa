"""Hidratação sob demanda: coluna priority_requested_at + índice parcial.

A API marca `priority_requested_at = NOW()` quando um usuário abre uma entrega
ainda sem detalhe (details_synced_at IS NULL). O coletor lê esse sinal, "fura a
fila" e hidrata o código imediatamente (ver collector/sync.py).

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-06
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NOME_INDICE = "ix_deliveries_priority_pending"


def upgrade() -> None:
    op.add_column(
        "deliveries",
        sa.Column("priority_requested_at", sa.DateTime(timezone=True), nullable=True),
    )
    # Índice parcial: só contém os pedidos prioritários ainda não atendidos, então
    # fica minúsculo e o coletor lê o mais antigo (FIFO) em O(1).
    op.create_index(
        NOME_INDICE,
        "deliveries",
        [sa.text("priority_requested_at ASC")],
        postgresql_where=sa.text(
            "details_synced_at IS NULL AND priority_requested_at IS NOT NULL"
        ),
    )


def downgrade() -> None:
    op.drop_index(NOME_INDICE, table_name="deliveries")
    op.drop_column("deliveries", "priority_requested_at")
