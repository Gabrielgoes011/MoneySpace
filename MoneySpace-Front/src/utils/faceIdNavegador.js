// Face ID (passkey) NESTE aparelho: suporte, pedido ao sistema e a marca de "este aparelho tem Face ID".
// A marca fica no localStorage só para saber QUANDO oferecer o Face ID. Quem decide se vale é o servidor,
// que confere a assinatura com a chave pública guardada no banco.
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';

const CHAVE_APARELHO = 'faceid:aparelho';

// Acabou de entrar (login) ou de desbloquear nesta abertura do app: a tela de bloqueio não aparece de novo.
// Fica só na memória: fechar e abrir o app pede o Face ID outra vez.
let desbloqueado = false;
export function marcarDesbloqueado() { desbloqueado = true; }
export function desbloqueadoAgora() { return desbloqueado; }

// O navegador sabe usar passkey?
export function faceIdSuportado() {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
}

// Este aparelho tem um leitor do próprio aparelho (Face ID, Touch ID, digital, Windows Hello)?
export async function leitorDisponivel() {
  if (!faceIdSuportado()) return false;
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

// Marca deste aparelho: { idUsuario, email, credencialId } ou null
export function lerFaceIdDoAparelho() {
  try {
    const bruto = localStorage.getItem(CHAVE_APARELHO);
    return bruto ? JSON.parse(bruto) : null;
  } catch {
    return null;
  }
}

export function salvarFaceIdDoAparelho(marca) {
  localStorage.setItem(CHAVE_APARELHO, JSON.stringify(marca));
}

export function limparFaceIdDoAparelho() {
  localStorage.removeItem(CHAVE_APARELHO);
}

// Este aparelho tem Face ID para este e-mail ou usuário?
export function aparelhoTemFaceId({ email, idUsuario }) {
  const marca = lerFaceIdDoAparelho();
  if (!marca || !faceIdSuportado()) return false;
  if (idUsuario) return marca.idUsuario === idUsuario;
  return String(marca.email ?? '').toLowerCase() === String(email ?? '').trim().toLowerCase();
}

// Cancelou, demorou ou o sistema recusou: o usuário só não confirmou (não é erro do app).
export function foiCancelado(erro) {
  return erro?.name === 'NotAllowedError' || erro?.name === 'AbortError';
}

// Pede o Face ID para entrar (login ou desbloqueio). Devolve a resposta para o servidor conferir.
export async function pedirFaceId(opcoes) {
  return startAuthentication({ optionsJSON: opcoes });
}

// Cria a passkey deste aparelho (cadastro). Devolve a resposta para o servidor conferir e guardar.
export async function criarFaceId(opcoes) {
  return startRegistration({ optionsJSON: opcoes });
}

// Nome que aparece na lista ("Face ID" no iPhone, "Touch ID" no Mac, "Windows Hello" no PC)
export function nomeDoLeitor() {
  const agente = navigator.userAgent;
  if (/iPhone|iPad/.test(agente) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'Face ID';
  if (/Mac OS X/.test(agente)) return 'Touch ID';
  if (/Windows/.test(agente)) return 'Windows Hello';
  return 'Biometria';
}
