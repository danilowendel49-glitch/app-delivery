// Busca por frase: o cliente escreve do jeito que fala ("algo doce até 20 reais", "lanche barato")
// e o app entende o valor máximo, o tipo de comida e as palavras que importam. Sem internet nem IA:
// funciona em celular simples e não custa nada por busca.
import { plainText } from "./menu-kits";

export type PhraseQuery = {
  /** Palavras que precisam aparecer todas (sem acento, minúsculas). */
  all: string[];
  /** Palavras de um tipo de comida: basta uma aparecer. */
  any: string[];
  /** Preço máximo em centavos, quando a pessoa disse. */
  maxCents: number | null;
  /** Mais barato primeiro. */
  cheapFirst: boolean;
  /** O que o app entendeu, para mostrar na tela. */
  understood: string[];
};


const STOP = new Set(["a", "o", "as", "os", "um", "uma", "uns", "umas", "de", "da", "do", "das", "dos", "e", "ou", "com", "para", "pra", "pro", "por",
  "em", "no", "na", "nos", "nas", "que", "eu", "me", "quero", "queria", "preciso", "tem", "algo", "alguma", "algum", "coisa", "comer", "beber", "pedir",
  "hoje", "agora", "bem", "bom", "boa", "muito", "mais", "ate", "reais", "real", "conto", "contos", "r$", "rs", "por favor", "favor", "ai", "la", "so"]);

/** Tipos de comida que a pessoa fala e o que procurar no cardápio. */
const KINDS: { label: string; triggers: string[]; words: string[] }[] = [
  { label: "doces", triggers: ["doce", "doces", "sobremesa", "sobremesas"], words: ["acai", "sorvete", "bolo", "pudim", "brigadeiro", "doce", "chocolate", "torta", "milk", "brownie", "petit", "mousse", "creme"] },
  { label: "lanches", triggers: ["lanche", "lanches", "sanduiche", "hamburguer", "hamburger", "burger"], words: ["burger", "hamburguer", "x-", "lanche", "sanduiche", "hot dog", "cachorro", "misto", "bauru"] },
  { label: "bebidas", triggers: ["bebida", "bebidas", "sede", "beber"], words: ["suco", "refrigerante", "refri", "agua", "cerveja", "coca", "guarana", "cha", "energetico", "lata", "600ml", "2l"] },
  { label: "comida leve", triggers: ["leve", "saudavel", "fit", "dieta", "light"], words: ["salada", "fit", "grelhado", "integral", "fruta", "natural", "suco", "wrap"] },
  { label: "para dividir", triggers: ["familia", "galera", "dividir", "turma"], words: ["combo", "familia", "grande", "gigante", "pizza", "porcao", "balde", "kit"] },
  { label: "café da manhã", triggers: ["cafe", "manha", "padaria"], words: ["cafe", "pao", "queijo", "bolo", "tapioca", "misto", "leite"] },
  { label: "remédios", triggers: ["remedio", "remedios", "farmacia", "dor", "febre", "gripe"], words: ["dipirona", "paracetamol", "ibuprofeno", "xarope", "vitamina", "analgesico", "antigripal", "remedio"] },
];
const CHEAP = new Set(["barato", "barata", "baratinho", "economico", "economica", "promocao", "oferta", "conta"]);

/** "20", "20,50", "20 reais", "R$ 20" depois de "até", "por", "menos de" ou sozinho com "reais". */
function readMax(text: string): { cents: number | null; rest: string } {
  const m = text.match(/(?:ate|por|menos de|abaixo de|no maximo|maximo)\s*(?:r\$\s*)?(\d{1,4})(?:[.,](\d{1,2}))?(?:\s*(?:reais|real|contos?))?/)
    ?? text.match(/(?:r\$\s*)(\d{1,4})(?:[.,](\d{1,2}))?/)
    ?? text.match(/(\d{1,4})(?:[.,](\d{1,2}))?\s*(?:reais|real|contos?)/);
  if (!m) return { cents: null, rest: text };
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
  return { cents: cents > 0 ? cents : null, rest: text.replace(m[0], " ") };
}

/** Tira o plural simples ("pizzas" → "pizza") para casar com o cardápio. */
const singular = (w: string) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

export function parsePhrase(input: string): PhraseQuery {
  const { cents, rest } = readMax(plainText(input));
  const words = rest.replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter(Boolean);
  const all: string[] = [];
  const any: string[] = [];
  const understood: string[] = [];
  let cheapFirst = false;
  for (const w of words) {
    if (CHEAP.has(w)) { cheapFirst = true; continue; }
    const kind = KINDS.find((k) => k.triggers.includes(w));
    if (kind) {
      if (!understood.includes(kind.label)) { understood.push(kind.label); any.push(...kind.words.filter((x) => !any.includes(x))); }
      continue;
    }
    if (STOP.has(w) || w.length < 2 || /^\d+$/.test(w)) continue;
    const s = singular(w);
    if (!all.includes(s)) all.push(s);
  }
  if (cents) understood.push(`até R$ ${(cents / 100).toFixed(2).replace(".", ",")}`);
  if (cheapFirst) understood.push("mais barato primeiro");
  return { all: all.slice(0, 6), any: any.slice(0, 16), maxCents: cents, cheapFirst, understood };
}

/** Vale a pena buscar? (tem palavra, tipo de comida ou preço) */
export const hasPhrase = (q: PhraseQuery) => q.all.length > 0 || q.any.length > 0 || q.maxCents !== null;

const plain = (w: string) => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Quantas letras é preciso trocar, tirar ou pôr para uma palavra virar a outra. */
function letterDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(row[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length]!;
}

/** "Você quis dizer...": a palavra conhecida mais parecida com o que foi digitado errado ("piza" vira "Pizza"). */
export function didYouMean(typed: string, words: readonly string[]): string | null {
  const t = plain(typed);
  if (t.length < 3) return null;
  let best: { word: string; d: number } | null = null;
  for (const word of words) {
    const d = letterDistance(t, plain(word));
    if (d > 0 && d <= (t.length <= 5 ? 1 : 2) && (!best || d < best.d)) best = { word, d };
  }
  return best?.word ?? null;
}
