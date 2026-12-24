// Encomendas por moto (e, depois, corridas de mototáxi): textos e regras de tela usados pelos apps e pelos painéis.
// O preço é sempre calculado pelo banco (ride_quote); aqui só formatamos.

export type RideKind = "encomenda" | "moto";
export type RideMode = "enviar" | "buscar" | "corrida";
export type RideStatus = "procurando" | "a_caminho" | "coletado" | "em_viagem" | "devolvendo" | "finalizada" | "devolvida" | "cancelada";
export type PackageSize = "P" | "M" | "G";
export type RidePayment = "dinheiro" | "pix_direto";

export const PACKAGE_SIZES: readonly { key: PackageSize; title: string; hint: string }[] = [
  { key: "P", title: "Pequeno", hint: "Cabe na mão: documento, chave, remédio" },
  { key: "M", title: "Médio", hint: "Caixa de sapato, marmita, bolo" },
  { key: "G", title: "Grande", hint: "Ocupa a bag (até 10 kg)" },
];

/** O que não vai (espelha Uber Flash e 99Entrega). */
export const PROHIBITED_ITEMS = [
  "Dinheiro, cartões e joias",
  "Armas, munição e fogos",
  "Drogas, remédio controlado sem receita e cigarro para menor",
  "Bebida alcoólica para menor de 18 anos",
  "Animais",
  "Produto inflamável, gás ou químico perigoso",
  "Coisas acima de 10 kg ou que não cabem na bag",
] as const;

const STATUS: Record<RideStatus, string> = {
  procurando: "Procurando entregador",
  a_caminho: "Entregador indo coletar",
  coletado: "A caminho da entrega",
  em_viagem: "Em viagem",
  devolvendo: "Voltando com a encomenda",
  finalizada: "Entregue",
  devolvida: "Devolvida",
  cancelada: "Cancelada",
};
export function rideStatusLabel(status: string, kind: RideKind = "encomenda"): string {
  if (kind === "moto") {
    if (status === "a_caminho") return "Piloto a caminho";
    if (status === "finalizada") return "Corrida finalizada";
    if (status === "procurando") return "Procurando piloto";
  }
  return STATUS[status as RideStatus] ?? status;
}

export const rideActive = (status: string) => ["procurando", "a_caminho", "coletado", "em_viagem", "devolvendo"].includes(status);

/** Passo do entregador na encomenda: 0 indo coletar, 1 na coleta, 2 levando, 3 na entrega. */
export function rideStep(r: { status: string; arrived_pickup_at: string | null; arrived_dropoff_at: string | null }): 0 | 1 | 2 | 3 {
  if (r.status === "a_caminho") return r.arrived_pickup_at ? 1 : 0;
  return r.arrived_dropoff_at ? 3 : 2;
}

/** Imprevistos que o entregador pode marcar em cada lugar (espelha Uber Flash e 99Entrega). */
export const RIDE_PROBLEMS = {
  coleta: [
    { key: "ninguem_na_coleta", title: "Ninguém na coleta", hint: "Esperei e ninguém apareceu. Cancela sem custo para o cliente." },
    { key: "item_diferente", title: "Item diferente do combinado", hint: "Proibido, pesado ou não cabe na bag. Não leve." },
  ],
  entrega: [
    { key: "ninguem_na_entrega", title: "Ninguém para receber", hint: "Esperei e ninguém atendeu. Volto com o item." },
    { key: "endereco_errado", title: "Não achei o endereço", hint: "Volto com o item para quem enviou." },
    { key: "recusou_receber", title: "Quem recebe recusou", hint: "Volto com o item para quem enviou." },
  ],
} as const;

export const RIDE_STEPS = [
  { title: "Ir até a coleta", button: "Cheguei na coleta" },
  { title: "Pegar a encomenda", button: "Peguei a encomenda" },
  { title: "Levar até a entrega", button: "Cheguei na entrega" },
  { title: "Entregar com o código", button: "Entregar" },
] as const;

/** Onde o entregador recebe: quem envia paga na coleta; quem pediu para buscar paga ao receber. */
export const rideCollectAt = (mode: RideMode): "coleta" | "entrega" => (mode === "enviar" ? "coleta" : "entrega");

export function ridePaymentLabel(method: RidePayment): string {
  return method === "pix_direto" ? "Pix direto para o entregador" : "Dinheiro na mão do entregador";
}

/** Texto para o entregador: "Receber R$ 10,50 em dinheiro na coleta (troco para R$ 50,00)". */
export function rideCollectText(r: { mode: RideMode; payment_method: RidePayment; price_cents: number; change_for_cents?: number | null }, brl: (c: number) => string): string {
  const where = rideCollectAt(r.mode);
  if (r.payment_method === "pix_direto") return `Receber ${brl(r.price_cents)} por Pix na sua chave, na ${where}`;
  const change = r.change_for_cents && r.change_for_cents > r.price_cents ? ` (troco para ${brl(r.change_for_cents)}: levar ${brl(r.change_for_cents - r.price_cents)})` : "";
  return `Receber ${brl(r.price_cents)} em dinheiro na ${where}${change}`;
}

/** Telefone digitado pelo cliente: só números, com DDD (10 ou 11), aceita +55. */
export function normalizeContactPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  const k = d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
  return k.length === 10 || k.length === 11 ? k : null;
}
