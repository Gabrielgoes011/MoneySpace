// ========================================
// APP EXPRESS (configuração central)
// ========================================
// Monta a aplicação: middlewares globais, CORS e registro das rotas.
// O server.js apenas importa este `app` e sobe a porta.

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import fs from 'fs';

//importa as rotas de cada módulo (cada módulo exporta um Router)
import healthRoutes from '../routes/health.routes.js';
import loginRoutes from './login/login.routes.js';
import familiaRoutes from './cadastros/familia/cadFamilia.routes.js';
import usuarioRoutes from './cadastros/usuario/cadUsuario.routes.js';
import categoriaRoutes from './cadastros/categoria/cadCategoria.routes.js';
import cartaoRoutes from './cadastros/cartao/cadCartao.routes.js';
import dashboardRoutes from './dashboard/dashboard.routes.js';
import faturaRoutes from './fatura/fatura.routes.js';
import relatoriosRoutes from './relatorios/relatorios.routes.js';
import rateioRoutes from './rateio/rateio.routes.js';
import lembreteRoutes from './lembrete/lembrete.routes.js';
import faceIdRoutes from './faceid/faceId.routes.js';

import httpResponse from '../utils/httpResponse.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Caminho do front compilado (gerado por `npm run build` no front e servido
// por este mesmo app em produção). Sobe de src/modules → src → raiz do back →
// raiz do monorepo → MoneySpace-Front/dist.
const FRONT_DIST = resolve(__dirname, '../../../MoneySpace-Front/dist');

const app = express();

// Atrás de proxy (Nginx, Vercel, Cloudflare) o IP real vem no X-Forwarded-For.
app.set('trust proxy', 1);

// ── CORS ──────────────────────────────────────────────────────────────────
// Libera o front (Vite em http://localhost:5173) a chamar a API.
// Em produção, troque pela(s) origem(ns) real(is) via CORS_ORIGIN no .env.
// Cabeçalhos de segurança (CSP, HSTS, nosniff, etc.) com as opções padrão do helmet.
// A CSP vale para o front servido pelo back (produção). Se algo for bloqueado, ver o console do navegador.
// upgrade-insecure-requests (troca http por https) só em produção: em localhost (http) quebraria os recursos.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
    },
  },
}));

const origins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim());

app.use(
  cors({
    origin: origins,
    credentials: true, // permite envio de cookies (ex.: refresh token)
  })
);

// ── Parsers ─────────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// ── RLS (Row-Level Security) ─────────────────────────────────────────────────
// NÃO é global: o RLS depende de req.user (definido pelo verificaToken), então
// é aplicado POR ROTA, depois do verificaToken (ver conta.routes.js). Aplicar
// aqui globalmente rodaria antes do token e não teria req.user.

// ── Rotas da API ────────────────────────────────────────────────────────────
// Tudo sob /api para não conflitar com o front servido na raiz (/).
// Dados financeiros: nenhuma resposta da API pode ficar guardada em cache (navegador, proxy ou CDN).
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.use('/api/health', healthRoutes);
app.use('/api', loginRoutes);
app.use('/api', familiaRoutes);
app.use('/api', usuarioRoutes);
app.use('/api', categoriaRoutes);
app.use('/api', cartaoRoutes);
app.use('/api', dashboardRoutes);
app.use('/api', faturaRoutes);
app.use('/api', relatoriosRoutes);
app.use('/api', rateioRoutes);
app.use('/api', lembreteRoutes);
app.use('/api', faceIdRoutes);

// Ping da API (confirma que o backend respondeu).
app.get('/api', (req, res) =>
  httpResponse.success(res, 'API do MoneySpace no ar 🚀', { versao: '1.0.0' })
);

// 404 para rotas de API não encontradas (não cai no fallback do SPA).
app.use('/api', (req, res) => httpResponse.notFound(res, 'Rota não encontrada.'));

// ── Front compilado (SPA) ─────────────────────────────────────────────────
// Serve os arquivos estáticos do build do front e faz fallback para o
// index.html em qualquer rota que não seja /api, para o React Router cuidar
// do roteamento no cliente. Só ativa se o dist existir (em dev local sem
// build, o front roda pelo Vite em :5173 e isto fica inerte).
if (fs.existsSync(FRONT_DIST)) {
  // Cache: os arquivos de /assets têm o hash no nome (index-AbC123.js), então nunca mudam com o mesmo nome:
  // o navegador pode guardar por 1 ano sem perguntar nada ao servidor. O index.html, o sw.js e o manifest
  // NÃO têm hash: "no-cache" faz o navegador conferir (304, resposta curtinha) e pegar a versão nova do deploy.
  app.use(express.static(FRONT_DIST, {
    setHeaders: (res, caminhoDoArquivo) => {
      const ehAssetComHash = caminhoDoArquivo.replace(/\\/g, '/').includes('/assets/');
      res.setHeader('Cache-Control', ehAssetComHash ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  }));

  app.get('*', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(resolve(FRONT_DIST, 'index.html'));
  });
} else {
  // Sem build do front: responde algo útil na raiz em vez de 404 seco.
  app.get('/', (req, res) =>
    httpResponse.success(res, 'MoneySpace API no ar. Front não compilado (sem dist).', {
      dica: 'Rode `npm run build` no front ou use o Vite em dev (:5173).',
    })
  );
  app.use((req, res) => httpResponse.notFound(res, 'Rota não encontrada.'));
}

// ── Handler de erros ─────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('❌ Erro não tratado:', err.message);
  return httpResponse.error(res, 'Erro interno do servidor.');
});

export default app;
