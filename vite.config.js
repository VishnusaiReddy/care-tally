import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        // Tesseract appends the language code and extension to its model directory.
        assetFileNames: ({ names }) => names.some((name) => /^(?:eng|hin|tel)\.traineddata\.gz$/u.test(name))
          ? 'assets/ocr/[name][extname]' : 'assets/[name]-[hash][extname]',
      },
    },
  },
})
