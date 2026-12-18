// "Puxar para atualizar" no celular: a tela aberta diz COMO se atualiza.
// Quem não registrar nada é remontada pelo AppLayout (busca tudo de novo, mas perde o que estava escolhido).
import { createContext, useContext, useEffect, useRef } from 'react';

export const AtualizarContext = createContext(null);

// Registra a função que recarrega os dados da tela (pode devolver uma Promise: o indicador gira até ela acabar).
export function useAoPuxarParaAtualizar(aoAtualizar) {
  const contexto = useContext(AtualizarContext);
  const funcaoRef = useRef(aoAtualizar);
  funcaoRef.current = aoAtualizar;

  useEffect(() => {
    if (!contexto) return undefined;
    return contexto.registrar(() => funcaoRef.current());
  }, [contexto]);
}
