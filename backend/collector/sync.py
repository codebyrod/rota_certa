"""Máquina de estados da sincronização.

Fluxo de cada rodada (`Sincronizador.executar_rodada`):

    0. Cold start: garante sessão válida e ambiente `liberado`; atende de imediato
       os pedidos prioritários feitos pela API (hidratação sob demanda).
    1. initial_load_completed == false  ->  CARGA INICIAL
         1A. varre a listagem (ordem crescente de atualizado_em) e faz upsert em lote;
         1B. hidrata cada entrega pendente (detalhe + ocorrências, 1 transação);
         só então grava o watermark e marca initial_load_completed = true.
       A carga é retomável: pendências ficam registradas em details_synced_at.
    2. initial_load_completed == true   ->  SINCRONIZAÇÃO INCREMENTAL
         lê a listagem do mais novo para o mais antigo e para assim que
         encontra um item anterior ao ponto de corte (watermark - overlap).
    3. A cada 60 ciclos incrementais  ->  RECONCILIAÇÃO
         compara o `total` do portal com a contagem local; se divergir, refaz
         uma varredura de verificação.

Preempção: `_processar_fila_prioritaria` esvazia os pedidos `priority_requested_at`
(FIFO) antes de cada hidratação em lote e entre as páginas da varredura, sempre
pelo mesmo PortalClient (JWT, x-rc-content, backoff e ritmo). O coletor continua
sendo o ÚNICO processo que fala com o portal.

Falhas do portal levantam PortalError e abortam só a rodada atual; o loop do
worker (main.py) tenta de novo no próximo intervalo.
"""

from __future__ import annotations

import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from app.core.config import Settings
from app.core.database import SessionLocal
from collector import repository as repo
from collector.mapper import MapeamentoError, mapear_entrega, mapear_ocorrencias
from collector.portal_client import PortalClient, PortalHTTPError

logger = logging.getLogger("collector.sync")

TAMANHO_PAGINA_INCREMENTAL = 50  # a listagem incremental é curta: só o topo recente
CICLOS_ENTRE_RECONCILIACOES = 60  # ~15 min com intervalo de 15s
LOTE_LOG_DETALHES = 25  # a cada quantas hidratações aparece uma linha de log
MAX_VARREDURAS = 3  # tentativas de varredura quando a contagem local diverge
EPOCA = datetime(1970, 1, 1, tzinfo=timezone.utc)
MAX_ENTREGAS_NO_LOG = 5  # evita linhas gigantes quando muitas mudam de uma vez


def _inteiro(valor: Any, padrao: int) -> int:
    """Converte valores do JSON do portal em int, com padrão seguro."""
    try:
        return int(valor)
    except (TypeError, ValueError):
        return padrao


class Sincronizador:
    def __init__(self, cliente: PortalClient, settings: Settings) -> None:
        self.cliente = cliente
        self.settings = settings

        # Memória do processo (não precisa sobreviver a reinícios):
        self._varredura_concluida = False  # 1A já rodou? (evita reler a lista ao retomar 1B)
        self._maior_atualizacao_varredura: datetime | None = None  # vira o watermark inicial
        self._ciclos_incrementais = 0  # contador para a reconciliação

    # =========================================================================
    # Ponto de entrada de cada rodada
    # =========================================================================
    def executar_rodada(self) -> None:
        # Fase 0: sessão válida + ambiente liberado.
        self.cliente.aguardar_ambiente()

        # Pedidos da API que chegaram enquanto o coletor estava ocioso/entre rodadas.
        self._processar_fila_prioritaria()

        with SessionLocal() as sessao:
            carga_concluida = repo.ler_sync_state(sessao).initial_load_completed

        if not carga_concluida:
            self._carga_inicial()
        else:
            total_portal = self._ciclo_incremental()
            self._ciclos_incrementais += 1
            if self._ciclos_incrementais >= CICLOS_ENTRE_RECONCILIACOES:
                self._ciclos_incrementais = 0
                self._reconciliar(total_portal)

        # Monitoramento: registra que a rodada terminou sem falhas.
        with SessionLocal.begin() as sessao:
            repo.atualizar_sync_state(sessao, last_run_at=datetime.now(timezone.utc))

    # =========================================================================
    # Fase 1 · Carga inicial
    # =========================================================================
    def _carga_inicial(self) -> None:
        # 1A: só relê a lista se ainda não foi feito neste processo.
        if not self._varredura_concluida:
            self._varrer_lista_completa()

        # 1B: baixa o detalhe de tudo que está pendente (retomável).
        self._hidratar_pendentes()

        # Conclusão: só quando NADA estiver pendente.
        with SessionLocal.begin() as sessao:
            pendentes = repo.contar_pendentes(sessao)
            if pendentes > 0:
                logger.warning(
                    "[CARGA INICIAL] Ainda restam %d entregas sem detalhe · retomando na próxima rodada",
                    pendentes,
                )
                return
            # O watermark é o maior atualizado_em visto na varredura da lista: qualquer
            # alteração posterior terá timestamp maior e será pega pelo modo incremental.
            repo.atualizar_sync_state(
                sessao,
                last_watermark_at=self._maior_atualizacao_varredura,
                initial_load_completed=True,
            )
            total = repo.contar_entregas(sessao)

        logger.info(
            "[CARGA INICIAL] Concluída · %d entregas com histórico completo · "
            "modo incremental a cada %ds",
            total,
            self.settings.sync_interval_seconds,
        )

    def _varrer_lista_completa(self) -> None:
        """Etapa 1A: percorre todas as páginas (atualizado_em crescente) e faz upsert em lote.

        Se, ao final, o banco tiver menos entregas que o `total` informado pelo
        portal (ex.: um item mudou de posição durante a varredura), repete a
        varredura — até MAX_VARREDURAS vezes.
        """
        maior: datetime | None = self._maior_atualizacao_varredura

        for varredura in range(1, MAX_VARREDURAS + 1):
            pagina = 1
            total_paginas = 1
            total_portal = 0
            acumulado = 0

            while pagina <= total_paginas:
                resposta = self.cliente.listar_entregas(
                    pagina, self.settings.page_size, "atualizado_em"
                )
                itens = resposta.get("itens") or []
                total_paginas = _inteiro(resposta.get("total_paginas"), 1)
                total_portal = _inteiro(resposta.get("total"), 0)

                mapeados = self._mapear_itens(itens)
                with SessionLocal.begin() as sessao:
                    repo.upsert_lista(sessao, mapeados)
                for entrega in mapeados:
                    if maior is None or entrega["portal_updated_at"] > maior:
                        maior = entrega["portal_updated_at"]

                acumulado += len(itens)
                logger.info(
                    "[CARGA INICIAL] Página %d/%d processada · %d/%d entregas salvas",
                    pagina,
                    total_paginas,
                    acumulado,
                    total_portal,
                )
                if not itens:  # proteção contra paginação inconsistente
                    break
                pagina += 1

                # Preempção: quem está na tela do usuário passa na frente da varredura.
                self._processar_fila_prioritaria()

            with SessionLocal() as sessao:
                salvas = repo.contar_entregas(sessao)
            if salvas >= total_portal or varredura == MAX_VARREDURAS:
                break
            logger.info(
                "[CARGA INICIAL] Banco com %d de %d entregas · repetindo a varredura (%d/%d)",
                salvas,
                total_portal,
                varredura + 1,
                MAX_VARREDURAS,
            )

        self._varredura_concluida = True
        self._maior_atualizacao_varredura = maior

    def _hidratar_pendentes(self) -> None:
        """Etapa 1B: baixa detalhe + ocorrências de cada entrega pendente."""
        with SessionLocal() as sessao:
            pendentes = repo.listar_pendentes_detalhe(sessao)
            total = repo.contar_entregas(sessao)
        if not pendentes:
            return

        ja_completas = total - len(pendentes)
        for indice, codigo in enumerate(pendentes, start=1):
            # Preempção antes de cada item da fila comum.
            self._processar_fila_prioritaria()

            # O código pode já ter sido hidratado por prioridade desde que a lista
            # foi lida: pula, sem nova chamada ao portal e sem duplicar dados.
            with SessionLocal() as sessao:
                if not repo.esta_pendente_detalhe(sessao, codigo):
                    continue
            self._sincronizar_detalhe(codigo)
            if indice % LOTE_LOG_DETALHES == 0 or indice == len(pendentes):
                logger.info(
                    "[DETALHES] %d/%d históricos completos sincronizados",
                    ja_completas + indice,
                    total,
                )

    # =========================================================================
    # Hidratação sob demanda · fila prioritária
    # =========================================================================
    def _processar_fila_prioritaria(self) -> None:
        """Atende, em ordem FIFO, as entregas que a API pediu com urgência.

        Repete até não restar nenhum pedido. `_sincronizar_detalhe` já grava
        detalhe + ocorrências e zera `priority_requested_at` na mesma transação
        (ou marca como indisponível em 404/payload inválido), então cada volta
        do laço sempre tira um código da fila e o laço termina.

        Falhas transitórias do portal (PortalIndisponivel etc.) sobem e abortam
        a rodada, como no restante do coletor; o pedido continua marcado e é
        refeito na rodada seguinte. Um erro HTTP não transitório (ex.: 400/403)
        descarta só a prioridade daquele código, para não travar a fila.
        """
        while True:
            with SessionLocal() as sessao:
                codigo = repo.buscar_proximo_prioritario(sessao)
            if codigo is None:
                return

            logger.info("[PRIORIDADE] Hidratando entrega solicitada: %s", codigo)
            try:
                self._sincronizar_detalhe(codigo)
            except PortalHTTPError as exc:
                logger.warning(
                    "[PRIORIDADE] Portal recusou %s (HTTP %s) · pedido descartado, segue na fila comum",
                    codigo,
                    exc.status_code,
                )
                with SessionLocal.begin() as sessao:
                    repo.limpar_prioridade(sessao, codigo)

    # =========================================================================
    # Fase 2 · Sincronização incremental
    # =========================================================================
    def _ciclo_incremental(self) -> int | None:
        """Lê o topo da listagem (mais recentes primeiro) e baixa só o que mudou.

        Devolve o `total` informado pelo portal na página 1 (usado na reconciliação).
        """
        inicio = time.monotonic()

        with SessionLocal() as sessao:
            estado = repo.ler_sync_state(sessao)
        watermark = estado.last_watermark_at or EPOCA
        # Recuo de segurança: reprocessar um pouco do passado custa quase nada e
        # evita perder registros que compartilham o mesmo segundo do watermark.
        corte = watermark - timedelta(seconds=self.settings.safety_overlap_seconds)

        maior_visto = watermark
        total_portal: int | None = None
        atualizadas: list[tuple[str, str | None, str]] = []  # (código, status antigo, status novo)

        pagina = 1
        while True:
            resposta = self.cliente.listar_entregas(
                pagina, TAMANHO_PAGINA_INCREMENTAL, "-atualizado_em"
            )
            itens = resposta.get("itens") or []
            if pagina == 1:
                total_portal = _inteiro(resposta.get("total"), 0)
            total_paginas = _inteiro(resposta.get("total_paginas"), 1)

            # Como a ordem é decrescente, o primeiro item anterior ao corte encerra a leitura.
            candidatos: list[dict[str, Any]] = []
            parar = False
            for item in self._mapear_itens(itens):
                if item["portal_updated_at"] < corte:
                    parar = True
                    break
                candidatos.append(item)

            with SessionLocal() as sessao:
                locais = repo.buscar_estado_local(sessao, [c["tracking_code"] for c in candidatos])

            for item in candidatos:
                codigo = item["tracking_code"]
                if item["portal_updated_at"] > maior_visto:
                    maior_visto = item["portal_updated_at"]

                local = locais.get(codigo)
                precisa_detalhe = (
                    local is None  # entrega nova
                    or item["portal_updated_at"] > local.portal_updated_at  # entrega alterada
                    or local.details_synced_at is None  # rede de segurança: detalhe pendente
                    or local.details_synced_at < local.portal_updated_at
                )
                if precisa_detalhe:
                    novo_status = self._sincronizar_detalhe(codigo)
                    if novo_status is not None:
                        atualizadas.append((codigo, local.status if local else None, novo_status))

            if parar or not itens or pagina >= total_paginas:
                break
            pagina += 1

        # Ciclo sem falhas: avança o watermark (nunca retrocede).
        with SessionLocal.begin() as sessao:
            repo.atualizar_sync_state(sessao, last_watermark_at=maior_visto)

        if atualizadas:
            logger.info("[SYNC] %s", self._descrever_atualizacoes(atualizadas))
        else:
            logger.info(
                "[SYNC] Ciclo concluído em %.1fs · Nenhuma alteração detectada",
                time.monotonic() - inicio,
            )
        return total_portal

    @staticmethod
    def _descrever_atualizacoes(atualizadas: list[tuple[str, str | None, str]]) -> str:
        """Monta a linha de log, ex.: '1 entrega atualizada: RC123 (status: em_transito -> entregue)'."""
        partes = []
        for codigo, antigo, novo in atualizadas[:MAX_ENTREGAS_NO_LOG]:
            if antigo is None:
                partes.append(f"{codigo} (nova · status: {novo})")
            elif antigo != novo:
                partes.append(f"{codigo} (status: {antigo} -> {novo})")
            else:
                partes.append(f"{codigo} (status: {novo})")
        restantes = len(atualizadas) - MAX_ENTREGAS_NO_LOG
        sufixo = f" e mais {restantes}" if restantes > 0 else ""
        quantidade = len(atualizadas)
        rotulo = "entrega atualizada" if quantidade == 1 else "entregas atualizadas"
        return f"{quantidade} {rotulo}: {', '.join(partes)}{sufixo}"

    # =========================================================================
    # Fase 3 · Reconciliação de segurança
    # =========================================================================
    def _reconciliar(self, total_portal: int | None) -> None:
        """Compara o total do portal com a contagem local; se divergir, refaz a varredura."""
        with SessionLocal() as sessao:
            local = repo.contar_entregas(sessao)

        if total_portal is None or total_portal == local:
            logger.info("[RECONCILIAÇÃO] Base consistente · %d entregas", local)
            return

        logger.warning(
            "[RECONCILIAÇÃO] Divergência (portal=%s · local=%d) · iniciando varredura de verificação",
            total_portal,
            local,
        )
        self._varrer_lista_completa()
        self._hidratar_pendentes()
        with SessionLocal() as sessao:
            local = repo.contar_entregas(sessao)
        logger.info("[RECONCILIAÇÃO] Varredura concluída · %d entregas na base", local)

    # =========================================================================
    # Utilitários compartilhados
    # =========================================================================
    @staticmethod
    def _mapear_itens(itens: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Mapeia itens da listagem, descartando (com aviso) os que não têm campos obrigatórios."""
        mapeados = []
        for item in itens:
            try:
                mapeados.append(mapear_entrega(item))
            except MapeamentoError as exc:
                logger.warning("[WARN] Item da listagem ignorado: %s", exc)
        return mapeados

    def _sincronizar_detalhe(self, codigo: str) -> str | None:
        """Baixa o detalhe da entrega e grava entrega + ocorrências em UMA transação.

        Devolve o status gravado, ou None se o detalhe não pôde ser usado
        (404 ou campos obrigatórios ausentes) — nesses casos a entrega é dada
        como "resolvida" para não travar a fila de pendências.
        """
        try:
            detalhe = self.cliente.obter_entrega(codigo)
            entrega = mapear_entrega(detalhe)
            ocorrencias = mapear_ocorrencias(detalhe)
        except PortalHTTPError as exc:
            if exc.status_code != 404:
                raise
            logger.warning("[WARN] Detalhe de %s não encontrado (404) · entrega ignorada", codigo)
            self._marcar_indisponivel(codigo)
            return None
        except MapeamentoError as exc:
            logger.warning("[WARN] Detalhe de %s inválido: %s · entrega ignorada", codigo, exc)
            self._marcar_indisponivel(codigo)
            return None

        # Transação única: se algo falhar, nem a entrega nem as ocorrências são gravadas.
        with SessionLocal.begin() as sessao:
            repo.salvar_detalhe(sessao, entrega, ocorrencias)
        return entrega["status"]

    @staticmethod
    def _marcar_indisponivel(codigo: str) -> None:
        with SessionLocal.begin() as sessao:
            repo.marcar_detalhe_indisponivel(sessao, codigo)
