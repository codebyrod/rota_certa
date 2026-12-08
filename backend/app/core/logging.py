"""Formatação limpa e legível dos logs de console.

Os logs do coletor foram pensados para uma demonstração ao vivo: curtos, com
prefixo de categoria ([AUTH], [SYNC], [WARN]...) e hora no início da linha.
"""

import logging
import sys


def configurar_logging(nivel: str = "INFO") -> None:
    """Configura o logging raiz para escrever em stdout, no formato `HH:MM:SS mensagem`."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s %(message)s", datefmt="%H:%M:%S"))

    raiz = logging.getLogger()
    raiz.handlers.clear()  # evita linhas duplicadas se for chamado duas vezes
    raiz.addHandler(handler)
    raiz.setLevel(nivel.upper())

    # Bibliotecas ruidosas: uma linha por requisição HTTP poluiria a demonstração.
    for nome in ("httpx", "httpcore", "sqlalchemy.engine"):
        logging.getLogger(nome).setLevel(logging.WARNING)
