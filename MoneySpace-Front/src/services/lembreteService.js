// Consumo da API de lembretes (do próprio usuário logado).
//   GET  /lembretes            -> { config, pushDisponivel, chavePublica, aparelhos }
//   POST /lembretes/configurar body { ativo, horarioManha, horarioAlmoco, horarioTarde, horarioNoite }
//   POST /lembretes/inscrever  body { endpoint, chaveP256dh, chaveAuth, aparelho }
//   POST /lembretes/cancelar   body { endpoint }
//   POST /lembretes/testar     -> { total, enviados, removidos }
//   GET  /lembretes/pendentes  -> { pendentes }
import api from './api';

// Extrai a mensagem do backend ({ success:false, message }) para o toast.
const comMensagem = (erro) => {
  throw new Error(erro.response?.data?.message || 'Não foi possível concluir a operação.');
};

export async function buscarLembretes() {
  return api.get('/lembretes').then((r) => r.data.data).catch(comMensagem);
}

export async function salvarLembretes(config) {
  return api.post('/lembretes/configurar', config).then((r) => r.data.data.config).catch(comMensagem);
}

export async function inscreverAparelho(inscricao) {
  return api.post('/lembretes/inscrever', inscricao).then((r) => r.data.data.aparelho).catch(comMensagem);
}

export async function cancelarAparelho(endpoint) {
  return api.post('/lembretes/cancelar', { endpoint }).then((r) => r.data.data).catch(comMensagem);
}

// Lançamentos pendentes da fatura atual (número no ícone do app)
export async function buscarPendentes() {
  return api.get('/lembretes/pendentes').then((r) => r.data.data.pendentes).catch(comMensagem);
}

// O servidor espera a resposta do serviço de push de cada aparelho: prazo maior que o padrão de 10 s.
export async function enviarTeste() {
  return api.post('/lembretes/testar', null, { timeout: 30000 }).then((r) => r.data.data).catch(comMensagem);
}
