FROM python:3.12-slim

WORKDIR /app

COPY . /app/

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir httpx

EXPOSE 3000

CMD ["python3", "server.py"]
