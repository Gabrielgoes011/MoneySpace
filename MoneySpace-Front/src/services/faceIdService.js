// Consumo da API do Face ID (passkeys) do próprio usuário.
//   GET  /faceid                     -> { mfaAtivo, aparelhos }
//   POST /faceid/cadastro/opcoes     body { codigo } -> { opcoes }
//   POST /faceid/cadastrar           body { resposta, aparelho } -> { aparelho }
//   POST /faceid/remover/:id
//   POST /faceid/desbloqueio/opcoes  -> { opcoes }
//   POST /faceid/desbloquear         body { resposta }
//   POST /login/faceid/opcoes        body { email, senha } -> { opcoes }
//   POST /login/faceid               body { email, senha, resposta } -> { usuario }
import api from './api';

// Extrai a mensagem do backend ({ success:false, message }) e o status (404 = sem Face ID no servidor).
const comMensagem = (erro) => {
  const falha = new Error(erro.response?.data?.message || 'Não foi possível concluir a operação.');
  falha.status = erro.response?.status;
  throw falha;
};

export async function listarFaceId() {
  return api.get('/faceid').then((r) => r.data.data).catch(comMensagem);
}

export async function opcoesCadastroFaceId(codigo) {
  return api.post('/faceid/cadastro/opcoes', { codigo }).then((r) => r.data.data.opcoes).catch(comMensagem);
}

export async function cadastrarFaceId(resposta, aparelho) {
  return api.post('/faceid/cadastrar', { resposta, aparelho }).then((r) => r.data.data.aparelho).catch(comMensagem);
}

export async function removerFaceId(id) {
  return api.post(`/faceid/remover/${id}`).then((r) => r.data.data).catch(comMensagem);
}

export async function opcoesDesbloqueio() {
  return api.post('/faceid/desbloqueio/opcoes').then((r) => r.data.data.opcoes).catch(comMensagem);
}

export async function desbloquearComFaceId(resposta) {
  return api.post('/faceid/desbloquear', { resposta }).then((r) => r.data.data).catch(comMensagem);
}

export async function opcoesLoginFaceId(email, senha) {
  return api.post('/login/faceid/opcoes', { email, senha }).then((r) => r.data.data.opcoes).catch(comMensagem);
}

export async function entrarComFaceId(email, senha, resposta) {
  return api.post('/login/faceid', { email, senha, resposta }).then((r) => r.data.data.usuario).catch(comMensagem);
}
