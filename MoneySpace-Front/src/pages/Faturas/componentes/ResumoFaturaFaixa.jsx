// Faixa compacta com os totais da fatura, no topo da coluna dos lançamentos (PC).
// Cada card pisca quando o próprio total muda por ação do usuário (ex.: trocar o status de um lançamento).
// `chave` = id da fatura mostrada: ao trocar de fatura os cards NÃO piscam (são outros dados).
import { Card } from '@heroui/react';
import { moedaTela as moeda } from '../../../utils/formatar';
import CardDestaque from '../../../components/CardDestaque';

export default function ResumoFaturaFaixa({ c, chave }) {
  const itens = [
    { rotulo: 'Total da fatura', valor: c.bruto, destaque: true },
    { rotulo: 'Na hora', valor: c.pago },
    { rotulo: 'Pendente', valor: c.pendente, sub: c.recebido > 0 ? `já recebido da divisão ${moeda(c.recebido)}` : null },
    { rotulo: 'No fechamento', valor: c.fechamento },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {itens.map((item) => (
        // [&>*]:h-full: o Card enche o espaço do envoltório, então todos os cards da linha seguem com a mesma altura
        <CardDestaque key={item.rotulo} valor={item.valor} chave={chave} className="[&>*]:h-full">
          <Card>
            <Card.Content className="gap-0.5 p-4">
              <span className="text-xs text-muted">{item.rotulo}</span>
              <span className={`font-bold tabular-nums ${item.destaque ? 'text-xl text-accent' : 'text-lg'}`}>
                {moeda(item.valor)}
              </span>
              {item.sub && <span className="text-xs text-accent">{item.sub}</span>}
            </Card.Content>
          </Card>
        </CardDestaque>
      ))}
    </div>
  );
}
