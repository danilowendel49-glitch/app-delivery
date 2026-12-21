// Situação do pedido para a central: rótulo, cor da faixa e grupos do filtro.
// Cores inspiradas na lista antiga (cada situação com uma cor de fundo), no visual dos nossos protótipos.
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@app/shared";

export const STATUS_INFO: Record<string, { label: string; fg: string; bg: string }> = {
  criado: { label: "Criando", fg: "#4B5563", bg: "#F3F4F6" },
  aguardando_pagamento: { label: "Aguardando pagamento", fg: "#4B5563", bg: "#F3F4F6" },
  agendado: { label: "Agendado", fg: "#3730A3", bg: "#E0E7FF" },
  enviado_loja: { label: "Aguardando a loja", fg: "#854D0E", bg: "#FEF9C3" },
  aceito: { label: "Aceito", fg: "#9A3412", bg: "#FFEDD5" },
  em_preparo: { label: "Em preparo", fg: "#9A3412", bg: "#FFEDD5" },
  pronto: { label: "Pronto", fg: "#075985", bg: "#E0F2FE" },
  coletado: { label: "Saiu para entrega", fg: "#5B21B6", bg: "#EDE9FE" },
  entregue: { label: "Entregue", fg: "#166534", bg: "#DCFCE7" },
  cancelado_cliente: { label: "Cancelado pelo cliente", fg: "#991B1B", bg: "#FEE2E2" },
  cancelado_loja: { label: "Cancelado pela loja", fg: "#991B1B", bg: "#FEE2E2" },
  cancelado_sistema: { label: "Cancelado", fg: "#991B1B", bg: "#FEE2E2" },
  recusado: { label: "Recusado pela loja", fg: "#991B1B", bg: "#FEE2E2" },
};
export const statusInfo = (s: string) => STATUS_INFO[s] ?? { label: s, fg: "#4B5563", bg: "#F3F4F6" };

/** Grupos do filtro "Situação" (o nome que o franqueado já conhece). */
export const STATUS_FILTERS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "todos", label: "Todas", statuses: null },
  { key: "pagamento", label: "Aguardando pagamento", statuses: ["criado", "aguardando_pagamento"] },
  { key: "agendado", label: "Agendado", statuses: ["agendado"] },
  { key: "loja", label: "Aguardando a loja", statuses: ["enviado_loja"] },
  { key: "preparo", label: "Em preparo", statuses: ["aceito", "em_preparo"] },
  { key: "pronto", label: "Pronto", statuses: ["pronto"] },
  { key: "rota", label: "Saiu para entrega", statuses: ["coletado"] },
  { key: "entregue", label: "Entregue", statuses: ["entregue"] },
  { key: "cancelado", label: "Cancelado ou recusado", statuses: ["cancelado_cliente", "cancelado_loja", "cancelado_sistema", "recusado"] },
];

export const SOURCE_LABEL: Record<string, string> = {
  app: "App do cliente", lancado_cidade: "Lançado pela central", lancado_loja: "Lançado pela loja",
  reenvio: "Reenvio de item que faltou",
};

export const payLabel = (m: string) => PAYMENT_METHOD_LABEL[m as PaymentMethod] ?? m;
export const isPaid = (m: string, paymentStatus?: string | null) =>
  m === "pix_online" || m === "cartao_online" ? paymentStatus === "confirmado" || paymentStatus == null : m === "pix_loja";

export const hm = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
export const dayHm = (iso: string) => new Date(iso).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});
export const minutesBetween = (a: string, b: string | number) =>
  Math.max(0, Math.round(((typeof b === "number" ? b : new Date(b).getTime()) - new Date(a).getTime()) / 60000));

/** Hoje no fuso de São Paulo, no formato do campo de data (aaaa-mm-dd). */
export const todaySP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
