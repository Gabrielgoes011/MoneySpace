// ========================================
// ROTAS: FACE ID (PASSKEYS)
// ========================================
// Ordem obrigatória: verificaToken -> rlsMiddleware (precisa do req.user) -> controller.
// O desbloqueio não usa o rlsMiddleware: lê as chaves pela função do login (vale em qualquer família ativa).
// O login com Face ID fica em login.routes.js (/login/faceid/*).

import { Router } from 'express';
import verificaToken from '../../middleware/auth/verificaToken.js';
import { rlsMiddleware } from '../../middleware/rlsMiddleware.js';
import { twoFactorLimiter } from '../../middleware/rateLimiter.js';
import {
  listarFaceId,
  removerFaceId,
  opcoesCadastroFaceId,
  cadastrarFaceId,
  opcoesDesbloqueio,
  desbloquear
} from './faceId.controller.js';

const router = Router();

// Rotas do Face ID
router.get('/faceid', verificaToken, rlsMiddleware, listarFaceId);
//resposta: { mfaAtivo, aparelhos }

router.post('/faceid/cadastro/opcoes', verificaToken, twoFactorLimiter, rlsMiddleware, opcoesCadastroFaceId);
//body: { codigo } (código atual do app autenticador). Resposta: { opcoes }

router.post('/faceid/cadastrar', verificaToken, twoFactorLimiter, rlsMiddleware, cadastrarFaceId);
//body: { resposta, aparelho }

router.post('/faceid/remover/:id', verificaToken, rlsMiddleware, removerFaceId);
//params: { id }

router.post('/faceid/desbloqueio/opcoes', verificaToken, twoFactorLimiter, opcoesDesbloqueio);
//sem body. Resposta: { opcoes }

router.post('/faceid/desbloquear', verificaToken, twoFactorLimiter, desbloquear);
//body: { resposta }

export default router;
