// ========================================
// AGENDADOR: LEMBRETES NA HORA MARCADA
// ========================================
// Roda dentro do próprio back (iniciado no server.js depois do listen), a cada minuto.
// Quem decide QUEM recebe e QUANDO é o banco (fn_lembrete_reservar_envios), com o relógio
// do banco em America/Sao_Paulo: o relógio do container pode estar fora de hora.
// A função já reserva o envio do dia, então reiniciar o servidor não repete lembrete.
// Sem chaves VAPID no .env o agendador não liga.

import { pool } from '../../config/configDb.js';
import { pushDisponivel, enviarPush } from '../../utils/webPush.js';
import {
  reservarEnviosRepository,
  removerInscricaoExpiradaRepository
} from './lembrete.Repositories.js';

const INTERVALO_MS = 60 * 1000;
//lembrete que não chegou em 1 hora (aparelho sem rede) é descartado pelo serviço de push
const VALIDADE_LEMBRETE_SEGUNDOS = 60 * 60;
//tocar no lembrete abre a fatura atual já com o formulário de lançar gasto
const URL_LEMBRETE = '/faturas?lancar=1';
//o que aparece na notificação de cada horário
const MENSAGENS_LEMBRETE = {
  manha: { titulo: 'Bom dia! Já lançou tudo?', corpo: 'Confira se ficou algum gasto de ontem sem lançar.' },
  almoco: { titulo: 'Gastou algo hoje de manhã?', corpo: 'Lance agora, leva poucos segundos.' },
  tarde: { titulo: 'Algum gasto à tarde?', corpo: 'Lance agora para não esquecer.' },
  noite: { titulo: 'Fechando o dia', corpo: 'Lance os gastos de hoje antes de dormir.' }
};

let rodadaEmAndamento = false;
let ultimoCodigoErro = null;

//#region => rodada do agendador
//uma rodada: pega os envios do minuto, manda e limpa os aparelhos que não existem mais
async function _executarRodada() {
  //1º passo: rodada anterior ainda mandando (serviço de push lento), pula esta
  if (rodadaEmAndamento) {
    return;
  }
  rodadaEmAndamento = true;

  try {
    //2º passo: o banco reserva e devolve um item por aparelho
    const envios = await reservarEnviosRepository(pool);

    //3º passo: manda um de cada vez
    for (const envio of envios) {
      const mensagem = MENSAGENS_LEMBRETE[envio.periodo_envio];
      const resultadoEnvio = await enviarPush(
        { endpoint: envio.push_endpoint, chaveP256dh: envio.push_p256dh, chaveAuth: envio.push_auth },
        {
          titulo: mensagem.titulo,
          corpo: mensagem.corpo,
          url: URL_LEMBRETE,
          tag: `lembrete-${envio.periodo_envio}`,
          //número no ícone: os pendentes, e no mínimo 1 para o lembrete ficar visível até abrir o app
          selo: Math.max(envio.pendentes ?? 0, 1)
        },
        { validadeSegundos: VALIDADE_LEMBRETE_SEGUNDOS, topico: `lembrete-${envio.periodo_envio}` }
      );

      //4º passo: aparelho que não aceita mais notificação sai do banco
      if (resultadoEnvio.expirada) {
        await removerInscricaoExpiradaRepository(pool, envio.push_endpoint);
      }
    }

    //deu certo: o próximo erro volta a aparecer no log
    ultimoCodigoErro = null;

  } catch (error) {
    //só o código, e uma vez por tipo de erro (sem encher o log a cada minuto)
    const codigoErro = error.code || 'erro';
    if (codigoErro !== ultimoCodigoErro) {
      ultimoCodigoErro = codigoErro;
      const dicas = {
        '42883': ' (migration-009-lembretes.sql não aplicada?)',
        '42703': ' (migration-010-faceid-selo.sql não aplicada?)'
      };
      const dica = dicas[codigoErro] ?? '';
      console.error(`❌ Agendador de lembretes falhou: ${codigoErro}${dica}`);
    }
  } finally {
    rodadaEmAndamento = false;
  }
}
//#endregion

//#region => início do agendador
//liga o agendador. Devolve true se ligou (o banner do server.js mostra o estado).
function iniciarAgendadorLembretes() {
  //1º passo: sem chaves VAPID ou sem banco não há o que mandar
  if (!pushDisponivel() || !process.env.DATABASE_URL) {
    return false;
  }

  //2º passo: uma rodada já (pega o horário em andamento se o servidor acabou de reiniciar) e depois a cada minuto
  _executarRodada();
  setInterval(_executarRodada, INTERVALO_MS);

  return true;
}
//#endregion

//#region => exportação das funções
export {
  iniciarAgendadorLembretes
}
//#endregion
