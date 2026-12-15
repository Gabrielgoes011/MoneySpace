// Planilha do lançamento em massa: colunas, leitura dos valores (digitados, colados ou vindos do Excel),
// conferência de cada linha e o arquivo modelo. As libs de Excel só são carregadas quando usadas.
import { STATUS } from './statusFatura';

export const COLUNAS = [
  { chave: 'data', titulo: 'Data', largura: 14 },
  { chave: 'estabelecimento', titulo: 'Estabelecimento', largura: 36 },
  { chave: 'valor', titulo: 'Valor', largura: 14 },
  { chave: 'categoria', titulo: 'Categoria', largura: 20 },
  { chave: 'pessoa', titulo: 'Pessoa', largura: 24 },
  { chave: 'parcela', titulo: 'Parcela', largura: 12 },
  { chave: 'status', titulo: 'Status', largura: 16 },
];

export const MAXIMO_LINHAS = 300;

let proximoId = 0;
export const novaLinha = (valores = {}) => ({
  id: ++proximoId,
  ...Object.fromEntries(COLUNAS.map((coluna) => [coluna.chave, ''])),
  ...valores,
});

export const linhaVazia = (linha) => COLUNAS.every((coluna) => String(linha[coluna.chave]).trim() === '');

// Compara textos sem diferença de maiúsculas, acentos e espaços sobrando.
export const normalizar = (texto) => String(texto ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\s+/g, ' ').trim().toLowerCase();

const isoValida = (ano, mes, dia) => {
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  const confere = data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
  return confere ? data.toISOString().slice(0, 10) : null;
};

// Aceita dd/mm/aaaa, dd/mm/aa, dd/mm e aaaa-mm-dd. Sem ano: usa o da competência
// (mês maior que o da competência é do ano anterior, ex.: compra de dezembro na fatura de janeiro).
export function lerData(texto, competencia) {
  const limpo = String(texto).trim();
  const iso = limpo.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return isoValida(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const br = limpo.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/);
  if (!br) return null;

  const dia = Number(br[1]);
  const mes = Number(br[2]);
  let ano = Number(br[3]);
  if (!br[3]) {
    const [anoFatura, mesFatura] = competencia.split('-').map(Number);
    ano = mes > mesFatura ? anoFatura - 1 : anoFatura;
  } else if (br[3].length === 2) {
    ano += 2000;
  }
  return isoValida(ano, mes, dia);
}

// "R$ 1.234,56", "1234,5", "1.234" e "12.50" viram número. Inválido ou não positivo vira null.
export function lerValor(texto) {
  let limpo = String(texto).replace(/R\$|\s/g, '');
  if (limpo.includes(',')) limpo = limpo.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) limpo = limpo.replace(/\./g, '');
  if (!/^\d+(\.\d+)?$/.test(limpo)) return null;
  const numero = Math.round(Number(limpo) * 100) / 100;
  return numero > 0 ? numero : null;
}

const chaveStatus = (texto) => {
  const procurado = normalizar(texto);
  if (!procurado) return 'pendente';
  return Object.keys(STATUS).find((chave) =>
    [chave, STATUS[chave].label, STATUS[chave].valorBanco].some((opcao) => normalizar(opcao) === procurado)) ?? null;
};

const chaveRepetido = (iso, valor, estabelecimento) => `${iso}|${valor}|${normalizar(estabelecimento)}`;

// Confere todas as linhas preenchidas. Devolve, por id: erros (por coluna), aviso e o gasto pronto para enviar.
export function conferirLinhas(linhas, { competencia, usuarios, categorias, lancamentos }) {
  const jaVistos = new Set(lancamentos.map((l) => chaveRepetido(l.data, l.valor, l.estabelecimento)));
  const conferencia = new Map();

  for (const linha of linhas) {
    if (linhaVazia(linha)) continue;

    const iso = lerData(linha.data, competencia);
    const valor = lerValor(linha.valor);
    const estabelecimento = linha.estabelecimento.replace(/\s+/g, ' ').trim();
    const categoria = categorias.find((c) => normalizar(c.valor) === normalizar(linha.categoria));
    const pessoa = usuarios.find((u) => normalizar(u.nome) === normalizar(linha.pessoa));
    const status = chaveStatus(linha.status);

    const erros = {};
    if (!iso) erros.data = 'Data inválida (use dd/mm/aaaa)';
    if (estabelecimento.length < 2 || estabelecimento.length > 255) erros.estabelecimento = 'Informe o estabelecimento';
    if (valor === null) erros.valor = 'Valor inválido';
    if (linha.categoria.trim() && !categoria) erros.categoria = 'Categoria não cadastrada';
    if (linha.pessoa.trim() && !pessoa) erros.pessoa = 'Pessoa não encontrada na família';
    if (linha.parcela.trim().length > 20) erros.parcela = 'Parcela muito longa';
    if (!status) erros.status = 'Status desconhecido';

    let aviso = '';
    if (iso && valor !== null) {
      const chave = chaveRepetido(iso, valor, estabelecimento);
      if (jaVistos.has(chave)) aviso = 'Parece repetido (mesma data, valor e estabelecimento)';
      jaVistos.add(chave);
    }

    const valido = Object.keys(erros).length === 0;
    conferencia.set(linha.id, {
      erros,
      aviso,
      categoria: categoria?.valor,
      pessoa: pessoa?.nome,
      status,
      valor,
      gasto: valido
        ? {
            dataCompra: iso,
            estabelecimento,
            valor,
            idUsuario: pessoa?.id,
            categoria: categoria?.valor,
            parcela: linha.parcela.trim() || '-',
            statusTransacao: STATUS[status].valorBanco,
          }
        : null,
    });
  }
  return conferencia;
}

const ehCabecalho = (celulas) => {
  const nomes = celulas.map(normalizar);
  return nomes.includes('data') && nomes.includes('valor');
};

// Texto copiado do Excel (colunas separadas por TAB, linhas por quebra). Ignora a linha de título.
export function lerColado(texto) {
  const matriz = texto.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((linha) => linha.split('\t'));
  return ehCabecalho(matriz[0]) ? matriz.slice(1) : matriz;
}

// Célula do Excel -> texto da grade. Data vem como Date em UTC.
const textoDaCelula = (celula, chave) => {
  if (celula === null || celula === undefined) return '';
  if (celula instanceof Date) return celula.toISOString().slice(0, 10).split('-').reverse().join('/');
  if (typeof celula === 'number' && chave === 'valor') return celula.toFixed(2).replace('.', ',');
  return String(celula).trim();
};

// Lê o .xlsx pelos títulos das colunas (a ordem não importa).
export async function lerExcel(arquivo) {
  const { readSheet } = await import('read-excel-file/browser');
  const [titulos = [], ...dados] = await readSheet(arquivo);
  const nomes = titulos.map(normalizar);
  const posicoes = COLUNAS.map((coluna) => nomes.indexOf(normalizar(coluna.titulo)));

  const faltando = ['data', 'estabelecimento', 'valor']
    .filter((chave) => posicoes[COLUNAS.findIndex((c) => c.chave === chave)] < 0);
  if (faltando.length > 0) {
    throw new Error('A planilha precisa das colunas Data, Estabelecimento e Valor. Use o modelo.');
  }

  return dados
    .map((celulas) => novaLinha(Object.fromEntries(
      COLUNAS.map((coluna, i) => [coluna.chave, textoDaCelula(celulas[posicoes[i]], coluna.chave)]),
    )))
    .filter((linha) => !linhaVazia(linha));
}

// Planilha em branco, só com os títulos.
export async function baixarModelo() {
  const { default: escreverExcel } = await import('write-excel-file/browser');
  const titulos = COLUNAS.map((coluna) => ({ value: coluna.titulo, fontWeight: 'bold' }));
  await escreverExcel([titulos], { columns: COLUNAS.map((coluna) => ({ width: coluna.largura })) })
    .toFile('moneyspace-modelo-gastos.xlsx');
}
