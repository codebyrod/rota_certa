"""Engine SQLAlchemy, fábricas de sessão e Base declarativa.

Há dois pares engine/sessão:

* `SessionLocal`   -> leitura e escrita (coletor e migrations; na API, só o sinal
  `priority_requested_at` de GET /api/deliveries/{codigo}, via deps.get_db_sinal).
* `SessionLeitura` -> somente leitura (usado pela API). O próprio PostgreSQL
  recusa qualquer INSERT/UPDATE/DELETE nessas conexões, garantindo que a API
  seja, de fato, uma camada estritamente de leitura.

As engines são "preguiçosas": só abrem conexão no primeiro uso, então importar
este módulo é barato mesmo em processos que usam apenas um dos lados.
"""

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    """Base declarativa de todos os modelos ORM."""


def _criar_engine(somente_leitura: bool = False) -> Engine:
    # `options` é repassado ao libpq: fixa o fuso da sessão em UTC (todas as
    # datas saem em UTC) e, se pedido, torna as transações somente leitura.
    opcoes = "-c timezone=UTC"
    if somente_leitura:
        opcoes += " -c default_transaction_read_only=on"
    return create_engine(
        get_settings().database_url,
        pool_pre_ping=True,  # descarta conexões quebradas (ex.: banco reiniciado)
        connect_args={"options": opcoes},
    )


# Escrita (coletor). expire_on_commit=False mantém os objetos utilizáveis após o commit.
engine = _criar_engine()
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)

# Leitura (API).
engine_leitura = _criar_engine(somente_leitura=True)
SessionLeitura = sessionmaker(bind=engine_leitura, expire_on_commit=False, autoflush=False)
