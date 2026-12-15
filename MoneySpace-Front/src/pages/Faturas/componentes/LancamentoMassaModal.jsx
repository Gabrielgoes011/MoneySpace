// Lançamento em massa (só no PC): grade tipo planilha. Dá para digitar, colar do Excel ou importar o .xlsx.
// Nada vai para o banco antes do "Importar". As células são input/select nativos para a grade ficar leve.
import { useRef, useState } from 'react';
import { usePrivacidade } from '../../../context/PrivacidadeContext';
import { Modal, Button, toast } from '@heroui/react';
import { FiDownload, FiUpload, FiPlus, FiTrash2 } from 'react-icons/fi';
import { cadastrarLancamentosEmLote } from '../../../services/faturaService';
import { STATUS } from '../../../utils/statusFatura';
import { moedaTela as moeda, properCase } from '../../../utils/formatar';
import {
  COLUNAS, MAXIMO_LINHAS, novaLinha, linhaVazia, conferirLinhas, lerColado, lerExcel, lerData, lerValor, baixarModelo,
} from '../../../utils/planilhaLancamentos';
import { campoDinheiro, mascaraData, formatarDinheiro } from '../../../utils/mascaras';

const LINHAS_INICIAIS = 8;
const arrumarValor = (texto) => {
  const numero = lerValor(texto);
  return numero === null ? texto : formatarDinheiro(numero); // inválido fica como está, para corrigir
};

const linhasEmBranco = (quantidade) => Array.from({ length: quantidade }, () => novaLinha());

const DICAS = { data: 'dd/mm/aaaa', valor: '0,00', parcela: '-' };
const LARGURAS = { data: 'w-32', estabelecimento: 'min-w-56', valor: 'w-28', categoria: 'w-40', pessoa: 'w-44', parcela: 'w-24', status: 'w-36' };

function Planilha({ state, fatura, lancamentos, usuarios, categorias, onSalvo }) {
  usePrivacidade(); // refaz o total quando o olhinho muda
  const [linhas, setLinhas] = useState(() => linhasEmBranco(LINHAS_INICIAIS));
  const [salvando, setSalvando] = useState(false);
  const tabela = useRef(null);
  const arquivo = useRef(null);

  const conferencia = conferirLinhas(linhas, { competencia: fatura.competencia, usuarios, categorias, lancamentos });
  const preenchidas = [...conferencia.values()];
  const comErro = preenchidas.filter((c) => !c.gasto).length;
  const repetidas = preenchidas.filter((c) => c.aviso).length;
  const total = preenchidas.reduce((soma, c) => soma + (c.valor ?? 0), 0);
  const passouDoLimite = preenchidas.length > MAXIMO_LINHAS;

  const opcoes = {
    categoria: categorias.map((c) => ({ valor: c.valor, nome: properCase(c.valor) })),
    pessoa: usuarios.map((u) => ({ valor: u.nome, nome: u.nome })),
    status: Object.keys(STATUS).map((chave) => ({ valor: chave, nome: STATUS[chave].label })),
  };

  const alterar = (id, chave, valor) => {
    setLinhas((atual) => atual.map((l) => (l.id === id ? { ...l, [chave]: valor } : l)));
  };

  const remover = (id) => {
    setLinhas((atual) => (atual.length === 1 ? linhasEmBranco(1) : atual.filter((l) => l.id !== id)));
  };

  // Colar várias células: preenche a partir da célula clicada, criando linhas se faltar.
  const colar = (e, indiceLinha, indiceColuna) => {
    const texto = e.clipboardData.getData('text');
    if (!/[\t\n]/.test(texto.trim())) return; // um valor só: cola normal

    e.preventDefault();
    const matriz = lerColado(texto);
    setLinhas((atual) => {
      const novas = [...atual];
      matriz.forEach((celulas, i) => {
        const linha = { ...(novas[indiceLinha + i] ?? novaLinha()) };
        celulas.forEach((celula, j) => {
          const coluna = COLUNAS[indiceColuna + j];
          if (coluna) linha[coluna.chave] = coluna.chave === 'valor' ? arrumarValor(celula.trim()) : celula.trim();
        });
        novas[indiceLinha + i] = linha;
      });
      return novas;
    });
  };

  // Ao sair da data, completa o ano: '05/12' vira '05/12/2026'.
  const completarData = (id, texto) => {
    const iso = lerData(texto, fatura.competencia);
    if (iso) alterar(id, 'data', iso.split('-').reverse().join('/'));
  };

  // Enter desce para a mesma coluna da linha de baixo (cria uma nova na última).
  const aoTeclar = (e, indiceLinha, chave) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (indiceLinha === linhas.length - 1) setLinhas((atual) => [...atual, novaLinha()]);
    setTimeout(() => tabela.current?.querySelector(`[data-celula="${indiceLinha + 1}-${chave}"]`)?.focus());
  };

  const importarArquivo = (e) => {
    const escolhido = e.target.files?.[0];
    e.target.value = ''; // permite escolher o mesmo arquivo de novo
    if (!escolhido) return;

    lerExcel(escolhido)
      .then((importadas) => {
        if (importadas.length === 0) {
          toast.danger('A planilha não tem nenhum gasto.');
          return;
        }
        // mantém o que já foi preenchido e acrescenta o que veio do arquivo
        setLinhas((atual) => [...atual.filter((l) => !linhaVazia(l)), ...importadas.map((l) => ({ ...l, valor: arrumarValor(l.valor) }))]);
      })
      .catch((erro) => toast.danger(erro.message || 'Não foi possível ler o arquivo.'));
  };

  const cancelar = () => {
    if (preenchidas.length > 0 && !window.confirm('Descartar os gastos preenchidos?')) return;
    state.close();
  };

  const enviar = () => {
    const gastos = preenchidas.map((c) => c.gasto);
    setSalvando(true);
    const promessa = cadastrarLancamentosEmLote(fatura.id, gastos)
      .then((resposta) => { onSalvo(); state.close(); return resposta; })
      .finally(() => setSalvando(false));

    toast.promise(promessa, {
      loading: 'Importando...',
      success: (resposta) => `${resposta.quantidade} gasto(s) lançado(s).`,
      error: (erro) => erro.message,
    });
  };

  return (
    <>
      <Modal.Header>
        <Modal.Heading>Lançar em massa · {fatura.titulo}</Modal.Heading>
      </Modal.Header>
      <Modal.Body className="space-y-3 p-1">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onPress={() => baixarModelo().catch(() => toast.danger('Não foi possível gerar o modelo.'))}>
            <FiDownload size={15} /> Baixar modelo
          </Button>
          <Button size="sm" variant="secondary" onPress={() => arquivo.current?.click()}>
            <FiUpload size={15} /> Importar Excel
          </Button>
          <input ref={arquivo} type="file" accept=".xlsx" className="hidden" onChange={importarArquivo} />
          <span className="text-xs text-muted">Você também pode copiar as linhas no Excel e colar (Ctrl+V) na grade.</span>
        </div>

        <div className="max-h-[55vh] overflow-auto rounded-xl border border-separator">
          <table ref={tabela} className="w-full border-collapse text-sm">
            <thead className="sticky top-0 z-10 bg-default">
              <tr>
                <th className="w-8 px-2 py-2 text-xs text-muted">#</th>
                {COLUNAS.map((coluna) => (
                  <th key={coluna.chave} className="px-2 py-2 text-left font-medium">{coluna.titulo}</th>
                ))}
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {linhas.map((linha, i) => {
                const c = conferencia.get(linha.id);
                const problemas = c ? [...Object.values(c.erros), c.aviso].filter(Boolean).join(' · ') : '';
                return (
                  <tr key={linha.id} title={problemas} className={`border-t border-separator ${c?.aviso ? 'bg-warning/10' : ''}`}>
                    <td className={`px-2 text-center text-xs ${c && !c.gasto ? 'font-bold text-danger' : 'text-muted'}`}>{i + 1}</td>
                    {COLUNAS.map((coluna, j) => {
                      const comum = {
                        'data-celula': `${i}-${coluna.chave}`,
                        'aria-label': `${coluna.titulo}, linha ${i + 1}`,
                        'aria-invalid': !!c?.erros[coluna.chave],
                        onPaste: (e) => colar(e, i, j),
                        className: `w-full bg-transparent px-2 py-1.5 outline-none focus:bg-accent/10 ${
                          c?.erros[coluna.chave] ? 'bg-danger/15 text-danger' : ''}`,
                      };
                      const lista = opcoes[coluna.chave];
                      const texto = linha[coluna.chave];
                      // valor que bate com o cadastro (colado com outra grafia) já aparece selecionado
                      const reconhecido = coluna.chave === 'status' ? (texto ? c?.status : '') : c?.[coluna.chave];

                      return (
                        <td key={coluna.chave} className={`border-l border-separator p-0 ${LARGURAS[coluna.chave]}`}>
                          {lista ? (
                            <select {...comum} value={reconhecido || texto} onChange={(e) => alterar(linha.id, coluna.chave, e.target.value)}>
                              <option value="" className="bg-default">{coluna.chave === 'status' ? 'Pendente' : '—'}</option>
                              {lista.map((o) => <option key={o.valor} value={o.valor} className="bg-default">{o.nome}</option>)}
                              {texto && !reconhecido && <option value={texto} className="bg-default">{texto} (não encontrado)</option>}
                            </select>
                          ) : (
                            <input {...comum} value={texto} placeholder={i === 0 ? DICAS[coluna.chave] : undefined}
                              inputMode={coluna.chave === 'data' ? 'numeric' : undefined}
                              onChange={(e) => alterar(linha.id, coluna.chave, coluna.chave === 'data' ? mascaraData(e.target.value) : e.target.value)}
                              onBlur={coluna.chave === 'data' ? () => completarData(linha.id, texto) : undefined}
                              {...(coluna.chave === 'valor' && {
                                ...campoDinheiro((valor) => alterar(linha.id, 'valor', valor)),
                                onPaste: (e) => {
                                  // várias células: preenche a grade. Um valor só: cola formatado
                                  if (/[\t\n]/.test(e.clipboardData.getData('text').trim())) colar(e, i, j);
                                  else campoDinheiro((valor) => alterar(linha.id, 'valor', valor)).onPaste(e);
                                },
                              })}
                              onKeyDown={(e) => aoTeclar(e, i, coluna.chave)} />
                          )}
                        </td>
                      );
                    })}
                    <td className="border-l border-separator text-center">
                      <button type="button" tabIndex={-1} aria-label={`Remover linha ${i + 1}`} onClick={() => remover(linha.id)}
                        className="p-1.5 text-muted hover:text-danger">
                        <FiTrash2 size={15} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Button size="sm" variant="ghost" onPress={() => setLinhas((atual) => [...atual, ...linhasEmBranco(5)])}>
            <FiPlus size={15} /> Mais 5 linhas
          </Button>
          <p className="text-muted" aria-live="polite">
            {preenchidas.length} gasto(s) · {moeda(total)}
            {comErro > 0 && <span className="text-danger"> · {comErro} linha(s) para corrigir (passe o mouse para ver)</span>}
            {repetidas > 0 && <span className="text-warning"> · {repetidas} parecem repetidos</span>}
            {passouDoLimite && <span className="text-danger"> · máximo de {MAXIMO_LINHAS} por vez</span>}
          </p>
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onPress={cancelar}>Cancelar</Button>
        <Button onPress={enviar} isDisabled={salvando || preenchidas.length === 0 || comErro > 0 || passouDoLimite}>
          Importar {preenchidas.length > 0 ? preenchidas.length : ''}
        </Button>
      </Modal.Footer>
    </>
  );
}

export default function LancamentoMassaModal({ state, fatura, ...props }) {
  return (
    <Modal state={state}>
      {/* não fecha clicando fora nem com Esc: evita perder o que foi digitado */}
      <Modal.Backdrop isDismissable={false} isKeyboardDismissDisabled>
        <Modal.Container placement="center" size="cover">
          <Modal.Dialog className="w-full sm:max-w-6xl">
            {state.isOpen && fatura && <Planilha state={state} fatura={fatura} {...props} />}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
