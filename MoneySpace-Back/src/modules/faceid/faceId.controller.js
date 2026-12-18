// ========================================
// CONTROLLER: FACE ID (PASSKEYS)
// ========================================
// Arquitetura de 2 camadas: o controller cuida de req/res E das regras de negócio; o SQL
// fica no repository. O login com Face ID fica no login.controller.js (ele grava a sessão).
//
// Autorização: tudo é do PRÓPRIO usuário logado (qualquer membro).
//   - listar e remover os aparelhos com Face ID
//   - cadastrar o Face ID: exige o 2FA ligado E o código atual do app (quem só tem a sessão não cadastra o rosto dele)
//   - desbloquear o app ao abrir: confere a assinatura do aparelho no servidor (não basta a tela dizer que passou)
//
// O Face ID é do usuário, então o cadastro só vale dentro da família dele: o dono do app olhando outra
// família (header x-familia-ativa) recebe 409. O front não manda o header nestas rotas.
// Regras de negócio ficam DENTRO de cada função (sem helper).

import speakeasy from 'speakeasy';
import { generateRegistrationOptions, verifyRegistrationResponse } from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import httpResponse from '../../utils/httpResponse.js';
import pgErrorHandler, { CODIGO_UNIQUE_VIOLATION } from '../../utils/pgErrorHandler.js';
import { decryptText } from '../../utils/crypto.js';
import {
  configuracaoWebAuthn,
  gravarDesafio,
  lerDesafio,
  lerTransportes,
  gerarOpcoesEntrada,
  conferirEntrada
} from '../../utils/webAuthn.js';
import { findUserById, listarPasskeysLogin, usarPasskeyLogin } from '../login/login.repositories.js';
import {
  listarPasskeysRepository,
  cadastrarPasskeyRepository,
  removerPasskeyRepository
} from './faceId.Repositories.js';

const NOME_APP = 'MoneySpace';
const REGEX_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

//#region => listar e remover
//resposta: { mfaAtivo, aparelhos[] } (sem a chave)
async function listarFaceId(req, res) {
  try {
    //1º passo: o Face ID é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para ver o seu Face ID.');
    }

    //2º passo: 2FA ligado (exigido para cadastrar) e os aparelhos
    const usuario = await findUserById(req.user.id);
    const passkeys = await listarPasskeysRepository(req.db, req.user.id);

    //retorna os aparelhos (o id da credencial vai para o front saber qual é ESTE aparelho)
    return httpResponse.success(res, 'Face ID listado com sucesso!', {
      mfaAtivo: !!usuario?.mfa_ativo,
      aparelhos: passkeys.map((passkey) => ({
        id: passkey.id_passkey,
        credencialId: passkey.credencial_id,
        aparelho: passkey.aparelho,
        dtCadastro: passkey.dt_cadastro,
        dtUltimoUso: passkey.dt_ultimo_uso
      }))
    });

  } catch (error) {
    console.error('Erro ao listar o Face ID na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao listar o Face ID.');
    return httpResponse.error(res, secureMessage);
  }
}

//params: { id } (id do Face ID)
async function removerFaceId(req, res) {
  try {
    //1º passo: o Face ID é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para remover o seu Face ID.');
    }

    //2º passo: recebe e valida o id
    const idPasskey = String(req.params.id ?? '');
    if (!REGEX_UUID.test(idPasskey)) {
      return httpResponse.validationError(res, 'Face ID inválido.');
    }

    //3º passo: apaga só se for do próprio usuário
    const apagados = await removerPasskeyRepository(req.db, req.user.id, idPasskey);
    if (apagados === 0) {
      return httpResponse.notFound(res, 'Face ID não encontrado.');
    }

    //retorna a confirmação
    return httpResponse.success(res, 'Face ID removido com sucesso!', { removido: true });

  } catch (error) {
    console.error('Erro ao remover o Face ID na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao remover o Face ID.');
    return httpResponse.error(res, secureMessage);
  }
}
//#endregion

//#region => cadastrar o Face ID neste aparelho
//body: { codigo } (código atual do app autenticador). Resposta: { opcoes } para o navegador criar a passkey.
async function opcoesCadastroFaceId(req, res) {
  try {
    //1º passo: o Face ID é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para ativar o seu Face ID.');
    }

    //2º passo: recebe os dados do body
    const dados = {
      codigo: req.body.codigo
    };

    //3º passo: o 2FA precisa estar ligado (é a reserva quando o Face ID não estiver disponível)
    const usuario = await findUserById(req.user.id);
    const segredo = usuario?.mfa_ativo ? decryptText(usuario.mfa_secreto) : null;
    if (!segredo) {
      return httpResponse.validationError(res, 'Ative o 2FA antes do Face ID. Ele é a reserva quando o Face ID não estiver disponível.');
    }

    //4º passo: confirma o código atual do app (a sessão sozinha não cadastra um rosto)
    const codigoValido = speakeasy.totp.verify({ secret: segredo, encoding: 'base32', token: String(dados.codigo ?? ''), window: 1 });
    if (!codigoValido) {
      return httpResponse.validationError(res, 'Código inválido. Verifique o app do autenticador.');
    }

    //5º passo: opções da passkey (só do aparelho, com o rosto/digital obrigatório, sem repetir aparelho já cadastrado)
    const passkeys = await listarPasskeysRepository(req.db, req.user.id);
    const configuracao = configuracaoWebAuthn(req);
    const opcoes = await generateRegistrationOptions({
      rpName: NOME_APP,
      rpID: configuracao.rpID,
      userName: usuario.email,
      userDisplayName: usuario.nome,
      userID: new TextEncoder().encode(usuario.id),
      attestationType: 'none',
      excludeCredentials: passkeys.map((passkey) => ({
        id: passkey.credencial_id,
        transports: lerTransportes(passkey.transportes)
      })),
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required'
      }
    });

    //6º passo: guarda o desafio no cookie de uso único
    gravarDesafio(res, opcoes.challenge, req.user.id, 'cadastro');

    //retorna as opções
    return httpResponse.success(res, 'Confirme com o Face ID.', { opcoes });

  } catch (error) {
    console.error('Erro ao preparar o cadastro do Face ID na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao preparar o Face ID.');
    return httpResponse.error(res, secureMessage);
  }
}

//body: { resposta, aparelho } (resposta do navegador ao criar a passkey)
async function cadastrarFaceId(req, res) {
  try {
    //1º passo: o Face ID é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para ativar o seu Face ID.');
    }

    //2º passo: recebe os dados do body
    const dados = {
      resposta: req.body.resposta,
      aparelho: req.body.aparelho
    };

    //3º passo: o desafio precisa ser deste usuário, para cadastro e ainda válido
    const desafio = lerDesafio(req, res, req.user.id, 'cadastro');
    if (!desafio) {
      return httpResponse.validationError(res, 'O cadastro demorou demais. Tente de novo.');
    }

    //4º passo: confere a resposta do aparelho (origem, domínio, desafio e rosto/digital verificado)
    const configuracao = configuracaoWebAuthn(req);
    let verificacao;
    try {
      verificacao = await verifyRegistrationResponse({
        response: dados.resposta,
        expectedChallenge: desafio,
        expectedOrigin: configuracao.origens,
        expectedRPID: configuracao.rpID,
        requireUserVerification: true
      });
    } catch {
      return httpResponse.validationError(res, 'Não foi possível confirmar o Face ID.');
    }
    if (!verificacao.verified) {
      return httpResponse.validationError(res, 'Não foi possível confirmar o Face ID.');
    }

    //5º passo: grava só a chave pública (a privada nunca sai do aparelho)
    const credencial = verificacao.registrationInfo.credential;
    const passkeyGravada = await cadastrarPasskeyRepository(req.db, req.user.id, {
      credencialId: credencial.id,
      chavePublica: isoBase64URL.fromBuffer(credencial.publicKey),
      contador: credencial.counter,
      transportes: (credencial.transports ?? []).join(',') || null,
      aparelho: String(dados.aparelho ?? '').trim().slice(0, 120) || null
    });

    //retorna o aparelho cadastrado e o id da credencial (o front guarda para saber que ESTE aparelho tem Face ID)
    return httpResponse.success(res, 'Face ID ativado com sucesso!', {
      aparelho: {
        id: passkeyGravada.id_passkey,
        credencialId: credencial.id,
        aparelho: passkeyGravada.aparelho,
        dtCadastro: passkeyGravada.dt_cadastro,
        dtUltimoUso: passkeyGravada.dt_ultimo_uso
      }
    }, 201);

  } catch (error) {
    console.error('Erro ao cadastrar o Face ID na etapa do controller:', error);

    //mesmo aparelho cadastrado duas vezes -> 409
    if (error.code === CODIGO_UNIQUE_VIOLATION) {
      return httpResponse.conflict(res, 'Este Face ID já está cadastrado.');
    }
    const secureMessage = pgErrorHandler(error, 'Erro ao cadastrar o Face ID.');
    return httpResponse.error(res, secureMessage);
  }
}
//#endregion

//#region => desbloquear o app ao abrir
//sem body. Resposta: { opcoes } para o navegador pedir o Face ID.
async function opcoesDesbloqueio(req, res) {
  try {
    //1º passo: chaves do usuário logado (pela função do login: o desbloqueio vale em qualquer família ativa)
    const passkeys = await listarPasskeysLogin(req.user.id);
    if (passkeys.length === 0) {
      return httpResponse.notFound(res, 'Nenhum Face ID cadastrado para esta conta.');
    }

    //2º passo: gera o desafio e guarda no cookie de uso único
    const configuracao = configuracaoWebAuthn(req);
    const opcoes = await gerarOpcoesEntrada(passkeys, configuracao.rpID);
    gravarDesafio(res, opcoes.challenge, req.user.id, 'desbloqueio');

    //retorna as opções
    return httpResponse.success(res, 'Confirme com o Face ID.', { opcoes });

  } catch (error) {
    console.error('Erro ao preparar o desbloqueio na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao preparar o Face ID.');
    return httpResponse.error(res, secureMessage);
  }
}

//body: { resposta }. Falha responde 400 (NÃO 401: o front derruba a sessão com 401).
async function desbloquear(req, res) {
  try {
    //recebe os dados do body
    const dados = {
      resposta: req.body.resposta
    };

    //1º passo: o desafio precisa ser deste usuário, para desbloqueio e ainda válido
    const desafio = lerDesafio(req, res, req.user.id, 'desbloqueio');
    if (!desafio) {
      return httpResponse.validationError(res, 'O Face ID demorou demais. Tente de novo.');
    }

    //2º passo: confere a assinatura com a chave pública guardada
    const passkeys = await listarPasskeysLogin(req.user.id);
    const resultado = await conferirEntrada(dados.resposta, desafio, passkeys, configuracaoWebAuthn(req));
    if (!resultado.valido) {
      return httpResponse.validationError(res, 'Não foi possível confirmar o Face ID.');
    }
    await usarPasskeyLogin(req.user.id, resultado.credencialId, resultado.contador);

    //retorna a confirmação
    return httpResponse.success(res, 'App desbloqueado!', { desbloqueado: true });

  } catch (error) {
    console.error('Erro ao desbloquear na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao confirmar o Face ID.');
    return httpResponse.error(res, secureMessage);
  }
}
//#endregion

//#region => exportação das funções
export {
  listarFaceId,
  removerFaceId,
  opcoesCadastroFaceId,
  cadastrarFaceId,
  opcoesDesbloqueio,
  desbloquear
}
//#endregion
