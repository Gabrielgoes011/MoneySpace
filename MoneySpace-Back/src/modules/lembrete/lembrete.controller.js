// ========================================
// CONTROLLER: LEMBRETES POR NOTIFICAÇÃO
// ========================================
// Arquitetura de 2 camadas: o controller cuida de req/res E das regras de negócio; o SQL
// fica no repository. O envio na hora marcada fica no lembrete.agendador.js.
//
// Autorização: tudo é do PRÓPRIO usuário logado (qualquer membro).
//   - ver e configurar os lembretes (ligado/desligado e até 4 horários)
//   - ativar e desativar um aparelho (inscrição de push do navegador)
//   - mandar uma notificação de teste para os próprios aparelhos
//
// O lembrete é do usuário, então só vale dentro da família dele: o dono do app olhando outra
// família (header x-familia-ativa) recebe 409 aqui. O front não manda o header nestas rotas.
// Regras de negócio ficam DENTRO de cada função (sem helper).

import httpResponse from '../../utils/httpResponse.js';
import pgErrorHandler from '../../utils/pgErrorHandler.js';
import { pushDisponivel, chavePublicaPush, enviarPush } from '../../utils/webPush.js';
import {
  buscarConfigRepository,
  salvarConfigRepository,
  listarInscricoesRepository,
  salvarInscricaoRepository,
  apagarInscricaoRepository,
  contarPendentesRepository
} from './lembrete.Repositories.js';

//horários sugeridos para quem ainda não configurou (o lembrete começa desligado)
const CONFIG_PADRAO = {
  ativo: false,
  horarioManha: '08:00',
  horarioAlmoco: '12:30',
  horarioTarde: '16:00',
  horarioNoite: '20:00'
};
//nome de cada horário nas mensagens de erro
const NOMES_HORARIOS = {
  horarioManha: 'manhã',
  horarioAlmoco: 'almoço',
  horarioTarde: 'tarde',
  horarioNoite: 'noite'
};
const REGEX_HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;
//o banco aceita até 23:29 (a janela de envio de 20 minutos não pode virar a meia-noite)
const HORARIO_LIMITE = '23:30';
//o servidor só manda push para os serviços dos navegadores (evita usar o back para chamar outro endereço)
const SERVICOS_PUSH_PERMITIDOS = ['fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com', 'push.apple.com'];
const TAMANHO_MAXIMO_ENDPOINT = 2048;
const REGEX_CHAVE_PUSH = /^[A-Za-z0-9_-]{16,200}={0,2}$/;
//teste só vale por 5 minutos (se o aparelho estiver sem rede, não chega horas depois)
const VALIDADE_TESTE_SEGUNDOS = 300;

//#region => ver os lembretes
//resposta: { config, pushDisponivel, chavePublica, aparelhos[] }
async function buscarLembretes(req, res) {
  try {
    //1º passo: o lembrete é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para ver os seus lembretes.');
    }

    //2º passo: busca a configuração e os aparelhos (em sequência: mesmo client da transação)
    const configEncontrada = await buscarConfigRepository(req.db, req.user.id);
    const inscricoes = await listarInscricoesRepository(req.db, req.user.id);

    //3º passo: quem nunca configurou recebe os horários sugeridos
    const config = configEncontrada
      ? {
        ativo: configEncontrada.ativo,
        horarioManha: configEncontrada.horario_manha,
        horarioAlmoco: configEncontrada.horario_almoco,
        horarioTarde: configEncontrada.horario_tarde,
        horarioNoite: configEncontrada.horario_noite
      }
      : CONFIG_PADRAO;

    //4º passo: devolve os aparelhos SEM o endpoint e as chaves (a tela só mostra nome e data)
    const aparelhos = inscricoes.map((inscricao) => ({
      id: inscricao.id_inscricao,
      aparelho: inscricao.aparelho,
      dtCadastro: inscricao.dt_cadastro
    }));

    //retorna os resultados da consulta em formato JSON
    return httpResponse.success(res, 'Lembretes carregados com sucesso!', {
      config,
      pushDisponivel: pushDisponivel(),
      chavePublica: chavePublicaPush(),
      aparelhos
    });

  } catch (error) {
    console.error('Erro ao buscar os lembretes na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao buscar os lembretes.');
    return httpResponse.error(res, secureMessage);
  }
}
//#endregion

//#region => configurar os lembretes
//body: { ativo, horarioManha, horarioAlmoco, horarioTarde, horarioNoite } (horário null ou '' = desligado)
async function configurarLembretes(req, res) {
  try {
    //1º passo: o lembrete é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para mexer nos seus lembretes.');
    }

    //2º passo: recebe os dados do body
    const dados = {
      ativo: req.body.ativo,
      horarioManha: req.body.horarioManha,
      horarioAlmoco: req.body.horarioAlmoco,
      horarioTarde: req.body.horarioTarde,
      horarioNoite: req.body.horarioNoite
    };

    //3º passo: ligado ou desligado é obrigatório
    if (typeof dados.ativo !== 'boolean') {
      return httpResponse.validationError(res, 'Informe se os lembretes ficam ligados ou desligados.');
    }

    //4º passo: cada horário é HH:MM até 23:29, ou vazio (horário desligado)
    const config = { ativo: dados.ativo };
    for (const campo of Object.keys(NOMES_HORARIOS)) {
      const horario = dados[campo] === null || dados[campo] === undefined ? '' : String(dados[campo]).trim();

      if (horario === '') {
        config[campo] = null;
        continue;
      }
      if (!REGEX_HORARIO.test(horario)) {
        return httpResponse.validationError(res, `Horário da ${NOMES_HORARIOS[campo]} inválido. Use HH:MM.`);
      }
      if (horario >= HORARIO_LIMITE) {
        return httpResponse.validationError(res, `O horário da ${NOMES_HORARIOS[campo]} precisa ser antes das 23:30.`);
      }
      config[campo] = horario;
    }

    //5º passo: dois horários iguais mandariam o mesmo lembrete duas vezes
    const horariosLigados = Object.keys(NOMES_HORARIOS).map((campo) => config[campo]).filter(Boolean);
    if (new Set(horariosLigados).size !== horariosLigados.length) {
      return httpResponse.validationError(res, 'Há dois horários iguais. Troque um deles ou desligue.');
    }

    //6º passo: ligado sem nenhum horário não faz sentido
    if (config.ativo && horariosLigados.length === 0) {
      return httpResponse.validationError(res, 'Escolha pelo menos um horário para ligar os lembretes.');
    }

    //7º passo: grava (cria na primeira vez)
    const configGravada = await salvarConfigRepository(req.db, req.user.id, config);

    //retorna a configuração gravada
    return httpResponse.success(res, 'Lembretes salvos com sucesso!', {
      config: {
        ativo: configGravada.ativo,
        horarioManha: configGravada.horario_manha,
        horarioAlmoco: configGravada.horario_almoco,
        horarioTarde: configGravada.horario_tarde,
        horarioNoite: configGravada.horario_noite
      }
    });

  } catch (error) {
    console.error('Erro ao salvar os lembretes na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao salvar os lembretes.');
    return httpResponse.error(res, secureMessage);
  }
}
//#endregion

//#region => ativar e desativar um aparelho
//body: { endpoint, chaveP256dh, chaveAuth, aparelho } (vem do pushManager.subscribe do navegador)
async function inscreverAparelho(req, res) {
  try {
    //1º passo: o lembrete é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para ativar os seus lembretes.');
    }

    //2º passo: sem as chaves VAPID no servidor não há como mandar notificação
    if (!pushDisponivel()) {
      return httpResponse.error(res, 'As notificações ainda não foram configuradas no servidor.', 503);
    }

    //3º passo: recebe os dados do body
    const dados = {
      endpoint: req.body.endpoint,
      chaveP256dh: req.body.chaveP256dh,
      chaveAuth: req.body.chaveAuth,
      aparelho: req.body.aparelho
    };

    //4º passo: o endpoint precisa ser https de um serviço de push conhecido
    const endpoint = String(dados.endpoint ?? '').trim();
    let enderecoPush;
    try {
      enderecoPush = new URL(endpoint);
    } catch {
      return httpResponse.validationError(res, 'Inscrição do aparelho inválida.');
    }
    const servicoConhecido = SERVICOS_PUSH_PERMITIDOS.some((servico) =>
      enderecoPush.hostname === servico || enderecoPush.hostname.endsWith(`.${servico}`));
    if (enderecoPush.protocol !== 'https:' || !servicoConhecido || endpoint.length > TAMANHO_MAXIMO_ENDPOINT) {
      return httpResponse.validationError(res, 'Este navegador usa um serviço de notificação não suportado.');
    }

    //5º passo: as duas chaves do navegador (base64 url)
    if (!REGEX_CHAVE_PUSH.test(String(dados.chaveP256dh ?? '')) || !REGEX_CHAVE_PUSH.test(String(dados.chaveAuth ?? ''))) {
      return httpResponse.validationError(res, 'Inscrição do aparelho inválida.');
    }

    //6º passo: nome do aparelho é só para a lista (opcional, até 120 caracteres)
    const nomeAparelho = String(dados.aparelho ?? '').trim().slice(0, 120) || null;

    //7º passo: grava (o mesmo aparelho de novo só troca as chaves)
    const inscricaoGravada = await salvarInscricaoRepository(req.db, req.user.id, {
      endpoint,
      chaveP256dh: dados.chaveP256dh,
      chaveAuth: dados.chaveAuth,
      aparelho: nomeAparelho
    });

    //retorna o aparelho gravado
    return httpResponse.success(res, 'Aparelho ativado com sucesso!', {
      aparelho: {
        id: inscricaoGravada.id_inscricao,
        aparelho: inscricaoGravada.aparelho,
        dtCadastro: inscricaoGravada.dt_cadastro
      }
    }, 201);

  } catch (error) {
    console.error('Erro ao ativar o aparelho na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao ativar o aparelho.');
    return httpResponse.error(res, secureMessage);
  }
}

//body: { endpoint }. Não existir mais também é sucesso (o objetivo é o aparelho parar de receber).
async function cancelarAparelho(req, res) {
  try {
    //1º passo: o lembrete é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para desativar os seus lembretes.');
    }

    //2º passo: recebe os dados do body
    const dados = {
      endpoint: req.body.endpoint
    };

    //3º passo: precisa do endereço do aparelho
    const endpoint = String(dados.endpoint ?? '').trim();
    if (!endpoint || endpoint.length > TAMANHO_MAXIMO_ENDPOINT) {
      return httpResponse.validationError(res, 'Aparelho não informado.');
    }

    //4º passo: apaga só se for do próprio usuário
    const apagados = await apagarInscricaoRepository(req.db, req.user.id, endpoint);

    //retorna se havia algo para apagar
    return httpResponse.success(res, 'Aparelho desativado com sucesso!', { removido: apagados > 0 });

  } catch (error) {
    console.error('Erro ao desativar o aparelho na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao desativar o aparelho.');
    return httpResponse.error(res, secureMessage);
  }
}
//#endregion

//#region => notificação de teste
//sem body. Resposta: { total, enviados, removidos } (removidos = aparelhos que não aceitam mais notificação)
async function testarNotificacao(req, res) {
  try {
    //1º passo: o lembrete é do usuário, só dentro da própria família
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para testar os seus lembretes.');
    }

    //2º passo: sem as chaves VAPID no servidor não há como mandar notificação
    if (!pushDisponivel()) {
      return httpResponse.error(res, 'As notificações ainda não foram configuradas no servidor.', 503);
    }

    //3º passo: precisa de pelo menos um aparelho ativado
    const inscricoes = await listarInscricoesRepository(req.db, req.user.id);
    if (inscricoes.length === 0) {
      return httpResponse.validationError(res, 'Nenhum aparelho ativado. Toque em "Ativar neste aparelho" primeiro.');
    }

    //4º passo: manda para cada aparelho, um de cada vez (a família tem poucos aparelhos)
    let enviados = 0;
    let removidos = 0;
    for (const inscricao of inscricoes) {
      const resultadoEnvio = await enviarPush(
        { endpoint: inscricao.endpoint, chaveP256dh: inscricao.chave_p256dh, chaveAuth: inscricao.chave_auth },
        {
          titulo: 'Teste do MoneySpace',
          corpo: 'Se você está vendo isto, os lembretes vão chegar neste aparelho.',
          url: '/perfil',
          tag: 'lembrete-teste'
        },
        { validadeSegundos: VALIDADE_TESTE_SEGUNDOS, topico: 'lembrete-teste' }
      );

      if (resultadoEnvio.enviado) {
        enviados++;
      }

      //5º passo: aparelho que não aceita mais notificação sai da lista
      if (resultadoEnvio.expirada) {
        removidos += await apagarInscricaoRepository(req.db, req.user.id, inscricao.endpoint);
      }
    }

    //retorna o resumo (200 mesmo sem envio: a remoção dos aparelhos mortos precisa ser gravada)
    return httpResponse.success(res, 'Teste enviado!', {
      total: inscricoes.length,
      enviados,
      removidos
    });

  } catch (error) {
    console.error('Erro ao enviar a notificação de teste na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao enviar a notificação de teste.');
    return httpResponse.error(res, secureMessage);
  }
}
//#endregion

//#region => número no ícone do app
//resposta: { pendentes } = lançamentos pendentes da fatura atual da família (cartão principal, fatura mais recente)
async function buscarPendentes(req, res) {
  try {
    //1º passo: o número é da família do usuário, nunca da que o dono do app está vendo
    const familiaAtivaPedida = String(req.headers['x-familia-ativa'] ?? '').trim().toLowerCase();
    if (familiaAtivaPedida && familiaAtivaPedida !== String(req.user.id_familia).toLowerCase()) {
      return httpResponse.conflict(res, 'Volte para a sua família para ver os pendentes.');
    }

    //2º passo: conta no banco
    const pendentes = await contarPendentesRepository(req.db);

    //retorna o número
    return httpResponse.success(res, 'Pendentes contados com sucesso!', { pendentes });

  } catch (error) {
    console.error('Erro ao contar os pendentes na etapa do controller:', error);
    const secureMessage = pgErrorHandler(error, 'Erro ao contar os pendentes.');
    return httpResponse.error(res, secureMessage);
  }
}
//#endregion

//#region => exportação das funções
export {
  buscarLembretes,
  buscarPendentes,
  configurarLembretes,
  inscreverAparelho,
  cancelarAparelho,
  testarNotificacao
}
//#endregion
