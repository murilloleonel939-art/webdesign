import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': 'http://127.0.0.1:3000',
      '/previews': 'http://127.0.0.1:3000',
      '/clientes': 'http://127.0.0.1:3000',
      '/temas': 'http://127.0.0.1:3000',
    },
  },
  build: {
    outDir: 'dist',
  },
});
