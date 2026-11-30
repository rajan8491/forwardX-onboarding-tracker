import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'ONBOARDIQ_')

  return {
    plugins: [react(), tailwindcss()],
    server: {
      proxy: { '/api/v1': env.ONBOARDIQ_API_TARGET || 'http://localhost:5000' },
    },
  }
})
