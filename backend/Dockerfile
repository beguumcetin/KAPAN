FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential curl && \
    rm -rf /var/lib/apt/lists/*

# requirements.txt proje kökünden kopyalanır (docker-compose context = .)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Backend uygulama kodu
COPY backend/app ./app

ENV PYTHONPATH=/app

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
