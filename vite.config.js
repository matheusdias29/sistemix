import { defineConfig } from 'vite'

export default defineConfig({
  assetsInclude: ['**/*.docx'],
  server: {
    port: Number(process.env.PORT) || 5173,
    strictPort: false,
  },
})
