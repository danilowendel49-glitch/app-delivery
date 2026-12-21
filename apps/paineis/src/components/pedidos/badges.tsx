"use client";

// Selos do pedido, como no painel antigo ("possui bebida", "primeiro pedido", "lançado", "reembolsado").
export function OrderBadges({ hasDrink, firstOrder, source, refunded, ownDelivery }: {
  hasDrink?: boolean; firstOrder?: boolean; source?: string; refunded?: boolean; ownDelivery?: boolean;
}) {
  return (
    <>
      {firstOrder ? <span className="tag badge-first" title="Primeiro pedido deste cliente na cidade">1º pedido</span> : null}
      {hasDrink ? <span className="tag badge-drink" title="Tem bebida: o entregador leva separado">Bebida</span> : null}
      {source === "reenvio" ? <span className="tag badge-launched" title="Reenvio de item que faltou, sem cobrança para o cliente">Reenvio</span>
        : source && source !== "app" ? <span className="tag badge-launched" title="Pedido feito por telefone ou WhatsApp">Lançado</span> : null}
      {ownDelivery ? <span className="tag badge-own" title="A loja entrega com motoboy próprio: não vai para os entregadores do app">Motoboy da loja</span> : null}
      {refunded ? <span className="tag badge-refund">Reembolsado</span> : null}
    </>
  );
}
