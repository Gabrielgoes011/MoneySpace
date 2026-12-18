// ========================================
// WEB PUSH (envio de notificações para os aparelhos)
// ========================================
// Função técnica genérica: não conhece lembrete nem fatura, só manda uma mensagem para uma inscrição.
// As chaves VAPID vêm do .env (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT).
// Sem as chaves, o push fica desligado e o resto do app funciona normalmente.

import { setVapidDetails, sendNotification } from 'web-push';

//serviço de push respondeu que a inscrição não existe mais (aparelho desinstalou ou bloqueou)
const STATUS_INSCRICAO_EXPIRADA = [404, 410];
//tempo máximo esperando o serviço de push responder
const TEMPO_LIMITE_ENVIO_MS = 10000;

let pushConfigurado = null;

//#region => configuração
//configura as chaves uma vez só e diz se o push está disponível
function pushDisponivel() {
  //1º passo: já tentou antes, devolve o resultado guardado
  if (pushConfigurado !== null) {
    return pushConfigurado;
  }

  //2º passo: sem as três variáveis o push fica desligado
  const chavePublica = process.env.VAPID_PUBLIC_KEY;
  const chavePrivada = process.env.VAPID_PRIVATE_KEY;
  const contato = process.env.VAPID_SUBJECT;

  if (!chavePublica || !chavePrivada || !contato) {
    pushConfigurado = false;
    return pushConfigurado;
  }

  //3º passo: a lib valida o formato das chaves e do contato
  try {
    setVapidDetails(contato, chavePublica, chavePrivada);
    pushConfigurado = true;
  } catch (error) {
    //só a mensagem da lib, nunca a chave
    console.error('❌ Chaves VAPID inválidas, lembretes desligados:', error.message);
    pushConfigurado = false;
  }

  return pushConfigurado;
}

//chave pública que o navegador usa para se inscrever (não é segredo)
function chavePublicaPush() {
  return pushDisponivel() ? process.env.VAPID_PUBLIC_KEY : null;
}
//#endregion

//#region => envio
//manda uma notificação. Devolve { enviado, expirada } e nunca lança erro (um aparelho com falha não para os outros).
//inscricao: { endpoint, chaveP256dh, chaveAuth } | conteudo: objeto que o sw.js lê | opcoes: { validadeSegundos, topico }
async function enviarPush(inscricao, conteudo, opcoes) {
  //sem as chaves configuradas o serviço de push recusaria o envio
  if (!pushDisponivel()) {
    return { enviado: false, expirada: false };
  }

  //1º passo: monta a inscrição no formato do navegador
  const inscricaoNavegador = {
    endpoint: inscricao.endpoint,
    keys: { p256dh: inscricao.chaveP256dh, auth: inscricao.chaveAuth }
  };

  try {
    //2º passo: envia (a validade evita lembrete velho chegando horas depois, com o celular sem rede)
    await sendNotification(inscricaoNavegador, JSON.stringify(conteudo), {
      TTL: opcoes.validadeSegundos,
      urgency: 'normal',
      topic: opcoes.topico,
      timeout: TEMPO_LIMITE_ENVIO_MS
    });

    return { enviado: true, expirada: false };

  } catch (error) {
    //3º passo: 404/410 = inscrição morta, quem chamou apaga do banco
    const expirada = STATUS_INSCRICAO_EXPIRADA.includes(error.statusCode);

    //só o status: a mensagem pode trazer o endpoint (é um endereço secreto do aparelho)
    if (!expirada) {
      console.error('❌ Falha ao enviar notificação push. Status:', error.statusCode ?? error.code ?? 'desconhecido');
    }

    return { enviado: false, expirada };
  }
}
//#endregion

//#region => exportação das funções
export {
  pushDisponivel,
  chavePublicaPush,
  enviarPush
}
//#endregion
