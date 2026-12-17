// Barra de navegação do celular: cápsula flutuante que ENCOLHE quando a página rola para baixo e volta ao tamanho
// normal quando rola para cima (estilo Instagram). O estado `compacta` vem do hook useBarraCompacta.
//
// Normal  : largura quase total, ícone + texto, alvos de 48 px.
// Compacta: cápsula mais estreita e mais baixa, só os ícones (o texto some, mas continua para leitores de tela
//           pelo aria-label), alvos de 40 px.
//
// A mudança de tamanho é uma transição de CSS (largura, altura e opacidade do texto). Transição se interrompe
// no meio: se o usuário inverter o sentido da rolagem, a barra volta daquele ponto, sem pular.
// O botão "+" flutuante de Faturas acompanha a barra pela variável --barra-altura-atual (ver index.css).
import { NavLink } from 'react-router-dom';

const MOVIMENTO = 'duration-(--dur-lenta) ease-(--ease-entrada)';

export default function BarraInferior({ itens, compacta, aoTocar }) {
  return (
    // Cápsula flutuante: fica por cima do conteúdo, que passa por baixo com um leve desfoque.
    // O item ativo ganha uma "pílula" de fundo verde claro com o ícone e o texto em verde.
    <nav
      aria-label="Navegação principal"
      onClick={aoTocar}
      // Largura: a `width` fica sempre igual e o que anima é o `max-width`, entre dois valores que o navegador
      // converte em pixels (vw e rem). O Safari do iPhone NÃO anima a troca entre `calc(100% - …)` e `min(…)`:
      // só pulava para o tamanho final. Com max-width em pixels ele desliza igual ao Chrome.
      className={`barra-nav fixed bottom-(--barra-fundo) left-1/2 z-40 flex w-[calc(100%-1.5rem)] -translate-x-1/2 items-center justify-around gap-1 rounded-full border border-separator bg-background/80 shadow-lg backdrop-blur-xl transition-[max-width,padding] ${MOVIMENTO} ${
        compacta ? 'max-w-[16rem] p-1' : 'max-w-[calc(100vw-1.5rem)] p-1.5'}`}
    >
      {itens.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          aria-label={label}
          className={({ isActive }) =>
            `flex flex-1 flex-col items-center justify-center rounded-full px-2 text-xs font-medium transition-[min-height,gap,background-color,color] ${MOVIMENTO} ${
              compacta ? 'min-h-10 gap-0' : 'min-h-12 gap-0.5'} ${isActive ? 'bg-accent/15 text-accent' : 'text-muted'}`}
        >
          <Icon size={20} />
          <span
            className={`overflow-hidden leading-4 transition-[max-height,opacity] ${MOVIMENTO} ${
              compacta ? 'max-h-0 opacity-0' : 'max-h-4 opacity-100'}`}
          >
            {label}
          </span>
        </NavLink>
      ))}
    </nav>
  );
}
