import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const backendTarget=process.env.VITE_BACKEND_URL || 'http://localhost:5100'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: backendTarget, changeOrigin: true },
    },
  },
})
