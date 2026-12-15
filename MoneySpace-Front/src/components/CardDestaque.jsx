// Envolve um card e faz um anel verde aparecer e sumir quando o `valor` muda por AÇÃO do usuário
// (ex.: trocar o status de um lançamento e ver o total mudar). Sem isso o número troca em silêncio.
//
// `chave` identifica o conjunto de dados mostrado (ex.: o id da fatura). Quando a chave muda, o card
// está mostrando OUTROS dados (trocou de cartão ou de mês): não é efeito da ação, então não pisca.
import { useEffect, useRef } from 'react';

export default function CardDestaque({ valor, chave, className = '', children }) {
  const caixa = useRef(null);
  const anterior = useRef({ valor, chave });

  useEffect(() => {
    const antes = anterior.current;
    anterior.current = { valor, chave };

    // primeira exibição, outro conjunto de dados ou mesmo valor: nada a destacar
    if (antes.chave !== chave || antes.valor === valor) return;

    const elemento = caixa.current;
    if (!elemento) return;

    // reinicia a animação mesmo se o valor mudar de novo antes dela acabar
    elemento.classList.remove('card-destaque');
    void elemento.offsetWidth; // força o navegador a "esquecer" a animação anterior
    elemento.classList.add('card-destaque');
  }, [valor, chave]);

  // Tira a classe no fim para o card poder piscar de novo na próxima mudança.
  // Só vale o fim DESTA animação: animações de elementos dentro do card (ex.: um esqueleto) também
  // disparam este evento, porque ele sobe até aqui, e não podem encerrar o destaque antes da hora.
  const aoTerminar = (evento) => {
    if (evento.animationName === 'card-destaque') evento.currentTarget.classList.remove('card-destaque');
  };

  return (
    // mesmo arredondamento do Card do HeroUI, para o anel acompanhar a borda do card
    <div
      ref={caixa}
      onAnimationEnd={aoTerminar}
      className={className}
      style={{ borderRadius: 'min(32px, var(--radius-3xl))' }}
    >
      {children}
    </div>
  );
}
