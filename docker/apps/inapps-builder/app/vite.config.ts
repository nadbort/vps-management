import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// El proxy /img-proxy/ replica en dev lo que nginx hace en producción:
// reenvía a braze-images.com añadiendo CORS para poder exportar PNG sin
// que el canvas quede "tainted". No almacena nada; es stateless.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/img-proxy': {
        target: 'https://braze-images.com',
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/img-proxy/, ''),
      },
    },
  },
})
