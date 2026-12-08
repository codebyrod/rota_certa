"""Cliente HTTP resiliente para o portal.

Responsabilidades:
* Autenticação com JWT de curta duração (180s), com renovação preventiva
  (faltando < 30s para expirar) e reativa (resposta 401).
* Aquecimento do ambiente (cold start): aguarda `liberado = true`.
* Limite de requisições (429): respeita o cabeçalho Retry-After.
* Falhas transitórias (500/502/503/504 e timeouts): até 4 retentativas com
  backoff exponencial + jitter (1s, 2s, 4s, 8s + variação).
* Respeito ao servidor: UMA instância de httpx.Client (connection pooling) e
  requisições estritamente sequenciais.

Toda espera usa `Event.wait`, então um SIGTERM interrompe o sono imediatamente.
"""

from __future__ import annotations

import logging
import random
import threading
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import quote

import httpx

from collector.mapper import parse_datetime

logger = logging.getLogger("collector.portal")

# --- Parâmetros de resiliência -------------------------------------------------
MAX_TENTATIVAS = 4  # retentativas por chamada (backoff: 1s, 2s, 4s, 8s)
MAX_ESPERAS_429 = 10  # quantas vezes aceitamos esperar por limite de requisições
ESPERA_PADRAO_429 = 10.0  # segundos, quando o portal não manda Retry-After
ESPERA_AQUECIMENTO = 5.0  # segundos entre verificações do cold start
MARGEM_RENOVACAO = timedelta(seconds=30)  # renova o token se faltar menos que isso
VALIDADE_PADRAO_TOKEN = 180  # segundos (usado se expira_em vier ausente/estranho)
STATUS_TRANSITORIOS = {500, 502, 503, 504}


# --- Exceções ----------------------------------------------------------------------
class PortalError(Exception):
    """Erro genérico do portal: aborta apenas o ciclo atual."""


class PortalIndisponivel(PortalError):
    """Portal fora do ar / instável mesmo após as retentativas."""


class PortalAuthError(PortalError):
    """Falha de autenticação (credenciais inválidas ou token recusado)."""


class PortalHTTPError(PortalError):
    """Resposta HTTP de erro não tratável por retry (ex.: 404)."""

    def __init__(self, status_code: int, mensagem: str):
        super().__init__(mensagem)
        self.status_code = status_code


class ShutdownSolicitado(Exception):
    """O processo recebeu SIGTERM/SIGINT durante uma espera."""


class PortalClient:
    def __init__(
        self,
        base_url: str,
        login: str,
        senha: str,
        timeout: float,
        parar: threading.Event | None = None,
    ) -> None:
        self._login_usuario = login
        self._senha = senha
        self._parar = parar or threading.Event()

        self._token: str | None = None
        self._expira_em: datetime | None = None
        self._liberado = True  # atualizado a cada login

        # Uma única instância: connection pooling + no máximo 2 conexões.
        # self._http = httpx.Client(
        #     base_url=base_url.rstrip("/"),
        #     timeout=timeout,
        #     limits=httpx.Limits(max_connections=2, max_keepalive_connections=2),
        #     headers={"Accept": "application/json", "User-Agent": "rotacerta-collector/1.0"},
        # )
        self._http = httpx.Client(
            base_url=base_url.rstrip("/"),
            timeout=timeout,
            limits=httpx.Limits(max_connections=2, max_keepalive_connections=2),
            headers={
                "Accept": "application/json",
                "User-Agent": "rotacerta-collector/1.0",
                "X-RC-Client": "portal-web/3.4.1",
            },
        )

    # -------------------------------------------------------------------------
    # Ciclo de vida
    # -------------------------------------------------------------------------
    def fechar(self) -> None:
        self._http.close()

    def _dormir(self, segundos: float) -> None:
        """Espera interrompível: se o processo for encerrado, lança ShutdownSolicitado."""
        if self._parar.wait(segundos):
            raise ShutdownSolicitado()

    # -------------------------------------------------------------------------
    # Autenticação
    # -------------------------------------------------------------------------
    def _token_valido(self) -> bool:
        """Há token em memória e ele ainda vale por mais de 30 segundos?"""
        if not self._token or self._expira_em is None:
            return False
        return self._expira_em - datetime.now(timezone.utc) > MARGEM_RENOVACAO

    def _invalidar_token(self) -> None:
        self._token = None
        self._expira_em = None

    def _garantir_token(self) -> None:
        """Renovação PREVENTIVA: faz login antes da requisição se o token está perto de expirar."""
        if not self._token_valido():
            self._autenticar()

    def _autenticar(self) -> None:
        """POST /api/_/auth/sessao -> guarda access_token, expiração e flag `liberado`."""
        try:
            resposta = self._requisitar(
                "POST",
                "/api/_/auth/sessao",
                json={"login": self._login_usuario, "senha": self._senha},
                autenticado=False,
            )
        except PortalHTTPError as exc:
            if exc.status_code in (400, 401, 403, 422):
                raise PortalAuthError(
                    f"Login recusado pelo portal (HTTP {exc.status_code}). "
                    "Verifique PORTAL_LOGIN e PORTAL_PASSWORD no .env"
                ) from exc
            raise

        dados = self._json(resposta)
        token = dados.get("access_token")
        if not token:
            raise PortalAuthError("Resposta de login sem access_token")

        agora = datetime.now(timezone.utc)
        expira_em = parse_datetime(dados.get("expira_em"))
        # Se expira_em vier ausente ou fora do esperado (ex.: relógio dessincronizado),
        # assume a validade nominal de 180s para não renovar em loop nem usar token vencido.
        if expira_em is None or not (0 < (expira_em - agora).total_seconds() <= 600):
            expira_em = agora + timedelta(seconds=VALIDADE_PADRAO_TOKEN)

        self._token = token
        self._expira_em = expira_em
        self._liberado = bool(dados.get("liberado", True))
        logger.info(
            "[AUTH] Sessão iniciada/renovada (válida por %ds)",
            round((expira_em - agora).total_seconds()),
        )

    # -------------------------------------------------------------------------
    # Aquecimento do ambiente (cold start)
    # -------------------------------------------------------------------------
    def aguardar_ambiente(self) -> None:
        """Garante sessão válida e ambiente liberado antes de iniciar a coleta.

        Se o portal responder `liberado = false` ("estamos preparando o seu
        ambiente"), consulta /api/_/estado a cada 5s até ficar liberado.
        """
        self._garantir_token()
        aguardou = False
        while not self._liberado:
            aguardou = True
            logger.info(
                "[PORTAL] Ambiente em preparação (liberado=false), aguardando 5s..."
            )
            self._dormir(ESPERA_AQUECIMENTO)
            estado = self._json(self._requisitar("GET", "/api/_/estado"))
            if estado.get("encerrado"):
                raise PortalIndisponivel(
                    "Ambiente do portal encerrado (encerrado=true)"
                )
            self._liberado = bool(estado.get("liberado"))
        if aguardou:
            logger.info("[PORTAL] Ambiente liberado")

    # -------------------------------------------------------------------------
    # Endpoints de dados
    # -------------------------------------------------------------------------
    def listar_entregas(
        self, pagina: int, por_pagina: int, ordenar: str
    ) -> dict[str, Any]:
        """GET /api/_/v2/entregas -> {itens, pagina, por_pagina, total, total_paginas}."""
        resposta = self._requisitar(
            "GET",
            "/api/_/v2/entregas",
            params={"pagina": pagina, "por_pagina": por_pagina, "ordenar": ordenar},
        )
        return self._json(resposta)

    def obter_entrega(self, codigo_rastreio: str) -> dict[str, Any]:
        """GET /api/_/v2/entregas/{codigo} -> entrega completa + lista `ocorrencias`."""
        caminho = f"/api/_/v2/entregas/{quote(codigo_rastreio, safe='')}"
        return self._json(self._requisitar("GET", caminho))

    # -------------------------------------------------------------------------
    # Núcleo: requisição com todas as proteções
    # -------------------------------------------------------------------------
    def _requisitar(
        self,
        metodo: str,
        caminho: str,
        *,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
        autenticado: bool = True,
    ) -> httpx.Response:
        retentativas = 0  # falhas transitórias já consumidas
        esperas_429 = 0
        reautenticou = False

        while True:
            if autenticado:
                self._garantir_token()  # renovação preventiva
            cabecalhos = (
                {"Authorization": f"Bearer {self._token}"} if autenticado else {}
            )

            motivo: str | None = None  # preenchido quando a falha é transitória
            try:
                resposta = self._http.request(
                    metodo, caminho, params=params, json=json, headers=cabecalhos
                )
            except httpx.TimeoutException:
                motivo = "Timeout ao chamar o portal"
            except httpx.TransportError as exc:
                motivo = f"Falha de conexão ({type(exc).__name__})"
            else:
                codigo = resposta.status_code
                if codigo < 400:
                    return resposta

                if codigo == 401 and autenticado:
                    # Renovação REATIVA: invalida, refaz login (topo do loop) e repete 1 vez.
                    if reautenticou:
                        raise PortalAuthError(
                            "Portal recusou o token mesmo após novo login"
                        )
                    reautenticou = True
                    logger.warning(
                        "[AUTH] Portal respondeu 401 · Renovando sessão e repetindo..."
                    )
                    self._invalidar_token()
                    continue

                if codigo == 429:
                    esperas_429 += 1
                    if esperas_429 > MAX_ESPERAS_429:
                        raise PortalIndisponivel(
                            "Limite de requisições persistente (HTTP 429)"
                        )
                    espera = self._segundos_retry_after(resposta)
                    logger.warning(
                        "[WARN] Portal retornou HTTP 429 · Aguardando %.0fs (limite de requisições)...",
                        espera,
                    )
                    self._dormir(espera)
                    continue  # repete a MESMA chamada: o progresso da paginação não se perde

                if codigo in STATUS_TRANSITORIOS:
                    motivo = f"Portal retornou HTTP {codigo}"
                # else:
                #     raise PortalHTTPError(codigo, f"{metodo} {caminho} -> HTTP {codigo}")
                else:
                    try:
                        detalhe = resposta.text[:1000]
                    except Exception:
                        detalhe = "Não foi possível ler o corpo da resposta"

                    logger.error(
                        "[PORTAL] Erro HTTP %s em %s %s | Resposta: %s",
                        codigo,
                        metodo,
                        caminho,
                        detalhe,
                    )

                    raise PortalHTTPError(
                        codigo, f"{metodo} {caminho} -> HTTP {codigo}"
                    )

            # --- Falha transitória: backoff exponencial com jitter ---------------
            retentativas += 1
            if retentativas > MAX_TENTATIVAS:
                raise PortalIndisponivel(
                    f"Portal indisponível após {MAX_TENTATIVAS} tentativas ({motivo})"
                )
            espera = 2 ** (retentativas - 1) + random.uniform(
                0, 0.5
            )  # 1s, 2s, 4s, 8s + jitter
            logger.warning(
                "[WARN] %s · Tentativa %d/%d em %.1fs...",
                motivo,
                retentativas,
                MAX_TENTATIVAS,
                espera,
            )
            self._dormir(espera)

    # -------------------------------------------------------------------------
    # Utilitários
    # -------------------------------------------------------------------------
    @staticmethod
    def _json(resposta: httpx.Response) -> dict[str, Any]:
        """Decodifica o corpo JSON; resposta inválida conta como portal instável."""
        try:
            dados = resposta.json()
        except ValueError as exc:
            raise PortalIndisponivel("Resposta do portal não é um JSON válido") from exc
        if not isinstance(dados, dict):
            raise PortalIndisponivel("Resposta do portal em formato inesperado")
        return dados

    @staticmethod
    def _segundos_retry_after(resposta: httpx.Response) -> float:
        """Lê Retry-After (segundos ou data HTTP); sem o cabeçalho, usa a espera padrão."""
        bruto = resposta.headers.get("Retry-After")
        if bruto:
            try:
                return min(max(float(bruto), 1.0), 120.0)
            except ValueError:
                try:
                    alvo = parsedate_to_datetime(bruto)
                    restante = (
                        alvo - datetime.now(alvo.tzinfo or timezone.utc)
                    ).total_seconds()
                    return min(max(restante, 1.0), 120.0)
                except (TypeError, ValueError):
                    pass
        return ESPERA_PADRAO_429
