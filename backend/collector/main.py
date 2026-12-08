"""Ponto de entrada do worker: loop principal e encerramento limpo (SIGTERM/SIGINT).

Executado com:  python -m collector.main
"""

from __future__ import annotations

import logging
import signal
import sys
import threading

from app.core.config import get_settings
from app.core.database import engine
from app.core.logging import configurar_logging
from collector.portal_client import (
    PortalAuthError,
    PortalClient,
    PortalError,
    ShutdownSolicitado,
)
from collector.sync import Sincronizador

logger = logging.getLogger("collector")


def main() -> int:
    settings = get_settings()
    configurar_logging(settings.log_level)

    # Falha rápido e com mensagem clara se faltar configuração do portal.
    ausentes = settings.credenciais_portal_ausentes()
    if ausentes:
        logger.error("[ERRO] Variáveis obrigatórias não definidas no .env: %s", ", ".join(ausentes))
        return 1

    # Evento compartilhado: sinaliza o encerramento e acorda qualquer espera em andamento.
    parar = threading.Event()

    def _solicitar_encerramento(numero: int, _frame) -> None:
        logger.info("[COLETOR] Sinal %s recebido · encerrando com segurança...", signal.Signals(numero).name)
        parar.set()

    signal.signal(signal.SIGTERM, _solicitar_encerramento)  # docker stop
    signal.signal(signal.SIGINT, _solicitar_encerramento)  # Ctrl+C

    cliente = PortalClient(
        base_url=settings.portal_base_url,
        login=settings.portal_login,
        senha=settings.portal_password,
        timeout=settings.request_timeout_seconds,
        parar=parar,
    )
    sincronizador = Sincronizador(cliente, settings)

    logger.info(
        "[COLETOR] Iniciado · portal: %s · intervalo: %ds",
        settings.portal_base_url,
        settings.sync_interval_seconds,
    )

    try:
        while not parar.is_set():
            try:
                sincronizador.executar_rodada()
            except ShutdownSolicitado:
                break
            except PortalAuthError as exc:
                logger.error("[ERRO] %s", exc)
            except PortalError as exc:
                # Instabilidade do portal: aborta só esta rodada; o container segue vivo.
                logger.warning("[WARN] Rodada abortada: %s", exc)
            except Exception:  # noqa: BLE001 - o worker nunca deve cair por um erro inesperado
                logger.exception("[ERRO] Falha inesperada na rodada (nova tentativa no próximo intervalo)")

            # Espera o próximo ciclo; acorda na hora se chegar SIGTERM/SIGINT.
            parar.wait(settings.sync_interval_seconds)
    finally:
        cliente.fechar()
        engine.dispose()
        logger.info("[COLETOR] Encerrado")
    return 0


if __name__ == "__main__":
    sys.exit(main())
