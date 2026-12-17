"use client";

// Selos do pedido, como no painel antigo ("possui bebida", "primeiro pedido", "lançado", "reembolsado").
export function OrderBadges({ hasDrink, firstOrder, source, refunded }: {
  hasDrink?: boolean; firstOrder?: boolean; source?: string; refunded?: boolean;
}) {
  return (
    <>
      {firstOrder ? <span className="tag badge-first" title="Primeiro pedido deste cliente na cidade">1º pedido</span> : null}
      {hasDrink ? <span className="tag badge-drink" title="Tem bebida: o entregador leva separado">Bebida</span> : null}
      {source && source !== "app" ? <span className="tag badge-launched" title="Pedido feito por telefone ou WhatsApp">Lançado</span> : null}
      {refunded ? <span className="tag badge-refund">Reembolsado</span> : null}
    </>
  );
}
