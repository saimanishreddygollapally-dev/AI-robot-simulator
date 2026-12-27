# Multi-stage: build frontend, then serve it from FastAPI.
FROM node:24-alpine AS frontend
WORKDIR /fe
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /srv
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt
COPY backend/ /srv/backend/
COPY datasets/ /srv/datasets/
COPY --from=frontend /fe/dist /srv/backend/static/
WORKDIR /srv/backend
EXPOSE 8000
# Render injects $PORT (default 10000); fall back to 8000 locally.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
