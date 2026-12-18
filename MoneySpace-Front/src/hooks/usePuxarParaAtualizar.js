// Gesto de "puxar para atualizar" (como no Instagram) no elemento que rola.
// Só começa com a lista já no topo e o dedo descendo na vertical (arrastar para o lado não conta).
// Devolve a distância puxada (para o indicador) e se está atualizando.
import { useEffect, useRef, useState } from 'react';

// distância (já amortecida) que dispara a atualização e o máximo que o indicador desce
export const DISTANCIA_PARA_ATUALIZAR = 70;
const DISTANCIA_MAXIMA = 110;
// o dedo anda o dobro do indicador: dá a sensação de "elástico"
const AMORTECIMENTO = 0.5;
const FOLGA_INICIAL = 8;

export default function usePuxarParaAtualizar(rolagemRef, ativo, aoAtualizar) {
  const [distancia, setDistancia] = useState(0);
  const [atualizando, setAtualizando] = useState(false);
  const aoAtualizarRef = useRef(aoAtualizar);
  aoAtualizarRef.current = aoAtualizar;
  const atualizandoRef = useRef(false);

  useEffect(() => {
    const elemento = rolagemRef.current;
    if (!ativo || !elemento) return undefined;

    let inicioY = null;
    let inicioX = 0;
    let puxando = false;
    let distanciaAtual = 0;

    const aoTocar = (evento) => {
      // só com a lista no topo, um dedo e sem atualização em andamento
      if (atualizandoRef.current || elemento.scrollTop > 0 || evento.touches.length !== 1) {
        inicioY = null;
        return;
      }
      inicioY = evento.touches[0].clientY;
      inicioX = evento.touches[0].clientX;
      puxando = false;
      distanciaAtual = 0;
    };

    const aoMover = (evento) => {
      if (inicioY === null) return;
      const deslocamentoY = evento.touches[0].clientY - inicioY;
      const deslocamentoX = evento.touches[0].clientX - inicioX;

      if (!puxando) {
        // de lado, subindo ou a lista já rolou: não é o gesto
        if (Math.abs(deslocamentoX) > Math.abs(deslocamentoY) || deslocamentoY < 0 || elemento.scrollTop > 0) {
          if (Math.abs(deslocamentoX) > FOLGA_INICIAL || deslocamentoY < -FOLGA_INICIAL) inicioY = null;
          return;
        }
        if (deslocamentoY < FOLGA_INICIAL) return;
        puxando = true;
      }

      distanciaAtual = Math.max(0, Math.min(DISTANCIA_MAXIMA, (deslocamentoY - FOLGA_INICIAL) * AMORTECIMENTO));
      setDistancia(distanciaAtual);
    };

    const aoSoltar = async () => {
      const eraGesto = inicioY !== null && puxando;
      inicioY = null;
      puxando = false;
      if (!eraGesto) return;

      if (distanciaAtual < DISTANCIA_PARA_ATUALIZAR) {
        setDistancia(0);
        return;
      }

      // passou do ponto: segura o indicador girando até os dados chegarem
      atualizandoRef.current = true;
      setAtualizando(true);
      setDistancia(DISTANCIA_PARA_ATUALIZAR);
      try {
        await aoAtualizarRef.current();
      } finally {
        atualizandoRef.current = false;
        setAtualizando(false);
        setDistancia(0);
      }
    };

    elemento.addEventListener('touchstart', aoTocar, { passive: true });
    elemento.addEventListener('touchmove', aoMover, { passive: true });
    elemento.addEventListener('touchend', aoSoltar);
    elemento.addEventListener('touchcancel', aoSoltar);
    return () => {
      elemento.removeEventListener('touchstart', aoTocar);
      elemento.removeEventListener('touchmove', aoMover);
      elemento.removeEventListener('touchend', aoSoltar);
      elemento.removeEventListener('touchcancel', aoSoltar);
    };
  }, [ativo, rolagemRef]);

  return { distancia, atualizando };
}
