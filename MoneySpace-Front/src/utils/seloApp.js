// Número no ícone do app (bolinha vermelha, como a do WhatsApp).
// Conta os lançamentos pendentes da fatura atual. No iPhone só aparece com o app instalado e as
// notificações liberadas. Com o app fechado, quem atualiza é o lembrete (sw.js), que mostra no mínimo 1.
import { buscarPendentes } from '../services/lembreteService';

// Mostra o número (0 apaga a bolinha). Navegador sem suporte: não faz nada.
export async function definirSelo(numero) {
  if (typeof navigator === 'undefined' || !('setAppBadge' in navigator)) return;
  try {
    if (numero > 0) await navigator.setAppBadge(numero);
    else await navigator.clearAppBadge();
  } catch {
    // sem permissão de notificação: o sistema recusa, e está tudo bem
  }
}

// Busca os pendentes no servidor e atualiza a bolinha. Falha silenciosa (é só um enfeite).
export function atualizarSelo() {
  if (typeof navigator === 'undefined' || !('setAppBadge' in navigator)) return Promise.resolve();
  return buscarPendentes().then(definirSelo).catch(() => {});
}
