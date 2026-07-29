# Proxy de voz para la app de escritorio. Deliberadamente minimo: la logica de
# TTS/STT vive en los scripts de Hermes montados desde /root/.hermes/scripts.
FROM python:3.12-slim

RUN pip install --no-cache-dir aiohttp==3.10.11

WORKDIR /app
COPY app.py /app/app.py

# Loopback. No se publica a internet: se alcanza por tunel SSH desde la app.
EXPOSE 9121

CMD ["python3", "/app/app.py"]
