// Esqueletos de carregamento: mostram a FORMA da tela enquanto os dados chegam, em vez de um spinner no vazio.
// A tela já "existe" antes de os números chegarem, e o conteúdo não pula quando eles aparecem.
// Servem só para a primeira carga. Ao trocar de cartão ou mês, a tela mantém o conteúdo anterior esmaecido.
import { Card, Skeleton } from '@heroui/react';

// Um card de total (rótulo, valor e legenda)
function EsqueletoCard({ className = '' }) {
  return (
    <Card className={className}>
      <Card.Content className="gap-2">
        <Skeleton className="h-3 w-20 rounded-md" />
        <Skeleton className="h-6 w-28 rounded-md" />
        <Skeleton className="h-3 w-24 rounded-md" />
      </Card.Content>
    </Card>
  );
}

// Faixa de totais (Início e Faturas)
export function EsqueletoResumo({ quantidade = 4, className = 'grid grid-cols-2 gap-3 md:grid-cols-4' }) {
  return (
    <div className={className} aria-hidden="true">
      {Array.from({ length: quantidade }, (_, i) => <EsqueletoCard key={i} />)}
    </div>
  );
}

// Lista de linhas (lançamentos, usuários...). Cada linha é um card no celular e uma faixa no PC.
export function EsqueletoLista({ linhas = 5 }) {
  return (
    <div className="space-y-2" aria-hidden="true">
      {Array.from({ length: linhas }, (_, i) => (
        <Card key={i}>
          <Card.Content className="gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-4 w-40 rounded-md" />
                <Skeleton className="h-3 w-24 rounded-md" />
              </div>
              <Skeleton className="h-5 w-20 rounded-md" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
            </div>
          </Card.Content>
        </Card>
      ))}
    </div>
  );
}

// Início: seletores, 6 cards de total e os dois blocos de análise
export function EsqueletoInicio() {
  return (
    <div className="space-y-5 md:space-y-6" role="status" aria-label="Carregando o painel">
      <EsqueletoResumo quantidade={6} className="grid grid-cols-2 gap-3 lg:grid-cols-6" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><Card.Content className="gap-3">
          <Skeleton className="h-4 w-32 rounded-md" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </Card.Content></Card>
        <Card><Card.Content className="gap-3">
          <Skeleton className="h-4 w-40 rounded-md" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </Card.Content></Card>
      </div>
    </div>
  );
}

// Faturas: faixa de totais e a lista de lançamentos (a conferência fica à esquerda no PC)
export function EsqueletoFatura({ celular = false }) {
  return (
    <div className="space-y-4" role="status" aria-label="Carregando a fatura">
      <EsqueletoResumo />
      {!celular && <Skeleton className="h-4 w-48 rounded-md" />}
      <EsqueletoLista linhas={celular ? 4 : 6} />
    </div>
  );
}
