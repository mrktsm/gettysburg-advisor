import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react()],
    server: {
      port: 3000,
      // WSL2 often doesn't deliver filesystem change events to Vite's
      // watcher, so edits silently never hot-reload — polling instead of
      // relying on those events fixes it at the cost of a bit of CPU.
      watch: { usePolling: true },
      // With VITE_API_URL=/api, requests go through this proxy, so the backend
      // doesn't need CORS during development.
      proxy: {
        '/api': {
          target: env.VITE_API_PROXY || 'http://localhost:8000',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
  };
});
