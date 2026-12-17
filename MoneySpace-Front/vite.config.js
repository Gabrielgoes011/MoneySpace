// Configuração do Vite (o "compilador" do projeto).
import http from 'http';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [
    react(),       // entende React/JSX
    tailwindcss(), // ativa o Tailwind (usado pelo HeroUI)
  ],
  server: {
    port: 5173,
    // Em dev, encaminha as chamadas /api para o backend (porta 3000, igual ao
    // PORT do .env.development), assim o front usa o mesmo caminho relativo
    // que em produção.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        // Uma conexão nova por chamada. Sem isso o proxy reaproveita uma conexão que o
        // back já fechou por ficar parada (o Node fecha depois de 5 s) e a chamada cai
        // com "ECONNRESET". Só afeta o desenvolvimento.
        agent: new http.Agent({ keepAlive: false }),
      },
    },
  },
  optimizeDeps: {
    // O HeroUI v3 puxa uma árvore grande de dependências (react-aria,
    // react-stately, etc.). Pré-declarar aqui ajuda o esbuild a otimizar
    // de forma mais estável e evita o travamento de memória no primeiro start.
    include: ['@heroui/react', 'react', 'react-dom', 'react-router-dom', 'axios'],
  },
});
