"""Mapeamento defensivo: JSON do portal -> dicionários prontos para o banco.

Princípios:
* Todo acesso usa `.get()` com padrão seguro: um campo opcional nulo ou ausente
  nunca derruba a coleta.
* Chaves desconhecidas são ignoradas no mapeamento relacional, mas o JSON
  original é guardado íntegro em `raw_payload` (JSONB), então o portal pode
  evoluir sem quebrar o coletor.
* Datas do portal (fuso -03:00) são convertidas para UTC antes de gravar.
* Valores monetários e pesos viram `Decimal` (nunca float).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any

# Fuso do portal (UTC-03:00). Usado quando uma data chega sem offset explícito.
FUSO_PORTAL = timezone(timedelta(hours=-3))


class MapeamentoError(ValueError):
    """Item do portal sem os campos obrigatórios (não pode ser gravado)."""


# -----------------------------------------------------------------------------
# Conversores de tipo (todos tolerantes: devolvem None em vez de lançar erro)
# -----------------------------------------------------------------------------
def parse_datetime(valor: Any) -> datetime | None:
    """Converte uma data ISO-8601 em datetime UTC com fuso.

    Datas sem offset são interpretadas como horário do portal (-03:00).
    """
    if valor is None or valor == "":
        return None
    if isinstance(valor, datetime):
        dt = valor
    elif isinstance(valor, str):
        try:
            dt = datetime.fromisoformat(valor.strip())
        except ValueError:
            return None
    else:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=FUSO_PORTAL)
    return dt.astimezone(timezone.utc)


def parse_date(valor: Any) -> date | None:
    """Converte 'AAAA-MM-DD' (ou um datetime ISO) em date, mantendo o dia do portal."""
    if valor is None or valor == "":
        return None
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    if isinstance(valor, str):
        try:
            return date.fromisoformat(valor.strip()[:10])
        except ValueError:
            return None
    return None


def parse_decimal(valor: Any) -> Decimal | None:
    """Converte número ou texto em Decimal exato. Aceita '1.234,56' (formato BR)."""
    if valor is None or valor == "" or isinstance(valor, bool):
        return None
    try:
        if isinstance(valor, str):
            texto = valor.strip().replace("R$", "").strip()
            if "," in texto:  # formato brasileiro: ponto = milhar, vírgula = decimal
                texto = texto.replace(".", "").replace(",", ".")
            numero = Decimal(texto)
        else:
            # str() evita a imprecisão de Decimal(float) (ex.: 0.1 -> 0.1000000000000000055...)
            numero = Decimal(str(valor))
    except (InvalidOperation, ValueError):
        return None
    return numero if numero.is_finite() else None


def parse_int(valor: Any) -> int | None:
    """Converte para inteiro, aceitando '3', 3 e 3.0; devolve None se não der."""
    if valor is None or valor == "" or isinstance(valor, bool):
        return None
    try:
        if isinstance(valor, float):
            return int(valor) if valor.is_integer() else None
        return int(str(valor).strip())
    except (ValueError, TypeError):
        return None


def _texto(valor: Any, tamanho_max: int | None = None, *, aparar: bool = True) -> str | None:
    """Converte em texto limpo, truncando ao tamanho da coluna. Vazio vira None."""
    if valor is None:
        return None
    texto = str(valor).replace("\x00", "")  # o PostgreSQL não aceita NUL em texto
    if aparar:
        texto = texto.strip()
    if not texto.strip():
        return None
    return texto[:tamanho_max] if tamanho_max else texto


def _uf(valor: Any) -> str | None:
    """Sigla de UF: maiúscula e com exatamente 2 caracteres (coluna CHAR(2))."""
    texto = _texto(valor)
    return texto.upper()[:2] if texto else None


def _como_dict(valor: Any) -> dict[str, Any]:
    """Garante um dict (objetos aninhados ausentes ou nulos viram {})."""
    return valor if isinstance(valor, dict) else {}


# -----------------------------------------------------------------------------
# Mapeamentos principais
# -----------------------------------------------------------------------------
def mapear_entrega(payload: dict[str, Any]) -> dict[str, Any]:
    """Converte um item (da listagem ou do detalhe) em colunas da tabela `deliveries`.

    Levanta `MapeamentoError` se faltar algum campo obrigatório
    (codigo_rastreio, status ou atualizado_em).
    """
    destinatario = _como_dict(payload.get("destinatario"))
    origem = _como_dict(payload.get("origem"))

    codigo = _texto(payload.get("codigo_rastreio"), 32)
    if not codigo:
        raise MapeamentoError("item sem codigo_rastreio")
    codigo = codigo.upper()  # a API busca por código em maiúsculas

    # Status CRU: guardado exatamente como veio (sem traduzir nem aparar).
    status = _texto(payload.get("status"), 50, aparar=False)
    if not status:
        raise MapeamentoError(f"entrega {codigo} sem status")

    atualizado_em = parse_datetime(payload.get("atualizado_em"))
    if atualizado_em is None:
        raise MapeamentoError(f"entrega {codigo} sem atualizado_em válido")
    # criado_em é obrigatório no banco; se faltar, usamos a data de atualização.
    criado_em = parse_datetime(payload.get("criado_em")) or atualizado_em

    return {
        "tracking_code": codigo,
        "invoice_number": _texto(payload.get("nota_fiscal"), 32),
        "order_number": _texto(payload.get("pedido_cliente"), 32),
        "recipient_name": _texto(destinatario.get("nome"), 255),
        "recipient_city": _texto(destinatario.get("cidade"), 120),
        "recipient_state": _uf(destinatario.get("uf")),
        "origin_city": _texto(origem.get("cidade"), 120),
        "origin_state": _uf(origem.get("uf")),
        "weight_kg": parse_decimal(payload.get("peso_kg")),
        "volumes": parse_int(payload.get("volumes")),
        "merchandise_value": parse_decimal(payload.get("valor_mercadoria")),
        "freight_value": parse_decimal(payload.get("valor_frete")),
        "status": status,
        "estimated_delivery_date": parse_date(payload.get("previsao_entrega")),
        "delivered_at": parse_datetime(payload.get("entregue_em")),
        "portal_created_at": criado_em,
        "portal_updated_at": atualizado_em,
        # JSON original íntegro: preserva canal_venda e quaisquer campos novos.
        "raw_payload": payload,
    }


def mapear_ocorrencias(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Converte a lista `ocorrencias` do detalhe em linhas da tabela `occurrences`.

    Ocorrências sem `ocorrido_em` válido são descartadas (coluna obrigatória) e
    duplicatas exatas dentro do mesmo payload são removidas.
    """
    brutas = payload.get("ocorrencias")
    if not isinstance(brutas, list):
        return []

    resultado: list[dict[str, Any]] = []
    vistas: set[tuple] = set()
    for bruta in brutas:
        if not isinstance(bruta, dict):
            continue
        ocorrido_em = parse_datetime(bruta.get("ocorrido_em"))
        if ocorrido_em is None:
            continue
        tipo = _texto(bruta.get("tipo"), 80) or ""
        local = _texto(bruta.get("local"), 160) or ""
        chave = (ocorrido_em, tipo, local)
        if chave in vistas:
            continue
        vistas.add(chave)
        resultado.append(
            {
                "type": tipo,
                "description": _texto(bruta.get("descricao")),
                "location": local,
                "occurred_at": ocorrido_em,
            }
        )
    return resultado
