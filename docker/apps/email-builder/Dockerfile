# --- Build stage: compila la SPA de Vite ------------------------------------
# El contexto de build es la carpeta del CONTENIDO (jarvis-mail-system), con
# app/ como subcarpeta anidada dentro — scripts/sync-master.mjs (que corre
# solo por el hook "prebuild" de app/package.json) espera leer el contenido
# maestro desde el padre de app/ (MASTER_DIR = path.resolve(APP_DIR, '..')),
# por eso NO se puede usar solo app/ como contexto: hace falta todo el repo.
FROM node:22-alpine AS build
WORKDIR /workspace
COPY app/package*.json app/
RUN cd app && npm ci
COPY . .
RUN cd app && npm run build

# --- Runtime stage: nginx sirve los estáticos --------------------------------
FROM nginx:1.27-alpine
COPY --from=build /workspace/app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
