// Textos dos relatórios (WhatsApp e copiar resumo). Sem jsPDF de propósito: o gerador de PDF
// (relatorioFatura.js) é pesado e só é carregado quando o usuário pede o PDF.
import { moeda, categoriaTela } from './formatar';

// Texto curto para mandar no WhatsApp (resumo que cabe numa mensagem).
export function montarTextoResumo(relatorio) {
  const { cabecalho, resumo, porPortador } = relatorio;
  const linhasPorPessoa = porPortador.map((p) => `- ${p.nome}: ${moeda(p.total)}`).join('\n');

  return [
    `*${cabecalho.titulo} - ${cabecalho.nomeCartao} ${cabecalho.finalCartao}*`,
    `Fecha ${cabecalho.dataFechamento} | vence ${cabecalho.dataVencimento}`,
    '',
    `Total da fatura: *${moeda(resumo.totalGeral)}*`,
    `Na hora: ${moeda(resumo.totalNaHora)} | Pendente: ${moeda(resumo.totalPendente)} | No fechamento: ${moeda(resumo.totalNoFechamento)}`,
    `Reserva: ${moeda(resumo.saldoReserva)} | ${resumo.sobraOuFalta >= 0 ? 'Sobra' : 'Falta'}: ${moeda(Math.abs(resumo.sobraOuFalta))}`,
    '',
    'Por pessoa:',
    linhasPorPessoa,
  ].join('\n');
}

// Texto curto do relatório por semana, para o WhatsApp.
export function montarTextoSemanal(relatorio) {
  const { cabecalho, totalGeral, semanas, categoriasDetalhe, parcelasAnteriores } = relatorio;
  const linhasSemanas = semanas.map((semana) => `- ${semana.rotulo} (${semana.periodo}): ${moeda(semana.total)}`).join('\n');
  const linhasCategorias = categoriasDetalhe.map((c) => `- ${categoriaTela(c.nome)}: ${moeda(c.total)}`).join('\n');

  return [
    `*${cabecalho.titulo} - ${cabecalho.nomeCartao} ${cabecalho.finalCartao}*`,
    `Gasto por semana (total ${moeda(totalGeral)}):`,
    linhasSemanas,
    '',
    'Por categoria:',
    linhasCategorias,
    ...(parcelasAnteriores?.quantidade > 0
      ? ['', `Parcelas de faturas anteriores: ${moeda(parcelasAnteriores.total)} (${parcelasAnteriores.quantidade})`]
      : []),
  ].join('\n');
}

// Uma pessoa do rateio, em uma frase: só mostra o que faz sentido (sem "falta R$ 0,00").
export function descreverParteRateio(parte) {
  if (parte.absorvido) return 'absorvido (quem adiantou assume)';
  if (parte.falta <= 0) return `pagou ${moeda(parte.pago)} (quitado)`;
  if (parte.pago <= 0) return `falta ${moeda(parte.falta)}`;
  return `pagou ${moeda(parte.pago)}, falta ${moeda(parte.falta)}`;
}

// Texto curto das pendências para o WhatsApp: o total, o vencimento e o que falta pagar.
export function montarTextoPendencias(relatorio) {
  const { cabecalho, totalPendente, quantidadePendente, aReceber, porPessoa, lancamentos } = relatorio;
  const titulo = `*Pendências - ${cabecalho.titulo} - ${cabecalho.nomeCartao} ${cabecalho.finalCartao}*`;

  if (lancamentos.length === 0) {
    return [titulo, 'Nada pendente nesta fatura.'].join('\n');
  }

  // Cada compra: se for rachada, mostra o total da linha e o que ainda falta; senão, só o valor
  const linhasItens = lancamentos.flatMap((l) => {
    const parcela = l.parcela && l.parcela !== '-' ? ` (${l.parcela})` : '';
    const linhaCompra = l.recebido > 0
      ? `${l.dataCompra} - ${l.estabelecimento}${parcela} - total ${moeda(l.valor)}, falta ${moeda(l.valorLiquido)}`
      : `${l.dataCompra} - ${l.estabelecimento}${parcela} - ${moeda(l.valor)}`;
    if (!l.rateio) return [linhaCompra];

    const linhasPartes = l.rateio.map((p) => `   ${p.nome}: ${descreverParteRateio(p)}`);
    return [linhaCompra, ...linhasPartes];
  }).join('\n');

  return [
    titulo,
    `Vence ${cabecalho.dataVencimento}`,
    `Total pendente: *${moeda(totalPendente)}* (${quantidadePendente} lançamento(s))`,
    ...(relatorio.recebidoRateio > 0 ? [`Já recebido da divisão: ${moeda(relatorio.recebidoRateio)}`] : []),
    ...(aReceber > 0 ? [`Falta receber da divisão: *${moeda(aReceber)}*`] : []),
    '',
    'Resumo por usuário:',
    porPessoa.map((p) => `- ${p.nome}: ${moeda(p.total)}`).join('\n'),
    '',
    'O que falta pagar:',
    linhasItens,
  ].join('\n');
}
