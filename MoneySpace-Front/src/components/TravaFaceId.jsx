// Tela de bloqueio com Face ID ao abrir o app (só no aparelho que ativou o Face ID).
// Aparece quando o app abre com a sessão ainda válida, e quando volta depois de 1 minuto fora.
// Quem confere o Face ID é o servidor (assinatura do aparelho), não só a tela.
// Não conseguiu? "Entrar com senha" encerra a sessão e leva para o login completo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Spinner } from '@heroui/react';
import { FiLayers, FiLock, FiSmartphone } from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';
import { opcoesDesbloqueio, desbloquearComFaceId } from '../services/faceIdService';
import {
  aparelhoTemFaceId,
  limparFaceIdDoAparelho,
  pedirFaceId,
  foiCancelado,
  nomeDoLeitor,
  desbloqueadoAgora,
  marcarDesbloqueado
} from '../utils/faceIdNavegador';

// tempo fora do app que pede o Face ID de novo
const TEMPO_FORA_MS = 60 * 1000;

export default function TravaFaceId() {
  const { user, logout } = useAuth();
  const ativo = aparelhoTemFaceId({ idUsuario: user?.id });
  // abriu com sessão (não acabou de fazer login): começa travado
  const [travado, setTravado] = useState(() => ativo && !desbloqueadoAgora());
  const [opcoes, setOpcoes] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const escondidoEmRef = useRef(null);
  const pedindoRef = useRef(false);
  const leitor = nomeDoLeitor();

  // Saiu do app e voltou depois de 1 minuto: trava de novo
  useEffect(() => {
    if (!ativo) return undefined;
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === 'hidden') {
        escondidoEmRef.current = Date.now();
      } else if (escondidoEmRef.current && Date.now() - escondidoEmRef.current > TEMPO_FORA_MS) {
        setTravado(true);
      }
    };
    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    return () => document.removeEventListener('visibilitychange', aoMudarVisibilidade);
  }, [ativo]);

  // Pede o Face ID com as opções e confirma no servidor
  const confirmar = useCallback(async (opcoesAtuais) => {
    setOcupado(true);
    setMensagem('');
    try {
      const resposta = await pedirFaceId(opcoesAtuais);
      // o desafio vale uma vez só
      setOpcoes(null);
      await desbloquearComFaceId(resposta);
      marcarDesbloqueado();
      setTravado(false);
    } catch (falha) {
      // cancelou ou o sistema pediu um toque: fica o botão para tentar de novo
      if (!foiCancelado(falha)) setMensagem(falha.message);
    } finally {
      setOcupado(false);
    }
  }, []);

  // Busca o desafio e já tenta (no iPhone pode precisar do toque no botão)
  const iniciar = useCallback(async () => {
    // um pedido por vez (o desafio novo invalidaria o anterior)
    if (pedindoRef.current) return;
    pedindoRef.current = true;
    setOcupado(true);
    try {
      const novasOpcoes = await opcoesDesbloqueio();
      setOpcoes(novasOpcoes);
      await confirmar(novasOpcoes);
    } catch (falha) {
      // 404 = o Face ID deste aparelho foi removido: esquece a marca e libera (a sessão já é válida)
      if (falha.status === 404) {
        limparFaceIdDoAparelho();
        setTravado(false);
      } else {
        setMensagem(falha.message);
      }
    } finally {
      pedindoRef.current = false;
      setOcupado(false);
    }
  }, [confirmar]);

  // Travou: já pede o Face ID uma vez
  useEffect(() => {
    if (travado) iniciar();
  }, [travado, iniciar]);

  if (!ativo || !travado) return null;

  return (
    <div role="dialog" aria-modal="true" aria-label="App bloqueado"
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-6 bg-background p-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-[calc(env(safe-area-inset-top)+1.5rem)] text-center">
      <div className="flex flex-col items-center gap-2">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-accent/10 text-accent"><FiLayers size={26} /></span>
        <h1 className="text-xl font-bold">MoneySpace</h1>
        <p className="flex items-center gap-1.5 text-sm text-muted"><FiLock size={14} /> Bloqueado</p>
      </div>

      <div className="flex w-full max-w-xs flex-col gap-2">
        <Button fullWidth onPress={() => (opcoes ? confirmar(opcoes) : iniciar())} isDisabled={ocupado}>
          {ocupado ? <Spinner size="sm" /> : <FiSmartphone size={16} />} Desbloquear com {leitor}
        </Button>
        <Button fullWidth variant="ghost" onPress={logout} isDisabled={ocupado}>Entrar com senha</Button>
        {mensagem && <p className="text-sm text-danger">{mensagem}</p>}
      </div>
    </div>
  );
}
