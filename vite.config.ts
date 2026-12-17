import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  publicDir: 'public',
  assetsInclude: ['**/*.glb', '**/*.gltf'],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
