// Cards de total do Início. O "Status da conferência" (coberta ou falta) é a informação que decide a ação,
// então tem destaque: cor própria, ícone, texto grande e, no celular, aparece logo depois do total.
// As classes `order-*` só mudam a ordem VISUAL (no celular o status sobe para o 2º lugar; no PC volta ao fim).
import { Card } from '@heroui/react';
import { FiAlertTriangle, FiCheckCircle } from 'react-icons/fi';
import { moedaTela as moeda } from '../../../utils/formatar';

export default function ResumoCards({ c }) {
  const coberta = c.diferenca >= 0;
  const exata = Math.abs(c.diferenca) < 0.005;

  const itens = [
    { t: 'Total da fatura', v: c.bruto, d: 'Gastos do mês no cartão', ordem: 'order-1 lg:order-1' },
    { t: 'Na hora', v: c.pago, d: 'Já debitado da conta', ordem: 'order-3 lg:order-2' },
    { t: 'Pendente', v: c.pendente, d: c.recebido > 0 ? `Já recebido da divisão: ${moeda(c.recebido)}` : 'Aguardando transferir', ordem: 'order-4 lg:order-3' },
    { t: 'No fechamento', v: c.fechamento, d: 'Parcelas e fixas', ordem: 'order-5 lg:order-4' },
    { t: 'Meta na reserva', v: c.meta, d: 'Deveria estar guardado', ordem: 'order-6 lg:order-5' },
  ];

  const corStatus = coberta ? 'text-success' : 'text-danger';
  const fundoStatus = coberta ? 'border-success/40 bg-success/10' : 'border-danger/40 bg-danger/10';
  const IconeStatus = coberta ? FiCheckCircle : FiAlertTriangle;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
      {itens.map((i, n) => (
        <Card key={i.t} className={`${i.ordem} ${n === 0 ? 'col-span-2 lg:col-span-1' : ''}`}>
          <Card.Content className="gap-1">
            <span className="text-xs text-muted">{i.t}</span>
            <span className={`${n === 0 ? 'text-2xl' : 'text-lg'} font-bold tabular-nums lg:text-lg`}>{moeda(i.v)}</span>
            <span className="text-xs text-muted">{i.d}</span>
          </Card.Content>
        </Card>
      ))}

      <Card className={`order-2 col-span-2 border lg:order-6 lg:col-span-1 ${fundoStatus}`}>
        <Card.Content className="gap-1">
          <span className="text-xs text-muted">Status da conferência</span>
          <span className={`flex items-center gap-2 text-xl font-bold uppercase tracking-wide ${corStatus}`}>
            <IconeStatus size={22} aria-hidden="true" />
            {coberta ? 'Coberta' : 'Falta'}
          </span>
          <span className="text-xs text-muted tabular-nums">
            {exata ? 'Reserva no valor exato' : `${coberta ? 'Sobram' : 'Faltam'} ${moeda(Math.abs(c.diferenca))} na reserva`}
          </span>
        </Card.Content>
      </Card>
    </div>
  );
}
