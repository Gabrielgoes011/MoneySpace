// Notificações push NESTE aparelho: suporte, permissão e inscrição no service worker.
// O service worker só é registrado no app publicado (build), então no `npm run dev` não há push.

// O navegador tem tudo o que o push precisa?
export function pushSuportado() {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

// iPhone/iPad (o iPadOS se apresenta como Mac, mas tem toque)
export function ehIos() {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// Aberto pelo ícone da tela de início (no iPhone, só assim o push funciona)
export function appInstalado() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
}

// 'granted' | 'denied' | 'default' | 'indisponivel'
export function permissaoAtual() {
  return pushSuportado() ? Notification.permission : 'indisponivel';
}

// Registro do service worker, sem ficar esperando para sempre quando ele não existe (modo dev)
async function registroDoApp() {
  const registro = await navigator.serviceWorker.getRegistration();
  if (!registro) {
    throw new Error('As notificações só funcionam no app publicado (o modo de desenvolvimento não tem service worker).');
  }
  return navigator.serviceWorker.ready;
}

// Inscrição atual deste aparelho (null se não ativou)
export async function inscricaoAtual() {
  if (!pushSuportado()) return null;
  const registro = await navigator.serviceWorker.getRegistration();
  if (!registro) return null;
  return registro.pushManager.getSubscription();
}

// A chave pública VAPID vem em base64 url; o navegador quer os bytes.
function chaveParaBytes(chaveBase64Url) {
  const preenchimento = '='.repeat((4 - (chaveBase64Url.length % 4)) % 4);
  const base64 = (chaveBase64Url + preenchimento).replace(/-/g, '+').replace(/_/g, '/');
  const texto = window.atob(base64);
  return Uint8Array.from(texto, (caractere) => caractere.charCodeAt(0));
}

// Nome curto para a lista de aparelhos ("Chrome no Android", "Safari no iPhone")
export function nomeDoAparelho() {
  const agente = navigator.userAgent;
  const sistema = /iPhone/.test(agente) ? 'iPhone'
    : /iPad/.test(agente) || ehIos() ? 'iPad'
      : /Android/.test(agente) ? 'Android'
        : /Windows/.test(agente) ? 'Windows'
          : /Mac OS X/.test(agente) ? 'Mac'
            : /Linux/.test(agente) ? 'Linux' : 'aparelho';
  const navegador = /Edg\//.test(agente) ? 'Edge'
    : /Firefox\//.test(agente) ? 'Firefox'
      : /Chrome\//.test(agente) ? 'Chrome'
        : /Safari\//.test(agente) ? 'Safari' : 'Navegador';
  return `${navegador} no ${sistema}`;
}

// Pede a permissão (precisa vir de um toque do usuário) e inscreve o aparelho.
// Devolve o que o back espera em POST /lembretes/inscrever.
export async function ativarPushNeste(chavePublica) {
  if (!pushSuportado()) {
    throw new Error('Este navegador não recebe notificações.');
  }

  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') {
    throw new Error('As notificações foram bloqueadas. Libere nas configurações do navegador e tente de novo.');
  }

  const registro = await registroDoApp();
  // inscrição feita com outra chave (troca das chaves VAPID) não serve mais: refaz
  const existente = await registro.pushManager.getSubscription();
  if (existente) await existente.unsubscribe();

  const inscricao = await registro.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: chaveParaBytes(chavePublica),
  });
  const json = inscricao.toJSON();

  return {
    endpoint: json.endpoint,
    chaveP256dh: json.keys?.p256dh,
    chaveAuth: json.keys?.auth,
    aparelho: nomeDoAparelho(),
  };
}

// Cancela a inscrição deste aparelho. Devolve o endpoint para o back apagar (ou null).
export async function desativarPushNeste() {
  const inscricao = await inscricaoAtual();
  if (!inscricao) return null;
  const { endpoint } = inscricao;
  await inscricao.unsubscribe();
  return endpoint;
}
