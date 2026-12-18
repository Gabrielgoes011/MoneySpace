// ========================================
// ROTAS: LEMBRETES POR NOTIFICAÇÃO
// ========================================
// Ordem obrigatória: verificaToken -> rlsMiddleware (precisa do req.user) -> controller.
// Tudo é do próprio usuário logado.

import { Router } from 'express';
import verificaToken from '../../middleware/auth/verificaToken.js';
import { rlsMiddleware } from '../../middleware/rlsMiddleware.js';
import { testePushLimiter } from '../../middleware/rateLimiter.js';
import {
  buscarLembretes,
  buscarPendentes,
  configurarLembretes,
  inscreverAparelho,
  cancelarAparelho,
  testarNotificacao
} from './lembrete.controller.js';

const router = Router();

// Rotas para lembretes
router.get('/lembretes', verificaToken, rlsMiddleware, buscarLembretes);
//resposta: { config, pushDisponivel, chavePublica, aparelhos }

router.get('/lembretes/pendentes', verificaToken, rlsMiddleware, buscarPendentes);
//resposta: { pendentes } (número no ícone do app)

router.post('/lembretes/configurar', verificaToken, rlsMiddleware, configurarLembretes);
//body: { ativo, horarioManha, horarioAlmoco, horarioTarde, horarioNoite } (horário null = desligado)

router.post('/lembretes/inscrever', verificaToken, rlsMiddleware, inscreverAparelho);
//body: { endpoint, chaveP256dh, chaveAuth, aparelho }

router.post('/lembretes/cancelar', verificaToken, rlsMiddleware, cancelarAparelho);
//body: { endpoint }

router.post('/lembretes/testar', testePushLimiter, verificaToken, rlsMiddleware, testarNotificacao);
//sem body. Limite de envios por IP (testePushLimiter)

export default router;
