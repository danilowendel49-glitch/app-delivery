/**
 * Cupom: valor do desconto e quem paga.
 * Cupom da loja: a loja paga tudo. Cupom da operação: a divisão é definida na criação (storeShareBp).
 * Mesma conta de app.apply_coupon e app.coupon_store_part no banco. Tudo em centavos.
 */
export type CouponKind = "valor" | "percentual" | "frete_gratis";

export type CouponTerms = {
  type: CouponKind;
  /** Centavos (valor) ou centésimos de % (percentual). */
  value: number;
  /** Teto do desconto percentual, em centavos. */
  maxDiscountCents?: number | null;
  /** Parte do desconto paga pela loja, em centésimos de % (10000 = tudo). */
  storeShareBp: number;
};

/** Desconto que o cliente recebe em um pedido. */
export function couponDiscountCents(c: Pick<CouponTerms, "type" | "value" | "maxDiscountCents">, subtotalCents: number, deliveryFeeCents: number): number {
  if (c.type === "valor") return Math.min(c.value, subtotalCents);
  if (c.type === "percentual") return Math.min(Math.round((subtotalCents * c.value) / 10000), c.maxDiscountCents ?? subtotalCents);
  return deliveryFeeCents;
}

/** Divide o desconto: a loja paga a parte dela (arredondada) e o app paga o resto. A soma sempre fecha. */
export function splitCouponDiscount(discountCents: number, storeShareBp: number): { storeCents: number; appCents: number } {
  const discount = Math.max(0, Math.trunc(discountCents));
  const bp = Math.min(10000, Math.max(0, Math.trunc(storeShareBp)));
  const storeCents = Math.round((discount * bp) / 10000);
  return { storeCents, appCents: discount - storeCents };
}

export type CouponCostPreview = {
  discountCents: number;
  storeCents: number;
  appCents: number;
  /** Custo se o cupom for usado até o limite total. Nulo quando não há limite. */
  maxStoreCents: number | null;
  maxAppCents: number | null;
};

/** Prévia do custo antes de salvar: um pedido de exemplo e, se houver limite de usos, o custo máximo. */
export function couponCostPreview(c: CouponTerms, exampleSubtotalCents: number, exampleFeeCents: number, usageLimit: number | null): CouponCostPreview {
  const discountCents = couponDiscountCents(c, exampleSubtotalCents, exampleFeeCents);
  const { storeCents, appCents } = splitCouponDiscount(discountCents, c.storeShareBp);
  const uses = usageLimit && usageLimit > 0 ? usageLimit : null;
  return { discountCents, storeCents, appCents, maxStoreCents: uses ? storeCents * uses : null, maxAppCents: uses ? appCents * uses : null };
}
