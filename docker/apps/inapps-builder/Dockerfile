# --- Build stage: compila la SPA de Vite -----------------------------------
# Los assets sincronizados desde INAPP-MASTER (src/template/assets) ya viajan
# generados dentro del contexto (los produce `npm run deploy` antes del rsync),
# por eso aquí usamos build:docker, que NO ejecuta sync-master.
FROM node:22-alpine AS build
WORKDIR /app
COPY app/package*.json ./
RUN npm ci
COPY app/ ./
RUN npm run build:docker

# --- Runtime stage: nginx sirve estáticos + proxy de imágenes ---------------
FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
