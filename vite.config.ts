import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        // B2: librerías pesadas que sólo usa el estudio, cada una en su archivo (se bajan al abrir el estudio o Ajustes, no en el CRM).
        manualChunks(id) {
          if (id.includes('node_modules/three/')) return 'three';
          if (id.includes('node_modules/monaco-editor/') || id.includes('node_modules/@monaco-editor/')) return 'monaco';
          if (id.includes('node_modules/@babel/standalone/')) return 'babel';
        },
      },
    },
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    },
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
})