// Lembretes para lançar os gastos: liga/desliga, até 4 horários e os aparelhos que recebem.
// A configuração vale para todos os aparelhos do usuário. Cada aparelho precisa ser ativado nele mesmo
// (o navegador pede a permissão). No iPhone, só funciona com o app instalado na tela de início.
import { useEffect, useMemo, useState } from 'react';
import { Button, Chip, Input, Label, Spinner, Switch, toast } from '@heroui/react';
import { FiBell, FiBellOff, FiSave, FiSend } from 'react-icons/fi';
import {
  buscarLembretes,
  salvarLembretes,
  inscreverAparelho,
  cancelarAparelho,
  enviarTeste
} from '../../../services/lembreteService';
import {
  pushSuportado,
  ehIos,
  appInstalado,
  permissaoAtual,
  inscricaoAtual,
  ativarPushNeste,
  desativarPushNeste
} from '../../../utils/pushNavegador';

// Os 4 horários, na ordem do dia, com a pergunta que a notificação faz
const HORARIOS = [
  { campo: 'horarioManha', rotulo: 'Manhã', dica: 'Já lançou tudo de ontem?', padrao: '08:00' },
  { campo: 'horarioAlmoco', rotulo: 'Almoço', dica: 'Gastou algo de manhã?', padrao: '12:30' },
  { campo: 'horarioTarde', rotulo: 'Tarde', dica: 'Algum gasto à tarde?', padrao: '16:00' },
  { campo: 'horarioNoite', rotulo: 'Noite', dica: 'Lançou os gastos de hoje?', padrao: '20:00' },
];

// Config do back -> formulário: cada horário vira { ligado, hora } (desligado guarda a hora sugerida)
function paraFormulario(config) {
  const formulario = { ativo: !!config.ativo };
  HORARIOS.forEach(({ campo, padrao }) => {
    formulario[campo] = { ligado: !!config[campo], hora: config[campo] || padrao };
  });
  return formulario;
}

// Formulário -> body do back (horário desligado vai null)
function paraEnvio(formulario) {
  const envio = { ativo: formulario.ativo };
  HORARIOS.forEach(({ campo }) => {
    envio[campo] = formulario[campo].ligado ? formulario[campo].hora : null;
  });
  return envio;
}

export default function Lembretes() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [formulario, setFormulario] = useState(null);
  const [esteAparelho, setEsteAparelho] = useState(null);
  const [permissao, setPermissao] = useState(permissaoAtual());
  const [ocupado, setOcupado] = useState('');

  // Carrega a configuração e descobre se ESTE aparelho já está inscrito
  useEffect(() => {
    buscarLembretes()
      .then((resposta) => {
        setDados(resposta);
        setFormulario(paraFormulario(resposta.config));
      })
      .catch((e) => setErro(e.message));
    inscricaoAtual().then(setEsteAparelho).catch(() => setEsteAparelho(null));
  }, []);

  // Só deixa salvar quando algo mudou
  const alterado = useMemo(() => {
    if (!dados || !formulario) return false;
    return JSON.stringify(paraEnvio(formulario)) !== JSON.stringify(paraEnvio(paraFormulario(dados.config)));
  }, [dados, formulario]);

  if (erro) return <p className="text-sm text-danger">{erro}</p>;
  if (!dados || !formulario) return <div className="flex justify-center p-6"><Spinner size="sm" /></div>;

  const suportado = pushSuportado();
  const iosSemInstalar = ehIos() && !appInstalado();
  const podeAtivarAqui = dados.pushDisponivel && suportado && permissao !== 'denied';
  const totalAparelhos = dados.aparelhos.length;

  const mudarHorario = (campo, mudanca) =>
    setFormulario((anterior) => ({ ...anterior, [campo]: { ...anterior[campo], ...mudanca } }));

  // Grava a configuração (vale para todos os aparelhos)
  const salvar = async (e) => {
    e.preventDefault();
    setOcupado('salvar');
    try {
      const config = await salvarLembretes(paraEnvio(formulario));
      setDados((anterior) => ({ ...anterior, config }));
      setFormulario(paraFormulario(config));
      toast.success(config.ativo ? 'Lembretes salvos!' : 'Lembretes desligados.');
      if (config.ativo && totalAparelhos === 0) {
        toast.warning('Falta ativar um aparelho para receber os lembretes.');
      }
    } catch (falha) {
      toast.danger(falha.message);
    } finally {
      setOcupado('');
    }
  };

  // Pede a permissão e inscreve este aparelho (tem que vir do toque no botão)
  const ativarAqui = async () => {
    setOcupado('ativar');
    try {
      const inscricao = await ativarPushNeste(dados.chavePublica);
      const aparelho = await inscreverAparelho(inscricao);
      setEsteAparelho(await inscricaoAtual());
      setDados((anterior) => ({
        ...anterior,
        aparelhos: [aparelho, ...anterior.aparelhos.filter((item) => item.id !== aparelho.id)],
      }));
      toast.success('Este aparelho vai receber os lembretes.');
    } catch (falha) {
      toast.danger(falha.message);
    } finally {
      setPermissao(permissaoAtual());
      setOcupado('');
    }
  };

  // Cancela a inscrição deste aparelho e avisa o back
  const desativarAqui = async () => {
    setOcupado('desativar');
    try {
      const endpoint = await desativarPushNeste();
      if (endpoint) await cancelarAparelho(endpoint);
      setEsteAparelho(null);
      // a lista do back não diz qual é este aparelho: recarrega
      setDados(await buscarLembretes());
      toast.success('Este aparelho não recebe mais os lembretes.');
    } catch (falha) {
      toast.danger(falha.message);
    } finally {
      setOcupado('');
    }
  };

  // Manda uma notificação agora para todos os aparelhos ativados
  const testar = async () => {
    setOcupado('testar');
    try {
      const resultado = await enviarTeste();
      if (resultado.enviados > 0) {
        toast.success(resultado.enviados === 1
          ? 'Notificação enviada. Deve chegar em alguns segundos.'
          : `Notificação enviada para ${resultado.enviados} aparelhos.`);
      } else {
        toast.danger('Nenhum aparelho recebeu. Ative este aparelho de novo e tente outra vez.');
      }
      if (resultado.removidos > 0) {
        toast.warning(`${resultado.removidos} aparelho(s) não aceitam mais notificações e saíram da lista.`);
        setDados(await buscarLembretes());
      }
    } catch (falha) {
      toast.danger(falha.message);
    } finally {
      setOcupado('');
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={salvar} className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <Switch
            isSelected={formulario.ativo}
            onChange={(marcado) => setFormulario((anterior) => ({ ...anterior, ativo: marcado }))}
          >
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Switch.Content>
              <Label>Lembrar de lançar os gastos</Label>
              <span className="text-xs text-muted">Uma notificação em cada horário ligado.</span>
            </Switch.Content>
          </Switch>
          <Chip size="sm" variant="soft" color={dados.config.ativo ? 'success' : 'default'}>
            {dados.config.ativo ? 'Ligados' : 'Desligados'}
          </Chip>
        </div>

        <div className={`grid gap-2 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2 transition-opacity duration-200 ${formulario.ativo ? '' : 'opacity-50'}`}>
          {HORARIOS.map(({ campo, rotulo, dica }) => {
            const horario = formulario[campo];
            return (
              <div key={campo} className="flex items-center justify-between gap-3 rounded-xl border border-separator p-3">
                <Switch
                  size="sm"
                  isSelected={horario.ligado}
                  isDisabled={!formulario.ativo}
                  onChange={(marcado) => mudarHorario(campo, { ligado: marcado })}
                >
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <Switch.Content>
                    <Label>{rotulo}</Label>
                    <span className="text-xs text-muted">{dica}</span>
                  </Switch.Content>
                </Switch>
                <Input
                  type="time"
                  aria-label={`Horário da ${rotulo.toLowerCase()}`}
                  className="w-28 shrink-0"
                  max="23:29"
                  value={horario.hora}
                  disabled={!formulario.ativo || !horario.ligado}
                  onChange={(e) => mudarHorario(campo, { hora: e.target.value })}
                  required={formulario.ativo && horario.ligado}
                />
              </div>
            );
          })}
        </div>

        <Button type="submit" className="w-full sm:w-auto" isDisabled={!alterado || ocupado !== ''}>
          <FiSave size={16} /> {ocupado === 'salvar' ? 'Salvando...' : 'Salvar lembretes'}
        </Button>
      </form>

      <div className="space-y-3 border-t border-separator pt-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">Este aparelho</p>
          <Chip size="sm" variant="soft" color={esteAparelho ? 'success' : 'default'}>
            {esteAparelho ? 'Recebendo' : 'Não recebe'}
          </Chip>
        </div>

        {!dados.pushDisponivel && (
          <p className="text-sm text-muted">As notificações ainda não foram configuradas no servidor.</p>
        )}
        {dados.pushDisponivel && iosSemInstalar && (
          <p className="text-sm text-muted">
            No iPhone, os lembretes só chegam com o app instalado: no Safari, toque em Compartilhar e depois em
            {' '}&quot;Adicionar à Tela de Início&quot;. Abra pelo ícone e volte aqui.
          </p>
        )}
        {dados.pushDisponivel && !suportado && !iosSemInstalar && (
          <p className="text-sm text-muted">Este navegador não recebe notificações.</p>
        )}
        {dados.pushDisponivel && suportado && permissao === 'denied' && (
          <p className="text-sm text-muted">
            As notificações estão bloqueadas neste navegador. Libere nas configurações do site e recarregue a página.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {!esteAparelho && (
            <Button onPress={ativarAqui} isDisabled={!podeAtivarAqui || ocupado !== ''}>
              <FiBell size={16} /> {ocupado === 'ativar' ? 'Ativando...' : 'Ativar neste aparelho'}
            </Button>
          )}
          {esteAparelho && (
            <Button variant="secondary" onPress={desativarAqui} isDisabled={ocupado !== ''}>
              <FiBellOff size={16} /> {ocupado === 'desativar' ? 'Desativando...' : 'Desativar neste aparelho'}
            </Button>
          )}
          <Button
            variant="secondary"
            onPress={testar}
            isDisabled={!dados.pushDisponivel || totalAparelhos === 0 || ocupado !== ''}
          >
            <FiSend size={16} /> {ocupado === 'testar' ? 'Enviando...' : 'Enviar notificação de teste'}
          </Button>
        </div>

        <p className="text-xs text-muted">
          {totalAparelhos === 0
            ? 'Nenhum aparelho recebe os lembretes ainda.'
            : `Recebendo em ${totalAparelhos === 1 ? '1 aparelho' : `${totalAparelhos} aparelhos`}: ${dados.aparelhos.map((item) => item.aparelho || 'aparelho').join(', ')}.`}
        </p>
      </div>
    </div>
  );
}
