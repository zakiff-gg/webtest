import { defineConfig } from 'vite';

export default defineConfig({
  // Gunakan base relatif agar hasil build bekerja di root domain maupun subpath GitHub Pages
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
  },
});
