// Saúde da loja e primeiros passos: o banco manda os números, aqui viram nota, dica e lista do que falta.

export type StoreHealth = {
  days: number; orders: number; score: number | null;
  cancel_pct: number; cancelled: number; unaccepted?: number; late_pct: number; prep_min: number | null; prep_goal_min: number;
  accept_min: number | null; issues: number; issue_pct: number; rating: number | null; reviews: number;
};

export type HealthTone = "ok" | "warn" | "bad";

/** Faixa da nota: 85 ou mais é ótima, 65 a 84 pede atenção, abaixo disso precisa de cuidado. */
export function storeHealthLevel(score: number | null): { label: string; tone: HealthTone } | null {
  if (score == null) return null;
  if (score >= 85) return { label: "Ótima", tone: "ok" };
  if (score >= 65) return { label: "Atenção", tone: "warn" };
  return { label: "Precisa de cuidado", tone: "bad" };
}

export type HealthLine = { key: string; label: string; value: string; tone: HealthTone; tip: string };

/** Cada número com a sua dica, do pior para o melhor. */
export function storeHealthLines(h: StoreHealth): HealthLine[] {
  const pct = (n: number) => `${String(n).replace(".", ",")}%`;
  const lines: HealthLine[] = [
    {
      key: "cancel", label: "Pedidos cancelados, recusados ou não aceitos a tempo", value: pct(h.cancel_pct),
      tone: h.cancel_pct >= 8 ? "bad" : h.cancel_pct >= 3 ? "warn" : "ok",
      tip: h.cancel_pct >= 3
        ? (h.unaccepted ?? 0) > 0
          ? `${h.unaccepted === 1 ? "1 pedido cancelou" : `${h.unaccepted} pedidos cancelaram`} porque a loja não aceitou a tempo. Deixe o som ligado e o app da loja no celular.`
          : "Pause o produto que acabou em vez de cancelar o pedido, e use Cozinha cheia quando apertar."
        : "Quase nenhum pedido cancelado. Continue pausando o que acabar.",
    },
    {
      key: "late", label: "Pedidos que passaram do prazo de preparo", value: pct(h.late_pct),
      tone: h.late_pct >= 25 ? "bad" : h.late_pct >= 10 ? "warn" : "ok",
      tip: h.late_pct >= 10
        ? `Seu preparo médio é de ${h.prep_min ?? "—"} min e o prazo prometido é ${h.prep_goal_min} min. Aumente o prazo em Horários e loja ou toque em Cozinha cheia nos picos.`
        : "Os pedidos saem dentro do prazo prometido.",
    },
    {
      key: "accept", label: "Tempo para aceitar o pedido", value: h.accept_min == null ? "—" : `${Math.max(1, Math.round(h.accept_min))} min`,
      tone: h.accept_min == null ? "ok" : h.accept_min >= 4 ? "bad" : h.accept_min >= 2 ? "warn" : "ok",
      tip: h.accept_min != null && h.accept_min >= 2
        ? "Deixe o som do painel ligado e o app da loja instalado no celular para aceitar mais rápido."
        : "Você aceita os pedidos rápido.",
    },
    {
      key: "issues", label: "Pedidos com item faltando", value: pct(h.issue_pct),
      tone: h.issue_pct >= 5 ? "bad" : h.issue_pct >= 2 ? "warn" : "ok",
      tip: h.issue_pct >= 2 ? "Confira a sacola com a comanda impressa antes de entregar ao entregador." : "Quase nenhum pedido com item faltando.",
    },
    {
      key: "rating", label: "Nota dos clientes nos 30 dias", value: h.rating == null ? "sem avaliações" : `${String(h.rating).replace(".", ",")} (${h.reviews})`,
      tone: h.rating == null ? "ok" : h.rating < 4 ? "bad" : h.rating < 4.5 ? "warn" : "ok",
      tip: h.rating != null && h.rating < 4.5 ? "Responda as avaliações baixas em Avaliações e veja o que mais se repete." : "Os clientes estão satisfeitos. Responder avaliações ajuda a manter.",
    },
  ];
  const order: Record<HealthTone, number> = { bad: 0, warn: 1, ok: 2 };
  return lines.sort((a, b) => order[a.tone] - order[b.tone]);
}

export type FirstSteps = {
  logo: boolean; cover: boolean; hours: boolean; products: number; photos: number;
  pix_key: boolean; printed: boolean; first_order: boolean;
};
export type FirstStep = { key: string; label: string; done: boolean; where: string };

/** Lista dos primeiros passos da loja nova. Some quando tudo está feito. */
export function firstStepsList(s: FirstSteps): FirstStep[] {
  return [
    { key: "logo", label: "Colocar a logo da loja", done: s.logo, where: "Horários e loja" },
    { key: "cover", label: "Colocar a foto de capa", done: s.cover, where: "Horários e loja" },
    { key: "hours", label: "Definir o horário de funcionamento", done: s.hours, where: "Horários e loja" },
    { key: "products", label: `Cadastrar pelo menos 10 produtos (${Math.min(s.products, 10)} de 10)`, done: s.products >= 10, where: "Cardápio" },
    { key: "photos", label: `Colocar foto em pelo menos 5 produtos (${Math.min(s.photos, 5)} de 5)`, done: s.photos >= 5, where: "Cardápio" },
    { key: "pix_key", label: "Informar a chave Pix para receber os repasses", done: s.pix_key, where: "Horários e loja" },
    { key: "printed", label: "Testar a impressora com uma comanda", done: s.printed, where: "Pedidos" },
    { key: "first_order", label: "Receber e entregar o primeiro pedido", done: s.first_order, where: "Pedidos" },
  ];
}
