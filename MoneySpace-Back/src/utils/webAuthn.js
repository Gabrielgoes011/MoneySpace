// ========================================
// WEBAUTHN (Face ID / passkey)
// ========================================
// Funções técnicas usadas pelo login com Face ID e pelo desbloqueio do app:
//   - descobre a origem e o domínio (rpID) do app a partir da requisição (só origens conhecidas)
//   - guarda o desafio num cookie httpOnly assinado, de uso único e com 5 minutos de vida
//   - gera as opções de entrada e confere a assinatura do aparelho com a chave pública guardada
// Não conhece regra de negócio: quem decide se o Face ID vale (2FA ligado, usuário certo) é o controller.

import jwt from 'jsonwebtoken';
import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { SEGREDO_ACESSO } from '../config/segredos.js';

const NOME_COOKIE_DESAFIO = 'desafioFaceId';
const DURACAO_DESAFIO_MS = 5 * 60 * 1000;
//tipo próprio no token: o verificaToken só aceita 'access', então este cookie não abre rota nenhuma
const TIPO_TOKEN_DESAFIO = 'desafio_faceid';

//#region => origem e domínio do app
//origens aceitas: o próprio endereço do back e as do CORS (o Vite em dev). A do pedido só vale se estiver na lista.
function configuracaoWebAuthn(req) {
  //1º passo: monta a lista de origens conhecidas
  const origemPropria = `${req.protocol}://${req.get('host')}`;
  const origensCors = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((origem) => origem.trim());
  const origens = [origemPropria, ...origensCors];

  //2º passo: a origem do pedido (o navegador manda no header Origin) define o domínio da passkey
  const origemPedido = req.get('origin');
  const origem = origens.includes(origemPedido) ? origemPedido : origemPropria;

  //retorna o domínio (sem porta) e as origens aceitas na conferência
  return { rpID: new URL(origem).hostname, origens };
}
//#endregion

//#region => desafio de uso único (cookie httpOnly assinado)
//opções do cookie: as mesmas dos cookies de sessão
function _opcoesCookie() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/'
  };
}

//guarda o desafio ligado ao usuário e à finalidade ('cadastro', 'login' ou 'desbloqueio')
function gravarDesafio(res, desafio, idUsuario, finalidade) {
  const tokenDesafio = jwt.sign(
    { type: TIPO_TOKEN_DESAFIO, desafio, idUsuario, finalidade },
    SEGREDO_ACESSO,
    { expiresIn: Math.floor(DURACAO_DESAFIO_MS / 1000) }
  );
  res.cookie(NOME_COOKIE_DESAFIO, tokenDesafio, { ..._opcoesCookie(), maxAge: DURACAO_DESAFIO_MS });
}

//lê e APAGA o desafio (uso único). Devolve null se não existir, expirou ou é de outro usuário/finalidade.
function lerDesafio(req, res, idUsuario, finalidade) {
  //1º passo: apaga já, para o mesmo desafio não servir duas vezes
  const tokenDesafio = req.cookies?.[NOME_COOKIE_DESAFIO];
  res.clearCookie(NOME_COOKIE_DESAFIO, _opcoesCookie());
  if (!tokenDesafio) {
    return null;
  }

  //2º passo: confere assinatura, validade, usuário e finalidade
  try {
    const conteudo = jwt.verify(tokenDesafio, SEGREDO_ACESSO);
    const mesmoUsuario = String(conteudo.idUsuario) === String(idUsuario);
    if (conteudo.type !== TIPO_TOKEN_DESAFIO || conteudo.finalidade !== finalidade || !mesmoUsuario) {
      return null;
    }
    return conteudo.desafio;
  } catch {
    return null;
  }
}
//#endregion

//#region => entrada com Face ID (login e desbloqueio)
//transportes ficam no banco como texto separado por vírgula ('internal,hybrid')
function lerTransportes(transportes) {
  return transportes ? String(transportes).split(',').filter(Boolean) : undefined;
}

//opções para o navegador pedir o Face ID, aceitando só as passkeys do usuário
async function gerarOpcoesEntrada(passkeys, rpID) {
  return generateAuthenticationOptions({
    rpID,
    userVerification: 'required',
    allowCredentials: passkeys.map((passkey) => ({
      id: passkey.credencial_id,
      transports: lerTransportes(passkey.transportes)
    }))
  });
}

//confere a resposta do aparelho. Devolve { valido, credencialId, contador }. Nunca lança erro.
async function conferirEntrada(resposta, desafio, passkeys, configuracao) {
  //1º passo: a resposta precisa ser de uma passkey do próprio usuário
  const passkeyUsada = passkeys.find((passkey) => passkey.credencial_id === resposta?.id);
  if (!passkeyUsada) {
    return { valido: false };
  }

  try {
    //2º passo: confere desafio, origem, domínio, assinatura e se o rosto/digital foi verificado
    const verificacao = await verifyAuthenticationResponse({
      response: resposta,
      expectedChallenge: desafio,
      expectedOrigin: configuracao.origens,
      expectedRPID: configuracao.rpID,
      requireUserVerification: true,
      credential: {
        id: passkeyUsada.credencial_id,
        publicKey: isoBase64URL.toBuffer(passkeyUsada.chave_publica),
        counter: Number(passkeyUsada.contador),
        transports: lerTransportes(passkeyUsada.transportes)
      }
    });

    return {
      valido: verificacao.verified,
      credencialId: passkeyUsada.credencial_id,
      contador: verificacao.authenticationInfo.newCounter
    };
  } catch {
    //resposta adulterada, de outra origem ou fora do formato: só não vale
    return { valido: false };
  }
}
//#endregion

//#region => exportação das funções
export {
  configuracaoWebAuthn,
  gravarDesafio,
  lerDesafio,
  lerTransportes,
  gerarOpcoesEntrada,
  conferirEntrada
}
//#endregion
