import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Servidor ouvindo em 0.0.0.0:5173 para ser acessível de fora do container Docker.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // Em volumes Docker (Windows/macOS) eventos de arquivo nem sempre chegam; polling garante o hot reload.
    watch: { usePolling: true },
  },
})
