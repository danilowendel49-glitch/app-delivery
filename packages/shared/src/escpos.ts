/**
 * Comanda para impressora térmica (ESC/POS). Gera os bytes prontos para mandar à impressora.
 * Impressoras térmicas não entendem UTF-8: os acentos vão pela tabela de caracteres
 * (CP850 ou CP860). Se a impressora não tiver nenhuma, use "ascii" (tira os acentos).
 */
import { formatBRL } from "./money";
import { formatPhoneBR } from "./phone";
import type { PaymentMethod } from "./order-status";

export type CodePage = "cp850" | "cp860" | "ascii";
export type ReceiptOptions = { width?: 32 | 42 | 48; codePage?: CodePage; cut?: boolean };

export type ReceiptOrder = {
  number: number;
  storeName: string;
  createdAt: string;
  type: "entrega" | "retirada";
  paymentMethod: PaymentMethod;
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  changeForCents: number | null;
  notes: string | null;
  customerName: string;
  customerPhone: string | null;
  address: { street?: string; number?: string; complement?: string; reference?: string; neighborhood?: string } | null;
  items: { quantity: number; name: string; totalCents: number; options: string[]; notes?: string | null }[];
  reprint?: boolean;
};

const ESC = 0x1b;
const GS = 0x1d;
const CMD = {
  init: [ESC, 0x40],
  alignLeft: [ESC, 0x61, 0],
  alignCenter: [ESC, 0x61, 1],
  boldOn: [ESC, 0x45, 1],
  boldOff: [ESC, 0x45, 0],
  big: [GS, 0x21, 0x11], // altura e largura dobradas
  normal: [GS, 0x21, 0x00],
  cut: [GS, 0x56, 66, 0], // avança e corta
};
const CODE_PAGE_N: Record<Exclude<CodePage, "ascii">, number> = { cp850: 2, cp860: 3 };

// Letras do português nas duas tabelas mais comuns em impressoras térmicas
const CP850: Record<string, number> = {
  á: 0xa0, à: 0x85, â: 0x83, ã: 0xc6, é: 0x82, ê: 0x88, í: 0xa1, ó: 0xa2, ô: 0x93, õ: 0xe4, ú: 0xa3, ü: 0x81, ç: 0x87,
  Á: 0xb5, À: 0xb7, Â: 0xb6, Ã: 0xc7, É: 0x90, Ê: 0xd2, Í: 0xd6, Ó: 0xe0, Ô: 0xe2, Õ: 0xe5, Ú: 0xe9, Ü: 0x9a, Ç: 0x80,
  º: 0xa7, ª: 0xa6,
};
const CP860: Record<string, number> = {
  á: 0xa0, à: 0x85, â: 0x83, ã: 0x84, é: 0x82, ê: 0x88, í: 0xa1, ó: 0xa2, ô: 0x93, õ: 0x94, ú: 0xa3, ü: 0x81, ç: 0x87,
  Á: 0x86, À: 0x91, Â: 0x8f, Ã: 0x8e, É: 0x90, Ê: 0x89, Í: 0x8b, Ó: 0x9f, Ô: 0x8c, Õ: 0x99, Ú: 0x96, Ü: 0x9a, Ç: 0x80,
  º: 0xa7, ª: 0xa6,
};

/** Texto -> bytes na tabela da impressora. O que não existe na tabela vira a letra sem acento (ou "?"). */
export function encodeText(text: string, codePage: CodePage = "cp850"): number[] {
  const table = codePage === "cp850" ? CP850 : codePage === "cp860" ? CP860 : null;
  const out: number[] = [];
  // "·" não existe nas tabelas das impressoras: sai como "-" (antes saía "?")
  for (const ch of text.replace(/[\u00a0\u202f]/g, " ").replace(/·/g, "-")) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code < 0x7f) out.push(code);
    else if (ch === "\n") out.push(0x0a);
    else if (table && table[ch] !== undefined) out.push(table[ch]);
    else {
      const plain = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
      const c = plain.charCodeAt(0);
      out.push(plain.length > 0 && c >= 0x20 && c < 0x7f ? c : 0x3f);
    }
  }
  return out;
}

/** Quebra o texto em linhas de no máximo `width` caracteres, sem cortar palavras quando dá. */
export function wrap(text: string, width: number, indent = ""): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : `${indent}${word}`;
    if (candidate.length <= width) line = candidate;
    else {
      if (line) lines.push(line);
      let rest = `${indent}${word}`;
      while (rest.length > width) { lines.push(rest.slice(0, width)); rest = indent + rest.slice(width); }
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** "2x Combo clássico ........ R$ 75,80" ajustado à largura (o nome quebra se for longo). */
export function twoColumns(left: string, right: string, width: number): string[] {
  const room = width - right.length - 1;
  const parts = wrap(left, Math.max(8, room));
  const last = parts.pop() ?? "";
  return [...parts, last + " ".repeat(Math.max(1, width - last.length - right.length)) + right];
}

const money = (c: number) => formatBRL(c).replace(/[\u00a0\u202f]/g, " ");

function paymentLines(o: ReceiptOrder): string[] {
  switch (o.paymentMethod) {
    case "pix_online": return ["PAGO NO APP (PIX)", "NAO COBRAR DO CLIENTE"];
    case "cartao_online": return ["PAGO NO APP (CARTAO)", "NAO COBRAR DO CLIENTE"];
    case "cartao_entrega": return [`COBRAR ${money(o.totalCents)}`, "NA MAQUININHA"];
    case "pix_loja": return ["PAGO POR PIX A LOJA", "NAO COBRAR DO CLIENTE"];
    default: return [
      `COBRAR ${money(o.totalCents)} EM DINHEIRO`,
      o.changeForCents ? `Troco para ${money(o.changeForCents)} (${money(o.changeForCents - o.totalCents)})` : "Sem troco",
    ];
  }
}

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(new Date(iso));

/** Monta a comanda inteira em bytes ESC/POS. */
export function buildReceipt(o: ReceiptOrder, opts: ReceiptOptions = {}): Uint8Array {
  const width = opts.width ?? 32;
  const cp = opts.codePage ?? "cp850";
  const bytes: number[] = [];
  const raw = (b: number[]) => bytes.push(...b);
  const text = (t: string) => raw(encodeText(t, cp));
  const line = (t = "") => text(`${t}\n`);
  const rule = () => line("-".repeat(width));

  raw(CMD.init);
  if (cp !== "ascii") raw([ESC, 0x74, CODE_PAGE_N[cp]]);

  raw(CMD.alignCenter);
  line(o.storeName);
  raw(CMD.big); raw(CMD.boldOn);
  line(`PEDIDO #${o.number}`);
  raw(CMD.normal);
  line(o.type === "entrega" ? "ENTREGA" : "RETIRADA NO BALCÃO");
  raw(CMD.boldOff);
  line(dateTime(o.createdAt) + (o.reprint ? " · 2ª via" : ""));
  raw(CMD.alignLeft);
  rule();

  for (const i of o.items) {
    raw(CMD.boldOn);
    for (const l of twoColumns(`${i.quantity}x ${i.name}`, money(i.totalCents), width)) line(l);
    raw(CMD.boldOff);
    for (const opt of i.options) for (const l of wrap(`+ ${opt}`, width, "   ")) line(l.startsWith("   ") ? l : `   ${l}`);
    if (i.notes) for (const l of wrap(`OBS: ${i.notes}`, width, "   ")) line(l.startsWith("   ") ? l : `   ${l}`);
  }
  rule();
  for (const l of twoColumns("Subtotal", money(o.subtotalCents), width)) line(l);
  if (o.type === "entrega") for (const l of twoColumns("Entrega", o.deliveryFeeCents ? money(o.deliveryFeeCents) : "Grátis", width)) line(l);
  if (o.discountCents > 0) for (const l of twoColumns("Cupom (pago pelo app)", `- ${money(o.discountCents)}`, width)) line(l);
  raw(CMD.boldOn);
  for (const l of twoColumns("TOTAL", money(o.totalCents), width)) line(l);
  rule();
  raw(CMD.alignCenter);
  for (const l of paymentLines(o)) for (const w of wrap(l, width)) line(w);
  raw(CMD.boldOff); raw(CMD.alignLeft);
  rule();

  line(`Cliente: ${o.customerName}`);
  if (o.customerPhone) line(`Tel: ${formatPhoneBR(o.customerPhone)}`);
  if (o.type === "entrega" && o.address) {
    const a = o.address;
    for (const l of wrap(`${a.street ?? ""}${a.number ? `, ${a.number}` : ""}${a.complement ? ` - ${a.complement}` : ""}`, width)) line(l);
    if (a.neighborhood) line(`Bairro: ${a.neighborhood}`);
    if (a.reference) for (const l of wrap(`Ref.: ${a.reference}`, width)) line(l);
  }
  if (o.notes) {
    rule();
    raw(CMD.boldOn);
    for (const l of wrap(`OBS DO PEDIDO: ${o.notes}`, width)) line(l);
    raw(CMD.boldOff);
  }
  line(); line(); line();
  if (opts.cut !== false) raw(CMD.cut);
  return Uint8Array.from(bytes);
}

// ---------------------------------------------------------------------------
// Várias impressoras na loja (caixa, cozinha, bar...)
// ---------------------------------------------------------------------------
export type StationMode = "completa" | "producao";
/** Como o trabalho da fila chega para o aparelho que imprime. */
export type PrintJobInfo = {
  reason: "aceito" | "reimpressao" | "cancelado";
  /** Itens do pedido que saem nesta impressora (null = todos) */
  itemIds: string[] | null;
  copies: number;
  station: { name: string; mode: StationMode } | null;
};

/** Só os itens que vão para esta impressora. */
export function itemsForJob<T extends { id: string }>(items: T[], itemIds: string[] | null): T[] {
  if (!itemIds) return items;
  const wanted = new Set(itemIds);
  return items.filter((i) => wanted.has(i.id));
}

/**
 * Comanda de produção (cozinha, bar, chapa): só o que preparar, letra grande, sem preço,
 * sem pagamento e sem endereço. Cada item sai em destaque para a equipe ler de longe.
 */
export function buildKitchenTicket(o: ReceiptOrder, station: string, opts: ReceiptOptions = {}): Uint8Array {
  const width = opts.width ?? 32;
  const half = Math.floor(width / 2); // letra dobrada ocupa o dobro
  const cp = opts.codePage ?? "cp850";
  const bytes: number[] = [];
  const raw = (b: number[]) => bytes.push(...b);
  const line = (t = "") => raw(encodeText(`${t}\n`, cp));
  const rule = () => line("-".repeat(width));

  raw(CMD.init);
  if (cp !== "ascii") raw([ESC, 0x74, CODE_PAGE_N[cp]]);
  raw(CMD.alignCenter);
  raw(CMD.boldOn);
  line(station.toUpperCase());
  raw(CMD.big);
  line(`#${o.number}`);
  raw(CMD.normal);
  line(o.type === "entrega" ? "ENTREGA" : "RETIRADA NO BALCÃO");
  raw(CMD.boldOff);
  line(dateTime(o.createdAt) + (o.reprint ? " · 2ª via" : "") + ` · ${o.customerName.split(" ")[0]}`);
  raw(CMD.alignLeft);
  rule();
  for (const i of o.items) {
    raw(CMD.big); raw(CMD.boldOn);
    for (const l of wrap(`${i.quantity}x ${i.name}`, half)) line(l);
    raw(CMD.normal); raw(CMD.boldOff);
    for (const opt of i.options) for (const l of wrap(`+ ${opt}`, width, "   ")) line(l.startsWith("   ") ? l : `   ${l}`);
    if (i.notes) {
      raw(CMD.boldOn);
      for (const l of wrap(`OBS: ${i.notes}`, width, "   ")) line(l.startsWith("   ") ? l : `   ${l}`);
      raw(CMD.boldOff);
    }
    line();
  }
  if (o.notes) {
    rule();
    raw(CMD.boldOn);
    for (const l of wrap(`OBS DO PEDIDO: ${o.notes}`, width)) line(l);
    raw(CMD.boldOff);
  }
  line(); line(); line();
  if (opts.cut !== false) raw(CMD.cut);
  return Uint8Array.from(bytes);
}

/** Aviso de pedido cancelado depois de aceito: para a cozinha parar de preparar. */
export function buildCancelTicket(o: Pick<ReceiptOrder, "number" | "items">, station: string | null, opts: ReceiptOptions = {}): Uint8Array {
  const width = opts.width ?? 32;
  const cp = opts.codePage ?? "cp850";
  const bytes: number[] = [];
  const raw = (b: number[]) => bytes.push(...b);
  const line = (t = "") => raw(encodeText(`${t}\n`, cp));

  raw(CMD.init);
  if (cp !== "ascii") raw([ESC, 0x74, CODE_PAGE_N[cp]]);
  raw(CMD.alignCenter); raw(CMD.boldOn);
  if (station) line(station.toUpperCase());
  raw(CMD.big);
  line("CANCELADO");
  line(`#${o.number}`);
  raw(CMD.normal);
  line("NÃO PREPARAR");
  raw(CMD.boldOff); raw(CMD.alignLeft);
  line("-".repeat(width));
  for (const i of o.items) for (const l of wrap(`${i.quantity}x ${i.name}`, width)) line(l);
  line(); line(); line();
  if (opts.cut !== false) raw(CMD.cut);
  return Uint8Array.from(bytes);
}

/**
 * Bytes de um trabalho da fila: comanda completa, de produção ou aviso de cancelado,
 * repetidos pelo número de vias. `o.items` já precisa vir só com os itens do trabalho.
 */
export function buildJobTicket(o: ReceiptOrder, job: PrintJobInfo, opts: ReceiptOptions = {}): Uint8Array {
  const order = { ...o, reprint: job.reason === "reimpressao" };
  const one = job.reason === "cancelado"
    ? buildCancelTicket(order, job.station?.name ?? null, opts)
    : job.station?.mode === "producao"
      ? buildKitchenTicket(order, job.station.name, opts)
      : buildReceipt(order, opts);
  const copies = Math.min(3, Math.max(1, job.copies || 1));
  if (copies === 1) return one;
  const all = new Uint8Array(one.length * copies);
  for (let k = 0; k < copies; k++) all.set(one, k * one.length);
  return all;
}
