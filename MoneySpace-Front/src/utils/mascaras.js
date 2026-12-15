// Formatação automática enquanto a pessoa digita: data (sem digitar "/") e dinheiro (sem digitar "," nem ".").
import { lerValor } from './planilhaLancamentos';

const doisDecimais = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// 1234.5 -> '1.234,50'
export const formatarDinheiro = (numero) => doisDecimais.format(Number(numero) || 0);

// Os números entram pelos centavos, como em maquininha: 1 -> '0,01', 25000 -> '250,00'.
export function mascaraDinheiro(texto) {
  const digitos = String(texto).replace(/\D/g, '').slice(0, 12);
  return digitos ? formatarDinheiro(Number(digitos) / 100) : '';
}

// Tira o ponto de milhar antes de enviar: '1.234,50' -> '1234,50' (o back só troca a vírgula).
export const semMilhar = (texto) => String(texto).replace(/\./g, '');

// Propriedades de um campo de dinheiro. Valor colado é lido como está ("250" = 250,00, não 2,50).
export const campoDinheiro = (alterar) => ({
  inputMode: 'decimal',
  onChange: (e) => alterar(mascaraDinheiro(e.target.value)),
  onPaste: (e) => {
    const numero = lerValor(e.clipboardData.getData('text'));
    if (numero === null) return;
    e.preventDefault();
    alterar(formatarDinheiro(numero));
  },
});

// '05122026' -> '05/12/2026'. Quem digitar a barra também pode ('5/12' vira '05/12').
export function mascaraData(texto) {
  if (String(texto).includes('-')) return String(texto); // data no formato aaaa-mm-dd fica como está
  const partes = [''];
  for (const caractere of String(texto)) {
    const atual = partes.length - 1;
    const tamanho = atual < 2 ? 2 : 4;
    if (/\d/.test(caractere)) {
      if (partes[atual].length < tamanho) partes[atual] += caractere;
      else if (atual < 2) partes.push(caractere);
    } else if (caractere === '/' && atual < 2 && partes[atual]) {
      partes[atual] = partes[atual].padStart(2, '0');
      partes.push('');
    }
  }
  return partes.join('/');
}
