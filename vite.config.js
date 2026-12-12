import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.appVersion) },
  build: { target: 'es2020', chunkSizeWarningLimit: 800 },
});
