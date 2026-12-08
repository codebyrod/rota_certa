"""Schemas Pydantic de saída do dashboard de métricas (GET /api/dashboard/metrics)."""

from datetime import datetime

from pydantic import BaseModel

# Reaproveita o que já existe, sem alterar app/schemas/delivery.py.
from app.schemas.delivery import NumeroDecimal, StatusesOut


class PeriodoOut(BaseModel):
    """Janela móvel aplicada às métricas (baseada em portal_updated_at)."""

    days: int | None  # None = sem filtro de período
    since: datetime | None  # início da janela em UTC; None = sem filtro
    until: datetime  # instante em que a métrica foi calculada (UTC)


class ValorSomaOut(BaseModel):
    """Soma de um campo monetário (NUMERIC no banco, número no JSON)."""

    count: int  # quantas entregas têm o valor preenchido (não nulo)
    sum: NumeroDecimal  # soma exata; 0 quando não há registros


class TempoMedioEntregaOut(BaseModel):
    """Tempo médio entre portal_created_at e delivered_at."""

    sample_size: int  # entregas com delivered_at preenchido que entraram na média
    average_seconds: NumeroDecimal | None  # None quando não há amostra
    average_hours: NumeroDecimal | None  # None quando não há amostra


class DashboardMetricsOut(BaseModel):
    period: PeriodoOut
    total_deliveries: int
    statuses: StatusesOut  # mesmo formato e ordenação de /api/statuses
    freight_value: ValorSomaOut
    merchandise_value: ValorSomaOut
    delivered_count: int  # entregas com delivered_at preenchido
    delivery_time: TempoMedioEntregaOut
