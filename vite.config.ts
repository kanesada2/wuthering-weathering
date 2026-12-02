import { defineConfig } from 'vite';

export default defineConfig({
  root: 'web',
  base: './',
  // WSL2 から Windows のブラウザ・スマホ実機で開けるよう全インターフェースで待ち受ける
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  build: { outDir: '../dist', emptyOutDir: true },
  test: { root: '.', include: ['core/**/*.test.ts', 'npc/**/*.test.ts'] },
} as any);
