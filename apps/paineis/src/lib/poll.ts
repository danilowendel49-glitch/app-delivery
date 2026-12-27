/**
 * Atualiza a tela de tempos em tempos só enquanto a aba está aberta na frente.
 * Com a aba escondida não gasta internet (4G fraco, plano de dados); quando a pessoa volta, atualiza na hora.
 * Não usar onde o som de pedido novo precisa tocar com a aba escondida (Central e pedidos da loja).
 */
export function everyWhileVisible(fn: () => void, ms: number): () => void {
  let missed = false;
  const tick = () => {
    if (typeof document !== "undefined" && document.hidden) { missed = true; return; }
    fn();
  };
  const onVisible = () => { if (!document.hidden && missed) { missed = false; fn(); } };
  const t = setInterval(tick, ms);
  document.addEventListener("visibilitychange", onVisible);
  return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
}
