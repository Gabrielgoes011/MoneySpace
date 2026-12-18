// Lançamentos paginados: Table no desktop, cards no celular.
// Pesquisa única acima da lista. Aceita texto livre e filtros por coluna no formato "Coluna: valor",
// separados por ";" (ex.: "Portador: Gabriel; Categoria: mercado; posto").
// No desktop cada título de coluna abre um menu: filtrar (grava "Coluna: valor" na pesquisa) e ordenar.
// No celular a ordenação é um select. Status e categoria são editáveis na linha.
import { Fragment, useState } from 'react';
import { Table, Card, Chip, Select, ListBox, Pagination, Button, SearchField, Popover, Input } from '@heroui/react';
import { FiEdit2, FiTrash2, FiChevronDown, FiArrowUp, FiArrowDown, FiFilter, FiX, FiUsers, FiCheck } from 'react-icons/fi';
import { STATUS } from '../../../utils/statusFatura';
import { moeda, moedaTela, dataCurta, properCase } from '../../../utils/formatar';
import useIsMobile from '../../../hooks/useIsMobile';
import Seletor from '../../../components/Seletor';
import LinhaDeslizavel from '../../../components/LinhaDeslizavel';

// '2026-12-14' -> 'sex., 14/12' (a data vem sem horário; UTC evita cair no dia anterior pelo fuso)
const formatoDiaSemana = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' });
const rotuloDia = (iso) => `${formatoDiaSemana.format(new Date(`${iso}T00:00:00Z`))} ${dataCurta(iso)}`;

// Separador entre os dias na lista do celular: data à esquerda, linha fina no meio, total do dia à direita.
function SeparadorDia({ data, resumo, primeiro }) {
  return (
    <div className={`flex items-center gap-3 px-1 ${primeiro ? '' : 'pt-2'}`}>
      <span className="text-xs font-semibold capitalize text-foreground">{rotuloDia(data)}</span>
      <span className="h-px flex-1 bg-separator" aria-hidden="true" />
      {resumo && (
        <span className="text-xs tabular-nums text-muted">
          {moedaTela(resumo.total)} · {resumo.quantidade} {resumo.quantidade === 1 ? 'gasto' : 'gastos'}
        </span>
      )}
    </div>
  );
}

const OPCOES_POR_PAGINA = [10, 25, 50, 100, 200].map((n) => ({ id: String(n), nome: `${n} por página` }));
const SEM_CATEGORIA = 'nenhum';
// 'lancamento' = a ordem que o back manda (último lançado primeiro, por dt_cadastro). É o padrão da lista.
const ORDEM_PADRAO = { column: 'lancamento', direction: 'ascending' };

// Colunas que filtram e ordenam. `numerica` muda o texto do menu (menor/maior em vez de A-Z).
const COLUNAS = [
  { id: 'data', rotulo: 'Data', numerica: true },
  { id: 'estabelecimento', rotulo: 'Estabelecimento' },
  { id: 'portador', rotulo: 'Portador' },
  { id: 'valor', rotulo: 'Valor', numerica: true },
  { id: 'parcela', rotulo: 'Parcela' },
  { id: 'categoria', rotulo: 'Categoria' },
  { id: 'status', rotulo: 'Status' },
];

// Texto de cada coluna usado na pesquisa (o mesmo que aparece na tela, mais formatos úteis).
const TEXTO_COLUNA = {
  data: (tr) => `${dataCurta(tr.data)} ${tr.data}`,
  estabelecimento: (tr) => tr.estabelecimento,
  portador: (tr) => tr.portador,
  valor: (tr) => `${moeda(tr.valor)} ${tr.valor.toFixed(2)} ${tr.valor.toFixed(2).replace('.', ',')}`,
  parcela: (tr) => tr.parcela ?? '',
  categoria: (tr) => (tr.categoria ? properCase(tr.categoria) : 'Sem categoria'),
  status: (tr) => STATUS[tr.status]?.label ?? '',
};

// Tira acentos e deixa minúsculo para a pesquisa ('Farmácia' acha 'farmacia').
const normalizar = (texto) =>
  String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// Lê a pesquisa: "Portador: Gabriel; posto" -> [{ coluna: 'portador', valor: 'Gabriel' }, { coluna: null, valor: 'posto' }]
// `texto` é o pedaço original (usado para reescrever a pesquisa quando um filtro de coluna muda).
function separarTermos(pesquisa) {
  return pesquisa.split(';').map((pedaco) => pedaco.trim()).filter(Boolean).map((pedaco) => {
    const posicaoDoisPontos = pedaco.indexOf(':');
    if (posicaoDoisPontos > 0) {
      const nomeColuna = normalizar(pedaco.slice(0, posicaoDoisPontos));
      const colunaEncontrada = COLUNAS.find((col) => normalizar(col.rotulo) === nomeColuna);
      if (colunaEncontrada) {
        return { coluna: colunaEncontrada.id, valor: pedaco.slice(posicaoDoisPontos + 1).trim(), texto: pedaco };
      }
    }
    return { coluna: null, valor: pedaco, texto: pedaco };
  }).filter((parte) => parte.valor !== '');
}

// Título da coluna com menu: campo "Filtrar por X" (Enter aplica) e ordenação.
function MenuColuna({ coluna, ordem, filtroAtual, onOrdenar, onFiltrar }) {
  const [aberto, setAberto] = useState(false);
  const [textoFiltro, setTextoFiltro] = useState(filtroAtual);
  const ordenadaPorEsta = ordem.column === coluna.id;

  // Ao abrir, o campo mostra o filtro que já está na pesquisa.
  const mudarAberto = (abrir) => {
    if (abrir) setTextoFiltro(filtroAtual);
    setAberto(abrir);
  };

  const aplicar = (valor) => {
    onFiltrar(valor);
    setAberto(false);
  };

  const ordenar = (direcao) => {
    onOrdenar(direcao);
    setAberto(false);
  };

  return (
    <Popover isOpen={aberto} onOpenChange={mudarAberto}>
      <Button variant="ghost" size="sm" className="-ml-2 h-7 gap-1 px-2 font-medium">
        {coluna.rotulo}
        {filtroAtual && <FiFilter size={12} className="text-accent" aria-label="filtrada" />}
        {ordenadaPorEsta && (ordem.direction === 'ascending' ? <FiArrowUp size={12} /> : <FiArrowDown size={12} />)}
        <FiChevronDown size={12} className="text-muted" />
      </Button>
      <Popover.Content placement="bottom start" className="w-64">
        <Popover.Dialog aria-label={`Opções da coluna ${coluna.rotulo}`} className="space-y-1 p-2">
          <form onSubmit={(e) => { e.preventDefault(); aplicar(textoFiltro); }} className="flex gap-1">
            <Input
              autoFocus aria-label={`Filtrar por ${coluna.rotulo}`} placeholder={`Filtrar por ${coluna.rotulo}...`}
              value={textoFiltro} onChange={(e) => setTextoFiltro(e.target.value)} className="flex-1"
            />
            {filtroAtual && (
              <Button isIconOnly size="sm" variant="ghost" aria-label="Tirar filtro" onPress={() => aplicar('')}>
                <FiX size={14} />
              </Button>
            )}
          </form>
          <div className="border-t border-separator pt-1">
            <Button variant="ghost" size="sm" className="w-full justify-start" onPress={() => ordenar('ascending')}>
              <FiArrowUp size={14} /> {coluna.numerica ? 'Menor → maior' : 'Ordenar A → Z'}
            </Button>
            <Button variant="ghost" size="sm" className="w-full justify-start" onPress={() => ordenar('descending')}>
              <FiArrowDown size={14} /> {coluna.numerica ? 'Maior → menor' : 'Ordenar Z → A'}
            </Button>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

// Ordenação no celular (no desktop é o menu do título da coluna).
const OPCOES_ORDEM = [
  { id: 'lancamento:ascending', nome: 'Último lançado' },
  { id: 'lancamento:descending', nome: 'Primeiro lançado' },
  { id: 'data:ascending', nome: 'Data (mais antiga)' },
  { id: 'data:descending', nome: 'Data (mais recente)' },
  { id: 'valor:descending', nome: 'Maior valor' },
  { id: 'valor:ascending', nome: 'Menor valor' },
  { id: 'estabelecimento:ascending', nome: 'Estabelecimento (A-Z)' },
];

// Cores de cada status (ponto e texto). Classes escritas por extenso para o Tailwind gerar todas.
const COR_PONTO = { warning: 'bg-warning', success: 'bg-success', accent: 'bg-accent' };
const COR_TEXTO = { warning: 'text-warning', success: 'text-success', accent: 'text-accent' };
// Fundo das ações de status ao deslizar o card (celular).
const COR_ACAO = {
  warning: 'bg-warning text-warning-foreground',
  success: 'bg-success text-success-foreground',
  accent: 'bg-accent text-accent-foreground',
};

// Valor usado para ordenar cada coluna.
const VALOR_ORDENACAO = {
  data: (tr) => tr.data,
  estabelecimento: (tr) => tr.estabelecimento.toLowerCase(),
  portador: (tr) => tr.portador.toLowerCase(),
  valor: (tr) => tr.valor,
  parcela: (tr) => tr.parcela ?? '',
  categoria: (tr) => tr.categoria ?? '',
  status: (tr) => STATUS[tr.status]?.label ?? '',
};

// Status editável na linha, com a cor do status (ponto + texto).
function StatusSelect({ tr, onChange, desabilitado, className = 'w-36' }) {
  const estilo = STATUS[tr.status] ?? STATUS.pendente;
  return (
    <Select
      aria-label={`Status de ${tr.estabelecimento}`}
      selectedKey={tr.status}
      isDisabled={desabilitado}
      onSelectionChange={(k) => onChange(tr.id, k)}
      className={className}
    >
      <Select.Trigger>
        <span className="flex items-center gap-2">
          <span className={`size-2.5 shrink-0 rounded-full ${COR_PONTO[estilo.color]}`} />
          <span className={`font-medium ${COR_TEXTO[estilo.color]}`}>{estilo.label}</span>
        </span>
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {Object.entries(STATUS).map(([k, s]) => (
            <ListBox.Item key={k} id={k} textValue={s.label}>
              <span className="flex items-center gap-2">
                <span className={`size-2.5 rounded-full ${COR_PONTO[s.color]}`} />
                <span className={COR_TEXTO[s.color]}>{s.label}</span>
              </span>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

// Categoria editável na linha: lista as categorias do cadastro.
function CategoriaSelect({ tr, categorias, onChange, desabilitado, className = 'w-40' }) {
  const itens = [
    { id: SEM_CATEGORIA, nome: 'Sem categoria' },
    ...categorias.map((c) => ({ id: c.valor, nome: properCase(c.valor) })),
  ];
  return (
    <Select
      aria-label={`Categoria de ${tr.estabelecimento}`}
      selectedKey={tr.categoria ?? SEM_CATEGORIA}
      isDisabled={desabilitado}
      onSelectionChange={(k) => onChange(tr.id, k === SEM_CATEGORIA ? '' : k)}
      className={className}
    >
      <Select.Trigger><Select.Value className="min-w-0 truncate text-sm" /><Select.Indicator /></Select.Trigger>
      <Select.Popover>
        <ListBox>
          {itens.map((i) => (
            <ListBox.Item key={i.id} id={i.id} textValue={i.nome}>{i.nome}<ListBox.ItemIndicator /></ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}

// Marca da compra rateada: abre a tela do rateio (funciona também com a fatura fechada).
// `grande` (celular): botão de verdade, com fundo e texto "Divisão", fácil de achar e de tocar.
function MarcaRateio({ tr, onRateio, grande = false }) {
  if (grande) {
    return (
      <Button size="sm" variant="secondary" aria-label={`Gerenciar a divisão de ${tr.estabelecimento}`}
        className="shrink-0 gap-1.5 font-medium text-accent" onPress={() => onRateio(tr)}>
        <FiUsers size={14} /> Divisão
      </Button>
    );
  }
  return (
    <Button size="sm" variant="ghost" aria-label={`Divisão de ${tr.estabelecimento}`}
      className="h-6 min-w-0 shrink-0 gap-1 px-2 text-xs font-medium text-accent" onPress={() => onRateio(tr)}>
      <FiUsers size={12} /> Divisão
    </Button>
  );
}

// Ações do lançamento: rateio (só nas compras rateadas), editar e excluir (editar e excluir
// ficam travados com a fatura fechada; o rateio continua disponível).
// No celular o rateio já tem o botão "Rateio" no card (`semRateio`) e os botões ficam maiores para o toque.
function AcoesLancamento({ tr, desabilitado, onEditar, onExcluir, onRateio, semRateio = false, tamanho = 'sm' }) {
  return (
    <div className="flex items-center gap-1">
      {tr.rateado && !semRateio && (
        <Button isIconOnly size={tamanho} variant="ghost" aria-label={`Administrar a divisão de ${tr.estabelecimento}`}
          onPress={() => onRateio(tr)}>
          <FiUsers size={16} />
        </Button>
      )}
      <Button isIconOnly size={tamanho} variant="ghost" aria-label={`Editar ${tr.estabelecimento}`}
        isDisabled={desabilitado} onPress={() => onEditar(tr)}>
        <FiEdit2 size={16} />
      </Button>
      <Button isIconOnly size={tamanho} variant="ghost" aria-label={`Excluir ${tr.estabelecimento}`}
        isDisabled={desabilitado} onPress={() => onExcluir(tr)}>
        <FiTrash2 size={16} />
      </Button>
    </div>
  );
}

// Páginas visíveis: primeira, última e vizinhas da atual; o resto vira '…'.
// Ex.: atual 7 de 13 -> [1, '…', 6, 7, 8, '…', 13]
function paginasVisiveis(atual, total) {
  const paginas = [];
  for (let numero = 1; numero <= total; numero += 1) {
    const ehPonta = numero === 1 || numero === total;
    const ehVizinha = Math.abs(numero - atual) <= 1;
    if (ehPonta || ehVizinha) {
      paginas.push(numero);
    } else if (paginas[paginas.length - 1] !== '…') {
      paginas.push('…');
    }
  }
  return paginas;
}

// Rodapé: resumo, páginas e itens por página. No celular só anterior / "3 de 13" / próxima.
function Rodape({ pagina, totalPaginas, onPagina, de, ate, quantidade, porPagina, onPorPagina, compacto }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-3">
      <span className="whitespace-nowrap text-sm text-muted tabular-nums">
        {quantidade === 0 ? 'Nenhum item' : `${de}–${ate} de ${quantidade}`}
      </span>

      {totalPaginas > 1 && (
        <Pagination size="sm" className="w-auto">
          <Pagination.Content>
            <Pagination.Item>
              <Pagination.Previous isDisabled={pagina === 1} onPress={() => onPagina(pagina - 1)} aria-label="Página anterior">
                <Pagination.PreviousIcon />
              </Pagination.Previous>
            </Pagination.Item>

            {compacto ? (
              <Pagination.Item>
                <span className="px-2 text-sm tabular-nums">{pagina} de {totalPaginas}</span>
              </Pagination.Item>
            ) : (
              paginasVisiveis(pagina, totalPaginas).map((item, posicao) => (
                <Pagination.Item key={item === '…' ? `reticencias-${posicao}` : item}>
                  {item === '…'
                    ? <Pagination.Ellipsis />
                    : <Pagination.Link isActive={item === pagina} onPress={() => onPagina(item)}>{item}</Pagination.Link>}
                </Pagination.Item>
              ))
            )}

            <Pagination.Item>
              <Pagination.Next isDisabled={pagina === totalPaginas} onPress={() => onPagina(pagina + 1)} aria-label="Próxima página">
                <Pagination.NextIcon />
              </Pagination.Next>
            </Pagination.Item>
          </Pagination.Content>
        </Pagination>
      )}

      <Seletor rotulo="Itens por página" itens={OPCOES_POR_PAGINA} valor={String(porPagina)}
        onChange={(valor) => onPorPagina(Number(valor))} className="w-40" />
    </div>
  );
}

export default function TransacoesLista({ transacoes, categorias = [], onStatus, onCategoria, onEditar, onExcluir, onRateio, bloqueada }) {
  const isMobile = useIsMobile();
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const [pesquisa, setPesquisa] = useState('');
  const [ordem, setOrdem] = useState(ORDEM_PADRAO);
  // Celular: card aberto pelo gesto de deslizar ({ id, lado }). Só um por vez.
  const [linhaAberta, setLinhaAberta] = useState(null);

  // Qualquer filtro novo volta para a 1ª página.
  const filtrar = (definir) => (valor) => { definir(valor); setPagina(1); };

  // Filtro do menu da coluna: grava "Coluna: valor" na pesquisa (troca o da mesma coluna, se já existir).
  const aplicarFiltroColuna = (idColuna, valor) => {
    const rotulo = COLUNAS.find((col) => col.id === idColuna).rotulo;
    const outrosTermos = separarTermos(pesquisa).filter((parte) => parte.coluna !== idColuna).map((parte) => parte.texto);
    const novoTermo = valor.trim() ? [`${rotulo}: ${valor.trim()}`] : [];
    setPesquisa([...outrosTermos, ...novoTermo].join('; '));
    setPagina(1);
  };

  // 1º filtra pela pesquisa, 2º ordena, 3º pagina.
  const termos = separarTermos(pesquisa);
  const filtradas = transacoes.filter((tr) => termos.every((parte) => {
    const textoColuna = parte.coluna
      ? TEXTO_COLUNA[parte.coluna](tr)
      : Object.values(TEXTO_COLUNA).map((ler) => ler(tr)).join(' ');
    return normalizar(textoColuna).includes(normalizar(parte.valor));
  }));

  // 'lancamento' usa a posição que o back mandou (0 = último lançado); as outras colunas leem o próprio valor.
  const posicaoNoBack = new Map(transacoes.map((tr, indice) => [tr.id, indice]));
  const lerValor = ordem.column === 'lancamento'
    ? (tr) => posicaoNoBack.get(tr.id)
    : (VALOR_ORDENACAO[ordem.column] ?? VALOR_ORDENACAO.data);
  const sentido = ordem.direction === 'descending' ? -1 : 1;
  const ordenadas = [...filtradas].sort((a, b) => {
    const valorA = lerValor(a);
    const valorB = lerValor(b);
    if (valorA < valorB) return -1 * sentido;
    if (valorA > valorB) return 1 * sentido;
    return 0;
  });

  const totalPaginas = Math.max(1, Math.ceil(ordenadas.length / porPagina));
  const atual = Math.min(pagina, totalPaginas);
  const inicio = (atual - 1) * porPagina;
  const itens = ordenadas.slice(inicio, inicio + porPagina);

  // Celular: separador por dia ("sex., 14/12 ─── R$ 697,60 · 3"). Só nas ordens por data ou por lançamento,
  // onde os gastos do mesmo dia ficam juntos (por valor ou nome viraria um separador por card).
  // O total e a quantidade do dia contam TODOS os gastos filtrados daquele dia, não só os desta página.
  const agruparPorDia = ordem.column === 'data' || ordem.column === 'lancamento';
  const totaisPorDia = new Map();
  if (agruparPorDia) {
    ordenadas.forEach((tr) => {
      const dia = totaisPorDia.get(tr.data) ?? { total: 0, quantidade: 0 };
      totaisPorDia.set(tr.data, { total: dia.total + tr.valor, quantidade: dia.quantidade + 1 });
    });
  }
  const temFiltro = termos.length > 0;

  // Valor atual do filtro de cada coluna (para abrir o menu já preenchido).
  const filtroDaColuna = (idColuna) => termos.find((parte) => parte.coluna === idColuna)?.valor ?? '';

  const campoPesquisa = (
    <div>
      <SearchField aria-label="Pesquisar lançamentos" value={pesquisa} onChange={filtrar(setPesquisa)} fullWidth>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder="Pesquisar... ou Coluna: valor (ex.: Portador: Gabriel; Categoria: mercado)" />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
    </div>
  );

  // Ordenação no celular (no PC é o menu do título da coluna).
  const seletorOrdem = (
    <Seletor rotulo="Ordenar" itens={OPCOES_ORDEM} valor={`${ordem.column}:${ordem.direction}`}
      onChange={(valor) => { const [column, direction] = valor.split(':'); setOrdem({ column, direction }); }}
      className="w-full" />
  );

  const rodape = (
    <Rodape
      pagina={atual} totalPaginas={totalPaginas} onPagina={setPagina}
      de={ordenadas.length ? inicio + 1 : 0} ate={inicio + itens.length} quantidade={ordenadas.length}
      porPagina={porPagina} onPorPagina={filtrar(setPorPagina)} compacto={isMobile}
    />
  );

  const vazio = (
    <p className="rounded-xl border border-dashed border-separator p-6 text-center text-sm text-muted">
      Nenhum lançamento encontrado{temFiltro ? ' com esses filtros' : ''}.
    </p>
  );

  if (isMobile) {
    return (
      <div className="space-y-3">
        {/* A pesquisa fica presa embaixo do topo enquanto a lista rola (o <main> do celular é quem rola). */}
        <div className="sticky top-0 z-20 -mx-4 bg-background/95 px-4 py-2 backdrop-blur">{campoPesquisa}</div>
        {seletorOrdem}
        {itens.length === 0 ? vazio : itens.map((tr, posicao) => (
          <Fragment key={tr.id}>
          {/* separador do dia: aparece quando a data muda em relação ao card anterior */}
          {agruparPorDia && (posicao === 0 || itens[posicao - 1].data !== tr.data) && (
            <SeparadorDia data={tr.data} resumo={totaisPorDia.get(tr.data)} primeiro={posicao === 0} />
          )}
          {/* Deslizar para a direita: trocar o status. Para a esquerda: editar ou excluir. Fatura fechada não desliza. */}
          <LinhaDeslizavel
            aberta={linhaAberta?.id === tr.id ? linhaAberta.lado : null}
            onAbrir={(lado) => setLinhaAberta(lado ? { id: tr.id, lado } : null)}
            desabilitado={bloqueada}
            acoesInicio={Object.entries(STATUS).map(([chave, s]) => ({
              id: chave,
              rotulo: `Marcar ${tr.estabelecimento} como ${s.label}`,
              rotuloCurto: chave === 'no_fechamento' ? 'Fechamento' : s.label,
              icone: chave === tr.status ? FiCheck : undefined,
              cor: COR_ACAO[s.color],
              aoTocar: () => onStatus(tr.id, chave),
            }))}
            acoesFim={[
              { id: 'editar', rotulo: `Editar ${tr.estabelecimento}`, rotuloCurto: 'Editar', icone: FiEdit2, cor: 'bg-default text-foreground', aoTocar: () => onEditar(tr) },
              { id: 'excluir', rotulo: `Excluir ${tr.estabelecimento}`, rotuloCurto: 'Excluir', icone: FiTrash2, cor: 'bg-danger text-danger-foreground', aoTocar: () => onExcluir(tr) },
            ]}
          >
          <Card className={`gap-2 p-3 ${tr.rateado ? 'border border-accent/40 bg-accent/5' : ''}`}>
            <Card.Content className="gap-2">
              {/* 1ª linha: à esquerda nome (até 2 linhas) e data, portador, parcela e divisão; à direita valor e, embaixo dele, editar e excluir. */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="line-clamp-2 break-words text-sm font-medium">{tr.estabelecimento}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                    {/* com separador por dia a data já está no topo do grupo: o card mostra só o portador */}
                    <span>{agruparPorDia ? tr.portador.split(' ')[0] : `${dataCurta(tr.data)} · ${tr.portador.split(' ')[0]}`}</span>
                    {tr.parcela && tr.parcela !== '-' && <Chip size="sm" variant="soft">{tr.parcela}</Chip>}
                    {tr.rateado && <MarcaRateio tr={tr} onRateio={onRateio} grande />}
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end">
                  <p className="font-semibold tabular-nums">{moedaTela(tr.valor)}</p>
                  {tr.recebido > 0 && <p className="text-xs text-accent tabular-nums">recebido {moedaTela(tr.recebido)}</p>}
                  <AcoesLancamento tr={tr} desabilitado={bloqueada} onEditar={onEditar} onExcluir={onExcluir}
                    onRateio={onRateio} semRateio tamanho="md" />
                </div>
              </div>
              {/* 2ª linha: status (largura fixa, para alinhar entre os cards) e categoria (o resto da largura, em uma linha só). */}
              <div className="grid grid-cols-[10rem_minmax(0,1fr)] gap-2">
                <StatusSelect tr={tr} onChange={onStatus} desabilitado={bloqueada} className="w-full min-w-0" />
                <CategoriaSelect tr={tr} categorias={categorias} onChange={onCategoria} desabilitado={bloqueada} className="w-full min-w-0" />
              </div>
            </Card.Content>
          </Card>
          </LinhaDeslizavel>
          </Fragment>
        ))}
        {rodape}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {campoPesquisa}
      <Table>
        <Table.ScrollContainer>
          <Table.Content aria-label="Lançamentos da fatura" className="min-w-[760px]">
            <Table.Header>
              {COLUNAS.map((col, posicao) => (
                <Table.Column key={col.id} id={col.id} isRowHeader={posicao === 0}>
                  <MenuColuna
                    coluna={col}
                    ordem={ordem}
                    filtroAtual={filtroDaColuna(col.id)}
                    onOrdenar={(direction) => setOrdem({ column: col.id, direction })}
                    onFiltrar={(valor) => aplicarFiltroColuna(col.id, valor)}
                  />
                </Table.Column>
              ))}
              <Table.Column id="acoes">Ações</Table.Column>
            </Table.Header>
            <Table.Body renderEmptyState={() => (
              <p className="p-6 text-center text-sm text-muted">
                Nenhum lançamento encontrado{temFiltro ? ' com esses filtros' : ''}.
              </p>
            )}>
              {itens.map((tr) => (
                <Table.Row key={tr.id} id={tr.id} className={tr.rateado ? 'bg-accent/10' : undefined}>
                  <Table.Cell>{dataCurta(tr.data)}</Table.Cell>
                  <Table.Cell className="max-w-56" title={tr.estabelecimento}>
                    <div className="flex items-center gap-2">
                      <span className="truncate">{tr.estabelecimento}</span>
                      {tr.rateado && <MarcaRateio tr={tr} onRateio={onRateio} />}
                    </div>
                  </Table.Cell>
                  <Table.Cell className="whitespace-nowrap" title={tr.portador}>{tr.portador.split(' ')[0]}</Table.Cell>
                  <Table.Cell className="whitespace-nowrap tabular-nums">
                    <div>{moedaTela(tr.valor)}</div>
                    {tr.recebido > 0 && <div className="text-xs text-accent">recebido {moedaTela(tr.recebido)}</div>}
                  </Table.Cell>
                  <Table.Cell>{tr.parcela ?? '—'}</Table.Cell>
                  <Table.Cell><CategoriaSelect tr={tr} categorias={categorias} onChange={onCategoria} desabilitado={bloqueada} /></Table.Cell>
                  <Table.Cell><StatusSelect tr={tr} onChange={onStatus} desabilitado={bloqueada} /></Table.Cell>
                  <Table.Cell><AcoesLancamento tr={tr} desabilitado={bloqueada} onEditar={onEditar} onExcluir={onExcluir} onRateio={onRateio} /></Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
        <Table.Footer>{rodape}</Table.Footer>
      </Table>
    </div>
  );
}
