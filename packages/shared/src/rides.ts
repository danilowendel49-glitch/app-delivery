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
/** Nome da situação para o cliente. `arrived`: o entregador ou piloto já avisou que chegou para buscar. */
export function rideStatusLabel(status: string, kind: RideKind = "encomenda", arrived = false): string {
  if (status === "a_caminho" && arrived) return kind === "moto" ? "O piloto chegou" : "Entregador na coleta";
  if (kind === "moto") {
    if (status === "a_caminho") return "Piloto a caminho";
    if (status === "finalizada") return "Corrida finalizada";
    if (status === "procurando") return "Procurando piloto";
  }
  return STATUS[status as RideStatus] ?? status;
}

/** Texto de um passo da linha do tempo da corrida ou encomenda para o cliente (o banco grava pensando na central). */
export function rideEventText(e: { status: string; note: string | null }, kind: RideKind = "encomenda"): string {
  const n = e.note;
  if (!n) return rideStatusLabel(e.status, kind);
  if (n.startsWith("EMERGÊNCIA (passageiro)")) return "Você pediu ajuda à central";
  if (n.startsWith("EMERGÊNCIA (piloto)")) return "O piloto pediu ajuda à central";
  if (n === "Mototaxista chegou") return "O piloto chegou";
  if (n === "Cancelada: Cliente desistiu") return "Você cancelou";
  return n;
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

/** Passos do mototaxista: ir até o passageiro, conferir o PIN no embarque, levar e finalizar. */
export const MOTO_STEPS = [
  { title: "Ir até o passageiro", button: "Cheguei" },
  { title: "Embarque com o PIN", button: "Começar a corrida" },
  { title: "Levar até o destino", button: "Finalizar corrida" },
] as const;

/** Imprevistos do mototaxista antes do embarque (depois do embarque, só o botão de emergência). */
export const MOTO_PROBLEMS = [
  { key: "passageiro_nao_veio", title: "Passageiro não apareceu", hint: "Esperei o tempo grátis e ninguém veio. Cancela sem custo." },
  { key: "passageiro_sem_condicao", title: "Passageiro sem condição de viajar", hint: "Sem capacete que sirva, alterado, criança sozinha ou mais de uma pessoa." },
] as const;

export const RIDE_STEPS = [
  { title: "Ir até a coleta", button: "Cheguei na coleta" },
  { title: "Pegar a encomenda", button: "Peguei a encomenda" },
  { title: "Levar até a entrega", button: "Cheguei na entrega" },
  { title: "Entregar com o código", button: "Entregar" },
] as const;

/** Onde o entregador recebe: quem envia paga na coleta; quem pediu para buscar paga ao receber. */
export const rideCollectAt = (mode: RideMode): "coleta" | "entrega" => (mode === "enviar" ? "coleta" : "entrega");

export function ridePaymentLabel(method: RidePayment, kind: RideKind = "encomenda"): string {
  const who = kind === "moto" ? "piloto" : "entregador";
  return method === "pix_direto" ? `Pix direto para o ${who}` : `Dinheiro na mão do ${who}`;
}

/** Texto para o entregador: "Receber R$ 10,50 em dinheiro na coleta (troco para R$ 50,00)". */
export function rideCollectText(r: { mode: RideMode; payment_method: RidePayment; price_cents: number; change_for_cents?: number | null; prior_fee_cents?: number | null }, brl: (c: number) => string): string {
  const where = rideCollectAt(r.mode);
  // Taxa de um cancelamento anterior do cliente vem junto (o app repassa a quem estava indo)
  const total = r.price_cents + (r.prior_fee_cents ?? 0);
  const fee = r.prior_fee_cents ? `, com ${brl(r.prior_fee_cents)} de taxa de cancelamento` : "";
  if (r.payment_method === "pix_direto") return `Receber ${brl(total)} por Pix na sua chave, na ${where}${fee}`;
  const change = r.change_for_cents && r.change_for_cents > total ? ` (troco para ${brl(r.change_for_cents)}: levar ${brl(r.change_for_cents - total)})` : "";
  return `Receber ${brl(total)} em dinheiro na ${where}${fee}${change}`;
}

/** Telefone digitado pelo cliente: só números, com DDD (10 ou 11), aceita +55. */
export function normalizeContactPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  const k = d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
  return k.length === 10 || k.length === 11 ? k : null;
}

/** Mototáxi: o que a lei pede do piloto (Lei 12.009/2009 e Contran 943/2022). Conferido também no banco. */
export const MOTO_PILOT_RULES = { minAge: 21, minCnhYears: 2, maxBikeAge: 15 } as const;
export const MOTO_PILOT_DOCS = [
  { key: "cnh", label: "CNH com EAR", hint: "Frente da CNH, com a categoria A e a observação EAR" },
  { key: "selfie", label: "Selfie", hint: "Seu rosto, sem capacete, boné ou óculos escuros" },
  { key: "crlv", label: "Documento da moto (CRLV)", hint: "Em dia, no seu nome ou com autorização do dono" },
  { key: "curso", label: "Certificado do curso", hint: "Curso de mototaxista (Contran), 30 horas" },
  { key: "antecedentes", label: "Antecedentes criminais", hint: "Certidão da Polícia Civil ou Federal, dos últimos 90 dias" },
  { key: "capacete", label: "Capacete do passageiro", hint: "Foto do capacete extra que você vai levar" },
] as const;

/** Digita a data como 12/05/1990. */
export function maskDateBR(text: string): string {
  const d = text.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
}

/** 12/05/1990 → "1990-05-12"; data impossível → null. */
export function parseDateBR(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [, dd, mm, yyyy] = m;
  const date = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
  if (date.getUTCFullYear() !== Number(yyyy) || date.getUTCMonth() !== Number(mm) - 1 || date.getUTCDate() !== Number(dd)) return null;
  return `${yyyy}-${mm}-${dd}`;
}

/** Anos completos entre a data (AAAA-MM-DD) e hoje. */
export function yearsSince(iso: string, today = new Date()): number {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  let years = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) years -= 1;
  return years;
}

/** Tipo do item na encomenda (como a categoria do item no Uber Flash). Conferido também no banco. */
export type PackageCategory = "documento" | "comida" | "roupa" | "eletronico" | "remedio" | "chave" | "presente" | "outro";
export const PACKAGE_CATEGORIES: readonly { key: PackageCategory; title: string; icon: string }[] = [
  { key: "documento", title: "Documento", icon: "document-text-outline" },
  { key: "comida", title: "Comida", icon: "fast-food-outline" },
  { key: "roupa", title: "Roupa", icon: "shirt-outline" },
  { key: "eletronico", title: "Eletrônico", icon: "phone-portrait-outline" },
  { key: "remedio", title: "Remédio", icon: "medkit-outline" },
  { key: "chave", title: "Chave", icon: "key-outline" },
  { key: "presente", title: "Presente", icon: "gift-outline" },
  { key: "outro", title: "Outro", icon: "cube-outline" },
];
export const packageCategoryTitle = (k: string | null | undefined) => PACKAGE_CATEGORIES.find((c) => c.key === k)?.title ?? "Outro";

/** Recados prontos da conversa da encomenda e da corrida (um toque, sem digitar pilotando). */
export function rideQuickReplies(role: "cliente" | "entregador", kind: RideKind): string[] {
  if (role === "entregador") {
    return kind === "moto"
      ? ["Estou chegando.", "Cheguei, estou na frente.", "Estou de capacete, moto na placa do app.", "Não achei o local, pode me ajudar?"]
      : ["Estou a caminho da coleta.", "Cheguei, estou na frente.", "Já peguei, estou indo entregar.", "Não achei o endereço, pode me ajudar?"];
  }
  return kind === "moto"
    ? ["Já estou saindo.", "Estou no portão.", "Pode me esperar 2 minutos?", "Ok, obrigado!"]
    : ["O item já está separado.", "Estou no portão.", "Pode deixar com o porteiro.", "Ok, obrigado!"];
}

/** A conversa só fica aberta com entregador e encomenda (ou corrida) em andamento. */
export const rideChatOpen = (r: { status: string; partner_id?: string | null; has_partner?: boolean }) =>
  (r.partner_id != null || r.has_partner === true) && ["a_caminho", "coletado", "em_viagem", "devolvendo"].includes(r.status);

/** Quando avisar os contatos de confiança (igual ao "compartilhar viagem" do Uber, por horário). */
export type ShareMode = "sempre" | "noite" | "nunca";
export const SHARE_MODES: readonly { key: ShareMode; title: string; hint: string }[] = [
  { key: "sempre", title: "Em todas as corridas", hint: "O app lembra de avisar seus contatos quando você embarca." },
  { key: "noite", title: "Só à noite (21h às 5h)", hint: "Lembra só nas corridas da noite e da madrugada." },
  { key: "nunca", title: "Não lembrar", hint: "Você ainda pode compartilhar na hora pela tela da corrida." },
];

/** Igual a app.share_now no banco: "noite" vale das 21h às 5h de Brasília. */
export function shareNow(mode: ShareMode, at: Date = new Date()): boolean {
  if (mode === "sempre") return true;
  if (mode !== "noite") return false;
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(at));
  return h >= 21 || h < 5;
}

/** Link do WhatsApp do próprio passageiro para um contato (sai do celular dele, sem custo para a operação). */
export function whatsappShareLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, "");
  const full = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

/** Texto do aviso aos contatos de confiança. */
export function tripShareText(p: { pilot?: string | null; vehicle?: string | null; plate?: string | null; to?: string | null; link?: string | null }): string {
  const moto = [p.vehicle, p.plate].filter(Boolean).join(", ");
  return `Estou num mototáxi pelo [MARCA]${p.pilot ? ` com ${p.pilot}` : ""}${moto ? ` (${moto})` : ""}${p.to ? `, indo para ${p.to}` : ""}.`
    + (p.link ? ` Acompanhe aqui: ${p.link}` : "");
}

/** Agendar (lote 3): de 30 minutos a 7 dias, horários de meia em meia hora das 5h às 23h30, horário de Brasília (UTC−3, sem horário de verão). */
export type RideScheduleDay = { key: string; label: string; slots: { iso: string; label: string }[] };
const pad = (n: number) => String(n).padStart(2, "0");
const WEEK = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
export function rideScheduleDays(now: Date = new Date()): RideScheduleDay[] {
  const min = now.getTime() + 30 * 60_000;
  const max = now.getTime() + 7 * 24 * 60 * 60_000;
  const brNow = new Date(now.getTime() - 3 * 60 * 60_000); // relógio de Brasília lido em UTC
  const days: RideScheduleDay[] = [];
  for (let d = 0; d <= 7; d++) {
    const day = new Date(Date.UTC(brNow.getUTCFullYear(), brNow.getUTCMonth(), brNow.getUTCDate() + d));
    const key = `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
    const slots: { iso: string; label: string }[] = [];
    for (let m = 5 * 60; m <= 23 * 60 + 30; m += 30) {
      const t = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), Math.floor(m / 60) + 3, m % 60);
      if (t < min || t > max) continue;
      slots.push({ iso: new Date(t).toISOString(), label: `${pad(Math.floor(m / 60))}:${pad(m % 60)}` });
    }
    if (!slots.length) continue;
    const label = d === 0 ? "Hoje" : d === 1 ? "Amanhã" : `${WEEK[day.getUTCDay()]} ${pad(day.getUTCDate())}/${pad(day.getUTCMonth() + 1)}`;
    days.push({ key, label, slots });
  }
  return days;
}

/** "Hoje, 18:30" / "Amanhã, 08:00" / "seg 29/12, 07:30" no horário de Brasília. */
export function rideScheduleLabel(iso: string, now: Date = new Date()): string {
  const t = new Date(new Date(iso).getTime() - 3 * 60 * 60_000);
  const n = new Date(now.getTime() - 3 * 60 * 60_000);
  const dayDiff = Math.round((Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) - Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())) / 86_400_000);
  const day = dayDiff === 0 ? "Hoje" : dayDiff === 1 ? "Amanhã" : `${WEEK[t.getUTCDay()]} ${pad(t.getUTCDate())}/${pad(t.getUTCMonth() + 1)}`;
  return `${day}, ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

const STREET_WORD = /^(rua|r\.?|avenida|av\.?|travessa|trav\.?|praça|praca|alameda|rodovia|rod\.?|estrada|viela|beco|br|go)[\s-]/i;

/**
 * Como guardar um lugar marcado na hora para a corrida. O que a pessoa escreveu vale mais que o palpite do mapa:
 * "Rua 15, 200" é rua; "Rodoviária" é o nome do lugar. O número do palpite não entra (o mapa erra o número).
 */
export function ridePlaceFields(typed: string | null, guessStreet: string | null): { street: string; label: string | null } {
  const text = typed?.trim().replace(/\s+/g, " ") || null;
  const street = guessStreet?.trim() || null;
  if (!text) return { street: street ?? "Ponto marcado no mapa", label: null };
  if (STREET_WORD.test(text) || (street && text.toLowerCase().startsWith(street.toLowerCase()))) return { street: text, label: null };
  return street ? { street, label: text } : { street: text, label: null };
}

/** Nome do bairro na tela; lugar marcado longe dos bairros da cidade não tem um. */
export const rideHood = (name: string | null | undefined): string => name || "Fora dos bairros";
