"""Schemas Pydantic de saída da API (lista, detalhe, status e saúde)."""

from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, PlainSerializer

# O banco guarda NUMERIC (decimal exato). Na resposta JSON enviamos número
# (e não string, que é o padrão do Pydantic para Decimal) para facilitar o
# consumo pelo frontend; os valores têm no máximo 2-3 casas decimais.
NumeroDecimal = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]


# --- Saúde e sincronização ----------------------------------------------------
class HealthOut(BaseModel):
    status: str  # "ok" | "error"
    database: str  # "up" | "down"


class SyncStatusOut(BaseModel):
    initial_load_completed: bool
    last_watermark_at: datetime | None
    last_run_at: datetime | None
    total_deliveries: int


# --- Status das entregas --------------------------------------------------------
class StatusCountOut(BaseModel):
    status: str  # valor cru do portal
    count: int


class StatusesOut(BaseModel):
    items: list[StatusCountOut]
    total: int


# --- Entregas -------------------------------------------------------------------
class DeliveryListItem(BaseModel):
    """Versão resumida usada na listagem paginada."""

    model_config = ConfigDict(from_attributes=True)

    tracking_code: str
    invoice_number: str | None = None
    order_number: str | None = None
    recipient_name: str | None = None
    recipient_city: str | None = None
    recipient_state: str | None = None
    origin_city: str | None = None
    origin_state: str | None = None
    status: str
    estimated_delivery_date: date | None = None
    delivered_at: datetime | None = None
    portal_updated_at: datetime


class DeliveryListOut(BaseModel):
    """Envelope paginado."""

    items: list[DeliveryListItem]
    total: int
    page: int
    page_size: int
    total_pages: int


class OccurrenceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    type: str
    description: str | None = None
    location: str
    occurred_at: datetime


class DeliveryDetailOut(DeliveryListItem):
    """Todos os campos da tabela `deliveries` + ocorrências (mais recente primeiro)."""

    id: int
    weight_kg: NumeroDecimal | None = None
    volumes: int | None = None
    merchandise_value: NumeroDecimal | None = None
    freight_value: NumeroDecimal | None = None
    portal_created_at: datetime
    details_synced_at: datetime | None = None
    raw_payload: dict[str, Any]
    first_seen_at: datetime
    last_synced_at: datetime
    occurrences: list[OccurrenceOut]
