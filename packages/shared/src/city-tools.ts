// Ferramentas do painel da cidade (lote 7): textos prontos de notificação, tipos de feriado,
// colunas que a cidade pode esconder no kanban da loja, ordem das lojas no app e link de divulgação.

export type MessageTrigger = "manual" | "carrinho" | "sumido" | "aniversario" | "chuva" | "dia_fraco"
  | "favorita_abriu" | "cupom_vencendo" | "hora_de_sempre" | "boas_vindas" | "repor" | "loja_nova";

/** Gatilhos em que {loja} é trocado pelo nome da loja (a da sacola, a favorita, a do último pedido, a nova). */
export const TRIGGERS_WITH_STORE: MessageTrigger[] = ["carrinho", "favorita_abriu", "repor", "loja_nova"];

/**
 * 90 textos prontos: 10 por gatilho antigo e 5 por gatilho novo. Variáveis: {nome}, {cupom} e, nos gatilhos com loja,
 * {loja}. No "cupom vencendo", {cupom} é o cupom da própria pessoa. Até 500 caracteres.
 */
export const MESSAGE_TEMPLATES: Record<MessageTrigger, string[]> = {
  carrinho: [
    "{nome}, sua sacola da {loja} está te esperando! Falta só um toque para pedir.",
    "Esqueceu alguma coisa, {nome}? Seu pedido da {loja} ainda está na sacola.",
    "{nome}, a fome não espera! Finalize seu pedido da {loja} agora.",
    "Sua sacola da {loja} está quase saindo do forno, {nome}. É só confirmar!",
    "{nome}, use o cupom {cupom} e termine seu pedido da {loja} com desconto.",
    "Ainda pensando, {nome}? Seu pedido da {loja} fica pronto rapidinho.",
    "{nome}, separamos sua sacola da {loja}. Bora pedir?",
    "Falta pouco, {nome}! Confirme seu pedido da {loja} e receba em casa.",
    "{nome}, ganhe desconto com o cupom {cupom} e finalize sua sacola da {loja}.",
    "Seu carrinho da {loja} sente sua falta, {nome}. Que tal pedir agora?",
  ],
  sumido: [
    "{nome}, estamos com saudade! Que tal pedir algo gostoso hoje?",
    "Faz tempo que você não pede, {nome}. Tem novidade esperando por você no app.",
    "{nome}, volta para a gente! Use o cupom {cupom} no seu próximo pedido.",
    "Sentimos sua falta, {nome}. As lojas da cidade estão abertas e prontas para você.",
    "{nome}, bateu a fome? Seu lanche favorito está a um toque de distância.",
    "Oi, {nome}! Preparamos um presente para sua volta: cupom {cupom}.",
    "{nome}, já viu as lojas novas do app? Vem conferir!",
    "Tem muita coisa boa te esperando, {nome}. Que tal pedir hoje?",
    "{nome}, sua próxima entrega pode ser hoje. Abra o app e escolha.",
    "Volta logo, {nome}! O cupom {cupom} vale no seu próximo pedido.",
  ],
  aniversario: [
    "Feliz aniversário, {nome}! Comemore com o cupom {cupom}.",
    "Parabéns, {nome}! Hoje o presente é por nossa conta: use o cupom {cupom}.",
    "{nome}, hoje é seu dia! Peça o que quiser e use o cupom {cupom}.",
    "Feliz aniversário, {nome}! Que tal um pedido especial para comemorar?",
    "{nome}, muitas felicidades! Separamos um desconto de presente: {cupom}.",
    "Parabéns, {nome}! Bolo, pizza ou lanche? Escolha e comemore com a gente.",
    "Hoje é dia de festa, {nome}! Seu cupom de aniversário é {cupom}.",
    "{nome}, feliz aniversário! A entrega de hoje tem gosto de festa.",
    "Felicidades, {nome}! Aproveite o cupom {cupom} no seu pedido de hoje.",
    "{nome}, parabéns pelo seu dia! Comemore sem sair de casa.",
  ],
  chuva: [
    "Choveu, {nome}? Fica em casa que a gente leva para você!",
    "{nome}, dia de chuva pede comida quentinha. Peça agora no app.",
    "Chuva lá fora, {nome}? Seu pedido chega sem você se molhar.",
    "{nome}, combina com chuva: um lanche quentinho em casa. Bora pedir?",
    "Tempo fechado, {nome}? Use o cupom {cupom} e fique no sofá.",
    "{nome}, não precisa sair na chuva. As lojas estão abertas para você.",
    "Dia chuvoso é dia de pedir, {nome}. Escolha sua loja favorita.",
    "{nome}, a chuva não para a gente. Peça e receba em casa.",
    "Esquenta o dia, {nome}: peça algo gostoso com o cupom {cupom}.",
    "{nome}, chuva e pedido em casa: dupla perfeita!",
  ],
  dia_fraco: [
    "{nome}, hoje tem desconto! Use o cupom {cupom} no seu pedido.",
    "Que tal sair da rotina hoje, {nome}? Peça algo diferente no app.",
    "{nome}, o jantar de hoje já está resolvido. É só pedir!",
    "Hoje é dia de promoção, {nome}. Aproveite o cupom {cupom}.",
    "{nome}, cansou de cozinhar? Deixa com a gente hoje.",
    "Meio de semana pede um agrado, {nome}. Peça agora.",
    "{nome}, tem oferta especial esperando você no app hoje.",
    "Bora pedir hoje, {nome}? O cupom {cupom} vale até o fim do dia.",
    "{nome}, hoje a entrega é rapidinha. Escolha sua loja favorita.",
    "Um pedido para animar o dia, {nome}? Abra o app e confira.",
  ],
  manual: [
    "{nome}, novidade no app! Confira as lojas e promoções de hoje.",
    "Promoção relâmpago, {nome}! Use o cupom {cupom} enquanto durar.",
    "{nome}, tem loja nova no app! Venha conhecer.",
    "Fim de semana chegando, {nome}. Já escolheu o que vai pedir?",
    "{nome}, frete grátis hoje em várias lojas. Corre conferir!",
    "Tem cupom novo para você, {nome}: {cupom}.",
    "{nome}, as lojas estão abertas e prontas para o seu pedido.",
    "{nome}, já pediu hoje? Tem muita coisa boa no app.",
    "{nome}, indique um amigo e ganhe crédito no app.",
    "Obrigado por pedir com a gente, {nome}! Hoje tem desconto com o cupom {cupom}.",
  ],
  favorita_abriu: [
    "{nome}, a {loja} acabou de abrir! Peça agora e receba rapidinho.",
    "Sua favorita abriu, {nome}: a {loja} já está aceitando pedidos.",
    "{nome}, a {loja} está aberta. Que tal aquele pedido de sempre?",
    "Abriu agora: {loja}! Garanta seu pedido, {nome}.",
    "{nome}, a cozinha da {loja} já está ligada. Bora pedir?",
  ],
  cupom_vencendo: [
    "{nome}, seu cupom {cupom} vence amanhã. Não deixe passar!",
    "Último dia para usar o cupom {cupom}, {nome}. Aproveite!",
    "{nome}, tem desconto esperando por você: o cupom {cupom} está quase vencendo.",
    "Corre, {nome}! O cupom {cupom} acaba em menos de 24 horas.",
    "{nome}, use o cupom {cupom} antes que ele vença.",
  ],
  hora_de_sempre: [
    "{nome}, já está chegando a sua hora de pedir. O que vai ser hoje?",
    "Bateu a fome de sempre, {nome}? As lojas já estão esperando seu pedido.",
    "{nome}, peça agora e receba na hora de sempre.",
    "Quase na hora, {nome}! Adianta seu pedido e evite a fila da cozinha.",
    "{nome}, hoje tem o pedido de sempre ou vai experimentar algo novo?",
  ],
  boas_vindas: [
    "Bem-vindo, {nome}! Faça seu primeiro pedido e conheça as lojas da cidade.",
    "{nome}, seu primeiro pedido está a um toque. Use o cupom {cupom}!",
    "Oi, {nome}! Já escolheu o que vai pedir? Tem muita loja boa esperando.",
    "{nome}, preparamos um presente para o seu primeiro pedido: cupom {cupom}.",
    "Que bom ter você aqui, {nome}! Peça hoje e receba em casa.",
  ],
  repor: [
    "{nome}, está na hora de repor? A {loja} entrega rapidinho.",
    "Seu último pedido da {loja} foi há algumas semanas, {nome}. Precisa de mais?",
    "{nome}, não fique sem: peça de novo na {loja} com um toque.",
    "Acabando, {nome}? A {loja} está aberta e leva até você.",
    "{nome}, lembrete amigo: hora de pedir de novo na {loja}.",
  ],
  loja_nova: [
    "Novidade na cidade, {nome}: a {loja} chegou ao app!",
    "{nome}, já conhece a {loja}? Acabou de entrar no app.",
    "Loja nova no app: {loja}. Venha conferir, {nome}!",
    "{nome}, a {loja} chegou com tudo. Que tal experimentar hoje?",
    "Chegou a {loja}, {nome}! Faça o primeiro pedido e conte para a gente.",
  ],
};

const VARIABLES = ["{nome}", "{loja}", "{cupom}"] as const;
/** Variáveis {...} de um texto que o envio não conhece (vazio = tudo certo). */
export function unknownVariables(text: string): string[] {
  return (text.match(/\{[^}]*\}/g) ?? []).filter((v) => !(VARIABLES as readonly string[]).includes(v));
}
/** O texto usa {cupom}? Então a mensagem precisa de um cupom escolhido. */
export const needsCoupon = (text: string) => text.includes("{cupom}");

/**
 * Caminho que a notificação abre no app do cliente. Só aceita caminhos do próprio app (nunca um site de fora) e
 * separa o cupom, que a sacola já preenche. Caminho estranho abre o início.
 */
export function noticeRoute(url: string | null | undefined): { path: string; coupon: string | null } {
  const raw = (url ?? "").trim();
  const [pathPart, query = ""] = raw.split("?", 2);
  const coupon = new URLSearchParams(query).get("cupom");
  const ok = /^\/(?:|promocoes|sacola|carteira|(?:loja|pedido)\/[0-9a-f-]{36})$/i.test(pathPart ?? "");
  return { path: ok ? pathPart! : "/", coupon: coupon && /^[A-Z0-9_-]{2,30}$/i.test(coupon) ? coupon.toUpperCase() : null };
}

export type HolidayBlock = "liberado" | "entregador_app" | "entregador_loja" | "todos";
export const HOLIDAY_BLOCKS: { key: HolidayBlock; label: string; hint: string }[] = [
  { key: "liberado", label: "Liberado", hint: "As lojas abrem normalmente." },
  { key: "entregador_app", label: "Sem entregadores do app", hint: "Só retirada e lojas com motoboy próprio." },
  { key: "entregador_loja", label: "Sem motoboy das lojas", hint: "Lojas com motoboy próprio só fazem retirada." },
  { key: "todos", label: "Sem nenhuma entrega", hint: "A cidade toda só faz retirada no balcão." },
];
export const holidayBlockLabel = (b: string) => HOLIDAY_BLOCKS.find((x) => x.key === b)?.label ?? "Liberado";

/** Texto do aviso no app do cliente quando hoje é feriado com bloqueio (null = nada a mostrar). */
export function holidayNotice(h: { name: string; block: string } | null | undefined, ownDelivery?: boolean): string | null {
  if (!h || h.block === "liberado") return null;
  if (h.block === "todos") return `Hoje é feriado (${h.name}): sem entregas na cidade. Dá para pedir para retirar na loja.`;
  if (ownDelivery === undefined) return `Hoje é feriado (${h.name}): algumas lojas só atendem para retirar.`;
  const blocked = (h.block === "entregador_app" && !ownDelivery) || (h.block === "entregador_loja" && ownDelivery);
  return blocked ? `Hoje é feriado (${h.name}): esta loja só atende para retirar.` : null;
}

/** Colunas do kanban que a cidade pode esconder da loja. Novos e Em preparo sempre aparecem. */
export const KANBAN_HIDEABLE = [
  { key: "pronto", label: "Pronto" },
  { key: "rota", label: "Em rota" },
  { key: "feito", label: "Entregue" },
] as const;
export type KanbanHideable = (typeof KANBAN_HIDEABLE)[number]["key"];
export function visibleColumns<T extends { key: string }>(columns: readonly T[], hidden: readonly string[] | null | undefined): T[] {
  const h = new Set(hidden ?? []);
  return columns.filter((c) => !h.has(c.key) || c.key === "novos" || c.key === "prep");
}

/** Ordem das lojas no app: abertas primeiro; depois a posição definida pela cidade; depois o nome. */
export function compareStoresForApp(
  a: { open: boolean; position?: number | null; name: string },
  b: { open: boolean; position?: number | null; name: string },
): number {
  const pa = a.position ?? Number.POSITIVE_INFINITY;
  const pb = b.position ?? Number.POSITIVE_INFINITY;
  return Number(b.open) - Number(a.open) || (pa === pb ? 0 : pa < pb ? -1 : 1) || a.name.localeCompare(b.name, "pt-BR");
}

/** Move um item da lista uma posição para cima (-1) ou para baixo (+1). */
export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return [...list];
  const next = [...list];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** Link de divulgação da loja no app do cliente (web). */
export const storeShareLink = (clientBaseUrl: string, storeId: string) => `${clientBaseUrl.replace(/\/+$/, "")}/loja/${storeId}`;
/** Mensagem pronta para mandar pelo WhatsApp com o link da loja. */
export const storeShareMessage = (storeName: string, link: string) => `Peça na ${storeName} pelo app: ${link}`;

/** Link de grupo de WhatsApp válido (chat.whatsapp.com) ou null. */
export function whatsappGroupLink(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v.startsWith("http") ? v : `https://${v}`);
    if (u.protocol !== "https:" || u.hostname !== "chat.whatsapp.com" || u.pathname.length < 2) return null;
    return `https://chat.whatsapp.com${u.pathname}`;
  } catch {
    return null;
  }
}
