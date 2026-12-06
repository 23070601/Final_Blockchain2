import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development the UI runs on :5173 and proxies /api to the backend on :5000 (SSE included).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { '/api': { target: process.env.VITE_API_TARGET || 'http://127.0.0.1:5000', changeOrigin: true } } },
  build: { outDir: 'dist', sourcemap: false }
});
