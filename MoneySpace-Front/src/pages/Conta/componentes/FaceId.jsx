// Face ID (passkey): ativar neste aparelho, ver e remover os aparelhos.
// Com o Face ID ativo, o login pede o rosto no lugar do código do app, e o app pede o rosto ao abrir.
// Ativar exige o 2FA ligado (é a reserva em aparelho sem Face ID) e o código atual do app.
import { useEffect, useState } from 'react';
import { Button, Chip, Input, Label, Spinner, TextField, toast } from '@heroui/react';
import { FiSmartphone, FiTrash2 } from 'react-icons/fi';
import { useAuth } from '../../../context/AuthContext';
import { listarFaceId, opcoesCadastroFaceId, cadastrarFaceId, removerFaceId } from '../../../services/faceIdService';
import {
  leitorDisponivel,
  lerFaceIdDoAparelho,
  salvarFaceIdDoAparelho,
  limparFaceIdDoAparelho,
  criarFaceId,
  foiCancelado,
  nomeDoLeitor
} from '../../../utils/faceIdNavegador';
import { nomeDoAparelho } from '../../../utils/pushNavegador';
import { dataHora } from '../../../utils/formatar';

export default function FaceId({ mfaAtivo }) {
  const { user } = useAuth();
  const [aparelhos, setAparelhos] = useState(null);
  const [erro, setErro] = useState('');
  const [temLeitor, setTemLeitor] = useState(null);
  const [marca, setMarca] = useState(() => lerFaceIdDoAparelho());
  const [pedindoCodigo, setPedindoCodigo] = useState(false);
  const [codigo, setCodigo] = useState('');
  // opções já buscadas: se o sistema recusar por falta de toque, o botão tenta de novo com elas
  const [opcoesPendentes, setOpcoesPendentes] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  // Carrega os aparelhos e confere se a marca deste aparelho ainda existe no servidor
  useEffect(() => {
    leitorDisponivel().then(setTemLeitor);
    listarFaceId()
      .then((resposta) => {
        setAparelhos(resposta.aparelhos);
        const marcaAtual = lerFaceIdDoAparelho();
        const aindaExiste = resposta.aparelhos.some((item) => item.credencialId === marcaAtual?.credencialId);
        if (marcaAtual && marcaAtual.idUsuario === user?.id && !aindaExiste) {
          limparFaceIdDoAparelho();
          setMarca(null);
        }
      })
      .catch((e) => setErro(e.message));
  }, [user?.id]);

  const leitor = nomeDoLeitor();
  const esteAparelhoAtivo = !!marca && marca.idUsuario === user?.id
    && (aparelhos ?? []).some((item) => item.credencialId === marca.credencialId);

  // Cria a passkey (abre o Face ID) e grava no servidor
  const criarComOpcoes = async (opcoes) => {
    setOcupado(true);
    try {
      const resposta = await criarFaceId(opcoes);
      const aparelho = await cadastrarFaceId(resposta, `${leitor} · ${nomeDoAparelho()}`);
      const novaMarca = { idUsuario: user.id, email: user.email, credencialId: aparelho.credencialId };
      salvarFaceIdDoAparelho(novaMarca);
      setMarca(novaMarca);
      setAparelhos((anteriores) => [aparelho, ...(anteriores ?? [])]);
      setOpcoesPendentes(null);
      setPedindoCodigo(false);
      setCodigo('');
      toast.success(`${leitor} ativado neste aparelho!`);
    } catch (falha) {
      if (foiCancelado(falha)) {
        // o sistema pode recusar sem um toque recente: guarda as opções e mostra o botão
        setOpcoesPendentes(opcoes);
        toast.warning(`${leitor} não confirmado. Toque em "Confirmar com ${leitor}".`);
      } else {
        setOpcoesPendentes(null);
        toast.danger(falha.message);
      }
    } finally {
      setOcupado(false);
    }
  };

  // Confere o código do app no servidor e já pede o Face ID
  const confirmarCodigo = async (e) => {
    e.preventDefault();
    setOcupado(true);
    try {
      const opcoes = await opcoesCadastroFaceId(codigo);
      await criarComOpcoes(opcoes);
    } catch (falha) {
      toast.danger(falha.message);
      setOcupado(false);
    }
  };

  const remover = async (item) => {
    setOcupado(true);
    try {
      await removerFaceId(item.id);
      setAparelhos((anteriores) => anteriores.filter((outro) => outro.id !== item.id));
      if (item.credencialId === marca?.credencialId) {
        limparFaceIdDoAparelho();
        setMarca(null);
      }
      toast.success('Face ID removido.');
    } catch (falha) {
      toast.danger(falha.message);
    } finally {
      setOcupado(false);
    }
  };

  if (erro) return <p className="text-sm text-danger">{erro}</p>;
  if (!aparelhos || temLeitor === null) return <div className="flex justify-center p-4"><Spinner size="sm" /></div>;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">
          {esteAparelhoAtivo
            ? `Ligado: o login e a abertura do app pedem o ${leitor}.`
            : `Use o ${leitor} no lugar do código do app e para abrir o app.`}
        </p>
        <Chip size="sm" variant="soft" color={esteAparelhoAtivo ? 'success' : 'default'}>
          {esteAparelhoAtivo ? 'Neste aparelho' : 'Desligado'}
        </Chip>
      </div>

      {!mfaAtivo && (
        <p className="text-sm text-muted">Ative o 2FA primeiro. Ele é a reserva quando o {leitor} não estiver disponível.</p>
      )}
      {mfaAtivo && !temLeitor && !esteAparelhoAtivo && (
        <p className="text-sm text-muted">Este aparelho não tem {leitor} disponível para o app.</p>
      )}

      {mfaAtivo && temLeitor && !esteAparelhoAtivo && !pedindoCodigo && !opcoesPendentes && (
        <Button onPress={() => { setPedindoCodigo(true); setCodigo(''); }} isDisabled={ocupado}>
          <FiSmartphone size={16} /> Ativar {leitor} neste aparelho
        </Button>
      )}

      {pedindoCodigo && !opcoesPendentes && (
        <form onSubmit={confirmarCodigo} className="space-y-3">
          <TextField fullWidth>
            <Label>Código de 6 dígitos do app autenticador (para confirmar que é você)</Label>
            <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} required />
          </TextField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" isDisabled={ocupado || codigo.length < 6}>{ocupado ? 'Confirmando...' : 'Continuar'}</Button>
            <Button variant="secondary" type="button" onPress={() => setPedindoCodigo(false)}>Cancelar</Button>
          </div>
        </form>
      )}

      {opcoesPendentes && (
        <div className="flex flex-wrap gap-2">
          <Button onPress={() => criarComOpcoes(opcoesPendentes)} isDisabled={ocupado}>
            <FiSmartphone size={16} /> Confirmar com {leitor}
          </Button>
          <Button variant="secondary" onPress={() => { setOpcoesPendentes(null); setPedindoCodigo(false); }}>Cancelar</Button>
        </div>
      )}

      {aparelhos.length > 0 && (
        <ul className="divide-y divide-separator rounded-xl border border-separator">
          {aparelhos.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {item.aparelho || 'Aparelho'}
                  {item.credencialId === marca?.credencialId && <span className="text-accent"> · este aparelho</span>}
                </p>
                <p className="text-xs text-muted">
                  {item.dtUltimoUso ? `Usado em ${dataHora(item.dtUltimoUso)}` : `Ativado em ${dataHora(item.dtCadastro)}`}
                </p>
              </div>
              <Button isIconOnly size="sm" variant="ghost" aria-label={`Remover ${item.aparelho || 'aparelho'}`}
                isDisabled={ocupado} onPress={() => remover(item)}>
                <FiTrash2 size={16} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
