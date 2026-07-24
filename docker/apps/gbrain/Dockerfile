# gbrain — segundo cerebro (MCP) para el Hermes Agent del VPS.
# Corre sobre Bun (aislado en este contenedor; el host NO recibe Bun).
FROM oven/bun:slim

# unzip lo pide el instalador de Bun; git lo usa gbrain (repo git = system-of-record).
RUN apt-get update \
 && apt-get install -y --no-install-recommends unzip git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Corremos como root con HOME=/root para que gbrain use /root/.gbrain (montado como
# volumen persistente desde el host, igual criterio que /root/.hermes).
USER root
ENV HOME=/root
ENV BUN_INSTALL=/root/.bun
ENV PATH=/root/.bun/bin:$PATH

# Instalación global de gbrain desde el repo oficial (HEAD). Para fijar una versión,
# reemplazar por github:garrytan/gbrain#<commit>. Ver README → "Actualizar".
RUN bun install -g github:garrytan/gbrain

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# MCP HTTP (loopback). No se publica a internet: el server liga 127.0.0.1 y el
# contenedor corre en network_mode: host (ver docker-compose.yml).
EXPOSE 3131

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
