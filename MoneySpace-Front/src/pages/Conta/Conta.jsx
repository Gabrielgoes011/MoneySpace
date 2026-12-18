// Minha conta: dados pessoais, troca de senha, autenticação em dois fatores (2FA), Face ID e lembretes.
// Tudo de quem está logado. Perfil de acesso (Admin/Membro) não muda aqui.
import { useEffect, useState } from 'react';
import { Button, Card, Spinner, useOverlayState } from '@heroui/react';
import { FiKey } from 'react-icons/fi';
import { useAuth } from '../../context/AuthContext';
import { buscarMinhaConta } from '../../services/contaService';
import DadosPessoais from './componentes/DadosPessoais';
import Lembretes from './componentes/Lembretes';
import FaceId from './componentes/FaceId';
import Seguranca2fa from './componentes/Seguranca2fa';
import TrocarSenhaModal from './componentes/TrocarSenhaModal';

export default function Conta() {
  const { user, setUser } = useAuth();
  const [conta, setConta] = useState(null);
  const [erro, setErro] = useState('');
  const modalSenha = useOverlayState();

  // Carrega os dados atuais (o back é a fonte: nome, e-mail, CPF e 2FA)
  useEffect(() => {
    buscarMinhaConta().then(setConta).catch((e) => setErro(e.message));
  }, []);

  // Atualiza também a sessão, para o topo mostrar o nome novo
  const aoSalvarDados = (atualizado) => {
    setConta(atualizado);
    setUser({ ...user, nome: atualizado.nome, email: atualizado.email });
  };

  const aoMudarDoisFatores = (ativo) => {
    setConta((anterior) => ({ ...anterior, mfa_ativo: ativo }));
    setUser({ ...user, mfa_ativo: ativo });
  };

  if (erro) {
    return <p className="rounded-xl border border-dashed border-separator p-10 text-center text-danger">{erro}</p>;
  }
  if (!conta) {
    return <div className="flex justify-center p-16"><Spinner /></div>;
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Minha conta</h1>
        <p className="text-sm text-muted">Seus dados, sua senha, a proteção do login e os lembretes</p>
      </div>

      {/* PC: dados e segurança à esquerda, lembretes à direita. Celular: tudo em uma coluna */}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <div className="space-y-5">
          <Card>
            <Card.Header><Card.Title>Dados pessoais</Card.Title></Card.Header>
            <Card.Content>
              <DadosPessoais key={conta.id} conta={conta} onSalvo={aoSalvarDados} />
            </Card.Content>
          </Card>

          <div className="grid gap-5 sm:grid-cols-2">
            <Card>
              <Card.Header><Card.Title>Senha</Card.Title></Card.Header>
              <Card.Content className="flex flex-1 flex-col justify-between gap-3">
                <p className="text-sm text-muted">Mínimo de 8 caracteres, sem repetir senha de outros lugares.</p>
                <Button variant="secondary" className="w-full sm:w-auto sm:self-start" onPress={modalSenha.open}>
                  <FiKey size={16} /> Trocar senha
                </Button>
              </Card.Content>
            </Card>

            <Card>
              <Card.Header><Card.Title>Dois fatores (2FA)</Card.Title></Card.Header>
              <Card.Content>
                <Seguranca2fa ativo={!!conta.mfa_ativo} onMudou={aoMudarDoisFatores} />
              </Card.Content>
            </Card>
          </div>

          <Card>
            <Card.Header><Card.Title>Face ID</Card.Title></Card.Header>
            <Card.Content>
              <FaceId mfaAtivo={!!conta.mfa_ativo} />
            </Card.Content>
          </Card>
        </div>

        <Card>
          <Card.Header><Card.Title>Lembretes de lançamento</Card.Title></Card.Header>
          <Card.Content>
            <Lembretes />
          </Card.Content>
        </Card>
      </div>

      <TrocarSenhaModal state={modalSenha} />
    </div>
  );
}
