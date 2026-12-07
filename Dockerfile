# Backend do FitScore (FastAPI) para um servidor na nuvem (Railway, Render, Fly.io...).
# O frontend é publicado à parte, na Cloudflare (wrangler.jsonc); este contêiner só atende /api/*.
#
# O banco SQLite e as cópias de segurança ficam em /data: monte ali um VOLUME/DISCO PERSISTENTE,
# senão os dados somem a cada nova publicação. Variáveis obrigatórias no painel do provedor:
#   FITSCORE_SECRET_KEY    (48+ caracteres aleatórios)
#   FITSCORE_PROXY_SEGREDO (o mesmo valor cadastrado como segredo no Worker da Cloudflare)
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    FITSCORE_AMBIENTE=producao \
    FITSCORE_DATABASE_URL=sqlite:////data/fitscore.db \
    FITSCORE_BACKUP_DIR=/data/backups \
    FITSCORE_REFERENCE_DIR=/app/reference \
    FITSCORE_FRONTEND_DIST=/app/sem-frontend

WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install -r requirements.txt

COPY reference /app/reference
COPY backend /app/backend
RUN mkdir -p /data

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD python -c "import os,urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8000\")}/api/saude', timeout=4)"

# --proxy-headers: o IP real do usuário chega em X-Forwarded-For (definido pelo Worker). Aceitar de qualquer
# origem é seguro aqui porque, com FITSCORE_PROXY_SEGREDO, só o Worker consegue usar a API.
CMD ["sh", "-c", "exec uvicorn app.main:get_app --factory --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
