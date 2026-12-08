"""Estrutura inicial: deliveries, occurrences e sync_state.

Revision ID: 0001
Revises:
Create Date: 2026-12-05
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # -------------------------------------------------------------------------
    # deliveries · uma linha por entrega do portal
    # Datas em TIMESTAMPTZ (gravadas em UTC); valores em NUMERIC (nunca FLOAT).
    # -------------------------------------------------------------------------
    op.create_table(
        "deliveries",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("tracking_code", sa.String(32), nullable=False),  # codigo_rastreio
        sa.Column("invoice_number", sa.String(32), nullable=True),  # nota_fiscal
        sa.Column("order_number", sa.String(32), nullable=True),  # pedido_cliente
        sa.Column("recipient_name", sa.String(255), nullable=True),  # destinatario.nome
        sa.Column("recipient_city", sa.String(120), nullable=True),  # destinatario.cidade
        sa.Column("recipient_state", sa.CHAR(2), nullable=True),  # destinatario.uf
        sa.Column("origin_city", sa.String(120), nullable=True),  # origem.cidade
        sa.Column("origin_state", sa.CHAR(2), nullable=True),  # origem.uf
        sa.Column("weight_kg", sa.Numeric(12, 3), nullable=True),  # peso_kg
        sa.Column("volumes", sa.Integer(), nullable=True),  # volumes
        sa.Column("merchandise_value", sa.Numeric(14, 2), nullable=True),  # valor_mercadoria
        sa.Column("freight_value", sa.Numeric(14, 2), nullable=True),  # valor_frete
        # Valor CRU do portal (entregue, cancelada, devolvida...), sem tradução.
        sa.Column("status", sa.String(50), nullable=False),
        sa.Column("estimated_delivery_date", sa.Date(), nullable=True),  # previsao_entrega
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),  # entregue_em
        sa.Column("portal_created_at", sa.DateTime(timezone=True), nullable=False),  # criado_em
        sa.Column("portal_updated_at", sa.DateTime(timezone=True), nullable=False),  # atualizado_em
        # Valor de portal_updated_at para o qual o detalhe já foi baixado
        # (checkpoint que permite retomar cargas interrompidas).
        sa.Column("details_synced_at", sa.DateTime(timezone=True), nullable=True),
        # JSON completo devolvido pelo portal (inclui canal_venda e campos futuros).
        sa.Column("raw_payload", postgresql.JSONB(), nullable=False),
        # Auditoria interna de coleta.
        sa.Column(
            "first_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "last_synced_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    # Índice único: garante 1 linha por código e atende buscas pelo código.
    op.create_index("ix_deliveries_tracking_code", "deliveries", ["tracking_code"], unique=True)
    op.create_index("ix_deliveries_invoice_number", "deliveries", ["invoice_number"])
    op.create_index("ix_deliveries_recipient_name", "deliveries", ["recipient_name"])
    op.create_index("ix_deliveries_status", "deliveries", ["status"])
    op.create_index("ix_deliveries_portal_updated_at", "deliveries", ["portal_updated_at"])

    # -------------------------------------------------------------------------
    # occurrences · histórico de ocorrências de cada entrega
    # -------------------------------------------------------------------------
    op.create_table(
        "occurrences",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "delivery_id",
            sa.Integer(),
            sa.ForeignKey("deliveries.id", ondelete="CASCADE"),
            nullable=False,
        ),
        # `type` e `location` nunca são NULL (o mapper troca ausente por ""):
        # no PostgreSQL, NULLs são "distintos" em UNIQUE e furariam a idempotência.
        sa.Column("type", sa.String(80), nullable=False, server_default=""),  # tipo
        sa.Column("description", sa.Text(), nullable=True),  # descricao
        sa.Column("location", sa.String(160), nullable=False, server_default=""),  # local
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),  # ocorrido_em
        # O portal não envia id por ocorrência: esta restrição composta é o que
        # torna o reprocessamento idempotente (INSERT ... ON CONFLICT DO NOTHING).
        sa.UniqueConstraint(
            "delivery_id",
            "occurred_at",
            "type",
            "location",
            name="uq_occurrences_delivery_occurred_type_location",
        ),
    )
    op.create_index("ix_occurrences_delivery_id", "occurrences", ["delivery_id"])

    # -------------------------------------------------------------------------
    # sync_state · linha única de controle da sincronização
    # -------------------------------------------------------------------------
    op.create_table(
        "sync_state",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("last_watermark_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "initial_load_completed",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column("last_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("id = 1", name="ck_sync_state_singleton"),
    )
    # Cria a linha única já na migration: base vazia sobe pronta para o coletor.
    op.execute("INSERT INTO sync_state (id, initial_load_completed) VALUES (1, false)")


def downgrade() -> None:
    op.drop_table("sync_state")
    op.drop_index("ix_occurrences_delivery_id", table_name="occurrences")
    op.drop_table("occurrences")
    op.drop_index("ix_deliveries_portal_updated_at", table_name="deliveries")
    op.drop_index("ix_deliveries_status", table_name="deliveries")
    op.drop_index("ix_deliveries_recipient_name", table_name="deliveries")
    op.drop_index("ix_deliveries_invoice_number", table_name="deliveries")
    op.drop_index("ix_deliveries_tracking_code", table_name="deliveries")
    op.drop_table("deliveries")
