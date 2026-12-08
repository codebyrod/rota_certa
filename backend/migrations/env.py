"""Ambiente de execução do Alembic.

Lê a URL do banco da variável de ambiente DATABASE_URL (a mesma usada pela
API e pelo coletor), garantindo uma única fonte de configuração.
"""

import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine, pool

# Importar os modelos registra as tabelas no metadata (útil para autogenerate).
import app.models  # noqa: F401
from app.core.database import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _obter_url() -> str:
    """Devolve a URL de conexão ou falha com mensagem clara."""
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise RuntimeError("Variável de ambiente DATABASE_URL não definida.")
    return url


def run_migrations_offline() -> None:
    """Modo offline: gera o SQL sem conectar ao banco."""
    context.configure(
        url=_obter_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Modo online: conecta ao banco e aplica as migrations."""
    # Engine criada direto da URL (evita problemas de '%' no configparser).
    engine = create_engine(_obter_url(), poolclass=pool.NullPool)
    with engine.connect() as conexao:
        context.configure(connection=conexao, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
