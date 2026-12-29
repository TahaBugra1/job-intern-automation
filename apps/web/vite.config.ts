import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    // By default, pages from other ports of this computer could use the API through
    // the proxy.
    cors: false,
    proxy: { '/api': `http://127.0.0.1:${process.env.PORT ?? 3000}` },
  },
  test: {
    globals: true,
    environment: 'jsdom',
  },
});
