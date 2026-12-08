"""Injeção de dependência: sessões do banco usadas pela API."""

from collections.abc import Iterator

from sqlalchemy.orm import Session

from app.core.database import SessionLeitura, SessionLocal


def get_db() -> Iterator[Session]:
    """Entrega uma sessão SOMENTE LEITURA por requisição e a fecha no final.

    A sessão usa a engine configurada com `default_transaction_read_only=on`,
    então até um erro de programação não conseguiria alterar dados por aqui.
    """
    db = SessionLeitura()
    try:
        yield db
    finally:
        db.close()


def get_db_sinal() -> Iterator[Session]:
    """Sessão de ESCRITA restrita ao sinal de prioridade (hidratação sob demanda).

    É a única exceção à regra "API só lê": serve exclusivamente para o
    `UPDATE deliveries SET priority_requested_at = NOW()` feito em
    GET /api/deliveries/{codigo}. A API continua sem falar com o portal; quem
    baixa o detalhe é o coletor. Só abre conexão se a rota realmente a usar.
    """
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
