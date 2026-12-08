"""Leitura e validação tipada das variáveis de ambiente.

A mesma classe é usada pela API, pelo coletor e pelas migrations, então há uma
única fonte de verdade para a configuração. Valores inválidos (ex.: um
SYNC_INTERVAL_SECONDS negativo) fazem o processo falhar logo na partida.
"""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Os nomes das variáveis não diferenciam maiúsculas/minúsculas
    # (PORTAL_LOGIN -> portal_login). Variáveis desconhecidas, como POSTGRES_*,
    # são ignoradas: elas existem para o serviço `db`, não para o Python.
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- Banco (obrigatória em todos os processos) ---------------------------
    database_url: str

    # --- Portal (usadas apenas pelo coletor) ---------------------------------
    # Ficam com padrão vazio para a API subir mesmo sem credenciais; o coletor
    # valida a presença delas na partida (ver `credenciais_portal_ausentes`).
    portal_base_url: str = ""
    portal_login: str = ""
    portal_password: str = ""

    # --- Ajustes do coletor --------------------------------------------------
    # Espera entre ciclos incrementais.
    sync_interval_seconds: int = Field(default=15, ge=1)
    # Itens por página na listagem (carga inicial e reconciliação).
    page_size: int = Field(default=100, ge=1, le=1000)
    # Tempo limite de cada requisição HTTP ao portal.
    request_timeout_seconds: float = Field(default=15, gt=0)
    # Recuo do watermark para não perder registros no mesmo segundo.
    safety_overlap_seconds: int = Field(default=60, ge=0)

    # --- Hidratação sob demanda (usadas pela API) ----------------------------
    # Quanto tempo GET /api/deliveries/{codigo} espera o coletor hidratar o código.
    detail_wait_timeout_seconds: float = Field(default=6.0, ge=0)
    # Intervalo entre consultas ao banco durante essa espera.
    detail_wait_poll_interval_ms: int = Field(default=250, ge=10)

    # Extra (opcional): nível de log do coletor.
    log_level: str = "INFO"

    def credenciais_portal_ausentes(self) -> list[str]:
        """Lista os nomes das variáveis do portal que não foram preenchidas."""
        ausentes = []
        if not self.portal_base_url.strip():
            ausentes.append("PORTAL_BASE_URL")
        if not self.portal_login.strip():
            ausentes.append("PORTAL_LOGIN")
        if not self.portal_password.strip():
            ausentes.append("PORTAL_PASSWORD")
        return ausentes


@lru_cache
def get_settings() -> Settings:
    """Devolve a configuração (lida uma única vez por processo)."""
    return Settings()
