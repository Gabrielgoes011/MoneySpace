// Linha que desliza para o lado e mostra ações por baixo (como no app de e-mail do iPhone).
//   arrastar para a DIREITA mostra `acoesInicio` (à esquerda)
//   arrastar para a ESQUERDA mostra `acoesFim` (à direita)
// Só abre com o gesto na horizontal: na vertical a lista rola normalmente (touch-action: pan-y).
// Uma linha aberta por vez: quem controla é a lista (`aberta` + `onAbrir`). Tocar na linha aberta fecha.
import { useRef, useState } from 'react';

const LARGURA_ACAO = 64;
// o dedo precisa andar isto antes de decidir se o gesto é na horizontal ou na vertical
const FOLGA_DECISAO = 8;
// passar do fim das ações "estica" pouco (sensação de limite)
const RESISTENCIA = 0.2;

function limitar(valor, minimo, maximo) {
  if (valor > maximo) return maximo + (valor - maximo) * RESISTENCIA;
  if (valor < minimo) return minimo + (valor - minimo) * RESISTENCIA;
  return valor;
}

// Botão de ação por baixo da linha. `cor`: classes de fundo e texto (escritas por extenso para o Tailwind).
function BotaoAcao({ acao, aoTocar }) {
  const Icone = acao.icone;
  return (
    <button type="button" onClick={aoTocar} aria-label={acao.rotulo}
      className={`flex h-full w-16 shrink-0 flex-col items-center justify-center gap-1 text-[11px] font-medium ${acao.cor}`}>
      {Icone && <Icone size={18} />}
      <span className="leading-tight">{acao.rotuloCurto ?? acao.rotulo}</span>
    </button>
  );
}

export default function LinhaDeslizavel({ children, acoesInicio = [], acoesFim = [], aberta = null, onAbrir, desabilitado = false, className = '' }) {
  const larguraInicio = acoesInicio.length * LARGURA_ACAO;
  const larguraFim = acoesFim.length * LARGURA_ACAO;
  const posicaoAberta = aberta === 'inicio' ? larguraInicio : aberta === 'fim' ? -larguraFim : 0;

  const [arrastando, setArrastando] = useState(false);
  const [deslocamento, setDeslocamento] = useState(0);
  const gestoRef = useRef(null);
  const ignorarCliqueRef = useRef(false);
  const deslocamentoRef = useRef(0);

  const posicao = arrastando ? deslocamento : posicaoAberta;

  const aoApertar = (evento) => {
    if (desabilitado || (evento.pointerType === 'mouse' && evento.button !== 0)) return;
    gestoRef.current = { x: evento.clientX, y: evento.clientY, base: posicaoAberta, direcao: null, alvo: evento.target, id: evento.pointerId, tipo: evento.pointerType };
  };

  const aoMover = (evento) => {
    const gesto = gestoRef.current;
    if (!gesto || evento.pointerId !== gesto.id) return;
    const andouX = evento.clientX - gesto.x;
    const andouY = evento.clientY - gesto.y;

    if (!gesto.direcao) {
      if (Math.abs(andouX) < FOLGA_DECISAO && Math.abs(andouY) < FOLGA_DECISAO) return;
      // vertical: é rolagem da lista, larga o gesto
      if (Math.abs(andouY) >= Math.abs(andouX)) {
        gestoRef.current = null;
        return;
      }
      gesto.direcao = 'horizontal';
      evento.currentTarget.setPointerCapture?.(evento.pointerId);
      // avisa os botões e selects da linha que o toque virou arrasto (senão abririam ao soltar o dedo)
      gesto.cancelando = true;
      gesto.alvo.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: gesto.id, pointerType: gesto.tipo }));
      gesto.cancelando = false;
      setArrastando(true);
    }

    const novaPosicao = limitar(gesto.base + andouX, -larguraFim, larguraInicio);
    deslocamentoRef.current = novaPosicao;
    setDeslocamento(novaPosicao);
  };

  const aoSoltar = (evento) => {
    const gesto = gestoRef.current;
    if (!gesto || gesto.cancelando || evento.pointerId !== gesto.id) return;
    gestoRef.current = null;
    if (gesto.direcao !== 'horizontal') return;

    // passou da metade das ações: abre; senão volta
    const final = deslocamentoRef.current;
    if (larguraInicio > 0 && final > larguraInicio / 2) onAbrir?.('inicio');
    else if (larguraFim > 0 && final < -larguraFim / 2) onAbrir?.('fim');
    else onAbrir?.(null);

    setArrastando(false);
    // o navegador ainda manda um "click" depois do arrasto: ignora
    ignorarCliqueRef.current = true;
    setTimeout(() => { ignorarCliqueRef.current = false; }, 0);
  };

  const aoCancelar = (evento) => {
    const gesto = gestoRef.current;
    if (!gesto || gesto.cancelando) return;
    gestoRef.current = null;
    if (gesto.direcao === 'horizontal' && evento.type === 'pointercancel') {
      setArrastando(false);
    }
  };

  // Clique depois do arrasto, ou na linha aberta: não chega nos botões de dentro (a linha aberta só fecha)
  const aoClicarCaptura = (evento) => {
    if (ignorarCliqueRef.current || aberta) {
      evento.stopPropagation();
      evento.preventDefault();
      if (!ignorarCliqueRef.current) onAbrir?.(null);
    }
  };

  // Toca uma ação: fecha a linha e executa
  const executar = (acao) => {
    onAbrir?.(null);
    acao.aoTocar();
  };

  return (
    <div className={`relative overflow-hidden rounded-2xl ${className}`}>
      {/* ações por baixo: só aparecem quando a linha sai do lugar (evita ver a cor pela borda arredondada) */}
      {posicao > 0 && (
        <div className="absolute inset-y-0 left-0 flex" aria-hidden={!aberta}>
          {acoesInicio.map((acao) => <BotaoAcao key={acao.id} acao={acao} aoTocar={() => executar(acao)} />)}
        </div>
      )}
      {posicao < 0 && (
        <div className="absolute inset-y-0 right-0 flex" aria-hidden={!aberta}>
          {acoesFim.map((acao) => <BotaoAcao key={acao.id} acao={acao} aoTocar={() => executar(acao)} />)}
        </div>
      )}

      <div
        className={`relative touch-pan-y ${arrastando ? '' : 'transition-transform duration-(--dur-normal) ease-out'}`}
        style={{ transform: `translateX(${posicao}px)` }}
        onPointerDownCapture={(evento) => {
          aoApertar(evento);
          // linha aberta: o toque não chega nos botões/selects de dentro (só fecha ou arrasta de volta)
          if (aberta) evento.stopPropagation();
        }}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoCancelar}
        onClickCapture={aoClicarCaptura}
      >
        {children}
      </div>
    </div>
  );
}
