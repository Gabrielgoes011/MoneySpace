// Faixa com os totais da fatura (aba "Resumo" no celular, topo da coluna dos lançamentos no PC).
//
// Celular: o "Total da fatura" ocupa a linha inteira (é o número principal) e embaixo ficam os 3 status
// lado a lado, cada um com o ponto na mesma cor do status da lista (verde, amarelo, verde da marca).
// PC (md+): os 4 numa linha só.
//
// Cada card pisca quando o próprio total muda por ação do usuário (ex.: trocar o status de um lançamento).
// `chave` = id da fatura mostrada: ao trocar de fatura os cards NÃO piscam (são outros dados).
import { Card } from '@heroui/react';
import { moedaTela as moeda } from '../../../utils/formatar';
import CardDestaque from '../../../components/CardDestaque';

// Cores escritas por extenso para o Tailwind gerar as classes.
const PONTO = { success: 'bg-success', warning: 'bg-warning', accent: 'bg-accent' };

export default function ResumoFaturaFaixa({ c, chave }) {
  const status = [
    { rotulo: 'Na hora', valor: c.pago, cor: 'success' },
    { rotulo: 'Pendente', valor: c.pendente, cor: 'warning', sub: c.recebido > 0 ? `recebido ${moeda(c.recebido)}` : null },
    { rotulo: 'No fechamento', valor: c.fechamento, cor: 'accent' },
  ];

  return (
    <div className="grid grid-cols-3 gap-2 md:grid-cols-4 md:gap-3">
      {/* Total: linha inteira no celular, 1ª coluna no PC */}
      <CardDestaque valor={c.bruto} chave={chave} className="col-span-3 md:col-span-1 [&>*]:h-full">
        <Card className="p-4">
          <Card.Content className="gap-1">
            <span className="text-xs text-muted">Total da fatura</span>
            <span className="text-2xl font-bold tabular-nums text-accent md:text-xl">{moeda(c.bruto)}</span>
          </Card.Content>
        </Card>
      </CardDestaque>

      {status.map((item) => (
        // [&>*]:h-full: o Card enche o envoltório, então os 3 ficam com a mesma altura mesmo se um tiver a linha extra
        <CardDestaque key={item.rotulo} valor={item.valor} chave={chave} className="min-w-0 [&>*]:h-full">
          <Card className="p-3 md:p-4">
            <Card.Content className="min-w-0 gap-1">
              <span className="flex items-center gap-1.5 text-xs text-muted">
                <span className={`size-2 shrink-0 rounded-full ${PONTO[item.cor]}`} aria-hidden="true" />
                <span className="truncate">{item.rotulo}</span>
              </span>
              {/* o tamanho acompanha a largura da tela: "R$ 12.345,67" cabe numa coluna de 1/3 sem quebrar */}
              <span className="whitespace-nowrap text-[clamp(0.8rem,3.6vw,1rem)] font-bold tabular-nums md:text-lg">
                {moeda(item.valor)}
              </span>
              {item.sub && <span className="truncate text-[11px] text-accent">{item.sub}</span>}
            </Card.Content>
          </Card>
        </CardDestaque>
      ))}
    </div>
  );
}
