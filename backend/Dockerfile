# Imagem única usada por migrate, api e collector (muda só o `command`).
FROM python:3.12-slim

# - PYTHONDONTWRITEBYTECODE: não gera .pyc dentro do container
# - PYTHONUNBUFFERED: logs aparecem imediatamente no `docker compose logs`
# - PIP_NO_CACHE_DIR: imagem menor
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Instala as dependências primeiro: esta camada só é refeita se o
# requirements.txt mudar, acelerando rebuilds.
COPY requirements.txt .
RUN pip install -r requirements.txt

# Código da aplicação, do coletor e das migrations.
COPY . .

EXPOSE 8000

# Comando padrão = API. O Compose sobrescreve para migrate e collector.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
