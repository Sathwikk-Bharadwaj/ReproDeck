# Multi-stage Python image running FastAPI as a non-root user (no secrets baked in).
FROM python:3.13-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Create unprivileged runtime user
RUN addgroup --system reprodeck && adduser --system --ingroup reprodeck reprodeck

COPY apps/api/pyproject.toml apps/api/alembic.ini apps/api/entrypoint.sh ./
COPY apps/api/app ./app

RUN pip install --upgrade pip && pip install . \
    && chmod +x /app/entrypoint.sh \
    && chown -R reprodeck:reprodeck /app

USER reprodeck

EXPOSE 8000

HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health/live', timeout=2)"

ENTRYPOINT ["/app/entrypoint.sh"]
