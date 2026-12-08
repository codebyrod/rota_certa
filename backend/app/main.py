"""Instância FastAPI, configuração de CORS e registro das rotas."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router

app = FastAPI(
    title="RotaCerta · API de Entregas",
    version="1.0.0",
    description=(
        "API REST somente leitura sobre as entregas sincronizadas do portal "
        "RotaCerta. A coleta é feita por um worker separado (collector)."
    ),
)

# CORS: libera o acesso do frontend em desenvolvimento local, em qualquer porta
# de localhost/127.0.0.1 (ex.: Vite em :5173, Next/CRA em :3000).
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_methods=["GET", "OPTIONS"],  # a API é somente leitura
    allow_headers=["*"],
)

app.include_router(router, prefix="/api")
