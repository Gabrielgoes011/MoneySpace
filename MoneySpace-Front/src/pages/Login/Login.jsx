// ========================================
// PÁGINA DE LOGIN
// ========================================
// Usa componentes do HeroUI v3: Card, InputGroup, Button, Separator e toast.
// Chama a API e, se der certo, guarda o perfil com login() do AuthContext (o token vai só no cookie).
// Com a verificação em duas etapas (2FA) ligada, o login tem dois passos: e-mail e senha, depois o código do autenticador.

import { useState } from 'react';
import { Card, InputGroup, Button, toast } from '@heroui/react';
import { FiLayers, FiMail, FiLock, FiEye, FiEyeOff, FiShield, FiSmartphone } from 'react-icons/fi';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import { opcoesLoginFaceId, entrarComFaceId } from '../../services/faceIdService';
import {
  aparelhoTemFaceId,
  limparFaceIdDoAparelho,
  pedirFaceId,
  foiCancelado,
  nomeDoLeitor
} from '../../utils/faceIdNavegador';

function Login() {
  const { login } = useAuth();

  // Guardam o que o usuário digita
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [carregando, setCarregando] = useState(false);

  // 2FA: com a verificação em duas etapas ligada, o back só grava a sessão depois do código do autenticador
  const [pedirCodigo, setPedirCodigo] = useState(false);
  const [codigo, setCodigo] = useState('');

  // Face ID no lugar do código: só neste aparelho, se ele tiver o Face ID ativado para este e-mail
  const [usandoFaceId, setUsandoFaceId] = useState(false);
  const [opcoesFaceId, setOpcoesFaceId] = useState(null);
  const leitor = nomeDoLeitor();

  // Sem Face ID (removido em outro aparelho, cancelado, erro): cai no código do app
  const usarCodigo = (aviso) => {
    setUsandoFaceId(false);
    setOpcoesFaceId(null);
    setPedirCodigo(true);
    if (aviso) toast.warning(aviso);
  };

  // Pede o Face ID com as opções já buscadas e entra se o servidor confirmar a assinatura
  const confirmarFaceId = async (opcoes) => {
    setCarregando(true);
    try {
      const resposta = await pedirFaceId(opcoes);
      // o desafio vale uma vez só: uma nova tentativa busca outro
      setOpcoesFaceId(null);
      const usuario = await entrarComFaceId(email, senha, resposta);
      login(usuario);
      toast.success(`Bem-vindo de volta, ${usuario.nome}!`);
    } catch (falha) {
      // cancelou ou o sistema pediu um toque: fica na tela do Face ID com o botão para tentar de novo
      if (!foiCancelado(falha)) toast.danger(falha.message);
    } finally {
      setCarregando(false);
    }
  };

  // Busca o desafio no servidor (confere e-mail e senha de novo) e já tenta o Face ID
  const iniciarFaceId = async () => {
    setUsandoFaceId(true);
    setCarregando(true);
    try {
      const opcoes = await opcoesLoginFaceId(email, senha);
      setOpcoesFaceId(opcoes);
      await confirmarFaceId(opcoes);
    } catch (falha) {
      // 404 = o Face ID deste aparelho foi removido no servidor: esquece a marca e usa o código
      if (falha.status === 404) limparFaceIdDoAparelho();
      usarCodigo(falha.message);
    } finally {
      setCarregando(false);
    }
  };

  const entrar = (credenciais) => {
    setCarregando(true);

    // Promise do login: faz a chamada (o cookie httpOnly já vem na resposta) e guarda o perfil.
    // O usuário retornado alimenta a mensagem de sucesso do toast.
    const promessaLogin = api
      .post('/login', credenciais)
      .then((resposta) => {
        // O backend responde { success, message, data: { usuario, requires2fa? } }; o token fica só no cookie
        const { usuario, requires2fa } = resposta.data.data;

        // Com 2FA ligado o cookie AINDA NÃO existe: não pode "logar" aqui, senão o app abre,
        // a primeira chamada volta 401 e a tela volta para o login. Pede o código antes.
        // Aparelho com Face ID para este e-mail: o rosto entra no lugar do código.
        if (requires2fa && aparelhoTemFaceId({ email: credenciais.email })) {
          iniciarFaceId();
          return 'faceid';
        }
        if (requires2fa) {
          setPedirCodigo(true);
          return null;
        }

        login(usuario);
        return usuario;
      })
      .catch((erro) => {
        // Repassa uma mensagem amigável para o toast exibir no estado de erro.
        throw new Error(erro.response?.data?.message || 'Não foi possível fazer login.');
      })
      .finally(() => setCarregando(false));

    // toast.promise cuida sozinho dos estados de loading, sucesso e erro.
    toast.promise(promessaLogin, {
      loading: 'Entrando...',
      success: (usuario) => {
        if (usuario === 'faceid') return `Confirme com o ${leitor}.`;
        return usuario ? `Bem-vindo de volta, ${usuario.nome}!` : 'Digite o código do autenticador.';
      },
      error: (erro) => erro.message,
    });
  };

  // Segundo passo: confirma o código do autenticador com o mesmo e-mail e senha do primeiro passo
  const confirmarCodigo = () => {
    setCarregando(true);

    const promessaCodigo = api
      .post('/login/2fa', { email, senha, codigo })
      .then((resposta) => {
        const { usuario } = resposta.data.data;
        login(usuario);
        return usuario;
      })
      .catch((erro) => {
        setCodigo(''); // código errado: limpa o campo para digitar de novo
        throw new Error(erro.response?.data?.message || 'Não foi possível validar o código.');
      })
      .finally(() => setCarregando(false));

    toast.promise(promessaCodigo, {
      loading: 'Verificando o código...',
      success: (usuario) => `Bem-vindo de volta, ${usuario.nome}!`,
      error: (erro) => erro.message,
    });
  };

  // Volta para e-mail e senha (por exemplo, se entrou na conta errada)
  const voltarParaSenha = () => {
    setPedirCodigo(false);
    setCodigo('');
    setUsandoFaceId(false);
    setOpcoesFaceId(null);
  };

  const handleSubmit = (e) => {
    e.preventDefault(); // impede a página de recarregar
    if (usandoFaceId) {
      // botão "Usar Face ID": reaproveita o desafio se ainda não foi usado, senão busca outro
      if (opcoesFaceId) confirmarFaceId(opcoesFaceId);
      else iniciarFaceId();
    } else if (pedirCodigo) {
      confirmarCodigo();
    } else {
      entrar({ email, senha });
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-accent/10 via-background to-background">
      <div className="w-full max-w-sm space-y-6">
        {/* ── Marca do template ──────────────────────────────── */}
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex items-center justify-center size-12 rounded-xl bg-accent/10 text-accent">
            <FiLayers size={24} />
          </div>
          <h1 className="text-xl font-bold">MoneySpace</h1>
          <p className="text-sm text-foreground-500">
            Um espaço para organizar toda sua vida financeira.
          </p>
        </div>

        <Card className="w-full">
          <Card.Header>
            {usandoFaceId ? (
              <>
                <Card.Title>Confirme com o {leitor}</Card.Title>
                <Card.Description>Senha conferida. Falta só o {leitor} para entrar.</Card.Description>
              </>
            ) : pedirCodigo ? (
              <>
                <Card.Title>Verificação em duas etapas</Card.Title>
                <Card.Description>Digite o código de 6 dígitos do seu app autenticador</Card.Description>
              </>
            ) : (
              <>
                <Card.Title>Bem-vindo de volta</Card.Title>
                <Card.Description>Entre para continuar no MoneySpace</Card.Description>
              </>
            )}
          </Card.Header>

          <Card.Content>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              {usandoFaceId ? (
                <div className="flex justify-center py-2 text-accent">
                  <span className="flex size-16 items-center justify-center rounded-2xl bg-accent/10">
                    <FiSmartphone size={30} />
                  </span>
                </div>
              ) : pedirCodigo ? (
                <InputGroup>
                  <InputGroup.Prefix>
                    <FiShield size={16} />
                  </InputGroup.Prefix>
                  <InputGroup.Input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    placeholder="000000"
                    aria-label="Código do autenticador"
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    required
                  />
                </InputGroup>
              ) : (
                <>
                  <InputGroup>
                    <InputGroup.Prefix>
                      <FiMail size={16} />
                    </InputGroup.Prefix>
                    <InputGroup.Input
                      type="email"
                      placeholder="E-mail"
                      aria-label="E-mail"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                  </InputGroup>

                  <InputGroup>
                    <InputGroup.Prefix>
                      <FiLock size={16} />
                    </InputGroup.Prefix>
                    <InputGroup.Input
                      type={mostrarSenha ? 'text' : 'password'}
                      placeholder="Senha"
                      aria-label="Senha"
                      value={senha}
                      onChange={(e) => setSenha(e.target.value)}
                      required
                    />
                    <InputGroup.Suffix>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        onPress={() => setMostrarSenha((v) => !v)}
                        aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
                      >
                        {mostrarSenha ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                      </Button>
                    </InputGroup.Suffix>
                  </InputGroup>
                </>
              )}

              {/* isPending mostra o "carregando" no botão */}
              <Button type="submit" fullWidth isPending={carregando} isDisabled={!usandoFaceId && pedirCodigo && codigo.length < 6}>
                {usandoFaceId ? `Usar ${leitor}` : pedirCodigo ? 'Confirmar código' : 'Entrar'}
              </Button>

              {usandoFaceId && (
                <Button type="button" fullWidth variant="secondary" isDisabled={carregando} onPress={() => usarCodigo()}>
                  Usar o código do app
                </Button>
              )}

              {(pedirCodigo || usandoFaceId) && (
                <Button type="button" fullWidth variant="ghost" onPress={voltarParaSenha}>
                  Voltar
                </Button>
              )}
            </form>
          </Card.Content>
        </Card>
      </div>
    </div>
  );
}

export default Login;
