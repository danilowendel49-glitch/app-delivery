import type { OptionPricing } from "./menu";

/**
 * Cadastro de produto pelo modelo do segmento (briefing, seção 16).
 * Um modelo só preenche o formulário com a unidade de venda e os blocos de escolha mais comuns.
 * Não tem preço: a loja ajusta tudo e vê a prévia antes de publicar.
 */
export const SALE_UNITS = ["unidade", "kg", "litro", "metro", "porcao", "caixa"] as const;
export type SaleUnit = (typeof SALE_UNITS)[number];

export const SALE_UNIT_LABEL: Record<SaleUnit, string> = {
  unidade: "Unidade", kg: "Quilo", litro: "Litro", metro: "Metro", porcao: "Porção", caixa: "Caixa",
};
const SALE_UNIT_SUFFIX: Record<SaleUnit, string> = {
  unidade: "", kg: " / kg", litro: " / litro", metro: " / metro", porcao: " / porção", caixa: " / caixa",
};
/** "R$ 39,90" + " / kg". Unidade simples não ganha sufixo. */
export const saleUnitSuffix = (unit: string | null | undefined): string =>
  SALE_UNIT_SUFFIX[(unit ?? "unidade") as SaleUnit] ?? "";

export const PRODUCT_SEGMENTS = [
  "Comida", "Bebida", "Mercado", "Farmácia", "Pet", "Hortifruti", "Eletrônicos", "Celulares", "Moda", "Beleza", "Casa",
  "Gás e água", "Padaria e doces",
] as const;
export type ProductSegment = (typeof PRODUCT_SEGMENTS)[number];

export type TemplateGroup = {
  name: string; min: number; max: number; required: boolean; pricing: OptionPricing;
  /** Opções de exemplo, sem preço: a loja troca pelos nomes e valores dela. */
  options: string[];
};
export type ProductTemplate = {
  key: string; segment: ProductSegment; name: string; hint: string; unit: SaleUnit; isDrink?: boolean; groups: TemplateGroup[];
};

const g = (name: string, min: number, max: number, pricing: OptionPricing, options: string[]): TemplateGroup =>
  ({ name, min, max, required: min > 0, pricing, options });

export const PRODUCT_TEMPLATES: ProductTemplate[] = [
  { key: "lanche", segment: "Comida", name: "Lanche ou combo", hint: "Ponto da carne, adicionais e bebida", unit: "unidade", groups: [
    g("Ponto da carne", 0, 1, "soma", ["Mal passada", "Ao ponto", "Bem passada"]),
    g("Adicionais", 0, 5, "soma", ["Bacon", "Queijo extra"]),
    g("Quer tirar algum ingrediente?", 0, 5, "soma", ["Sem cebola", "Sem tomate", "Sem maionese"]),
  ] },
  // Pizza de dois sabores: a loja escolhe a regra de preço (mais caro ou média) no bloco "Sabores".
  { key: "pizza", segment: "Comida", name: "Pizza (1 ou 2 sabores)", hint: "Sabores, borda e adicionais", unit: "unidade", groups: [
    g("Sabores", 1, 2, "maior", ["Calabresa", "Marguerita"]),
    g("Borda", 0, 1, "soma", ["Catupiry", "Cheddar"]),
    g("Adicionais", 0, 5, "soma", ["Bacon", "Azeitona"]),
  ] },
  { key: "marmita", segment: "Comida", name: "Marmita ou prato", hint: "Tamanho e acompanhamentos", unit: "unidade", groups: [
    g("Tamanho", 1, 1, "soma", ["Pequena", "Média", "Grande"]),
    g("Acompanhamentos", 0, 3, "soma", ["Arroz", "Feijão", "Salada"]),
  ] },
  { key: "acai", segment: "Comida", name: "Açaí ou sorvete", hint: "Tamanho e complementos", unit: "unidade", groups: [
    g("Tamanho", 1, 1, "soma", ["300 ml", "500 ml", "700 ml"]),
    g("Complementos", 0, 6, "soma", ["Granola", "Leite em pó", "Banana"]),
  ] },
  { key: "japonesa", segment: "Comida", name: "Comida japonesa", hint: "Quantidade de peças e molhos", unit: "unidade", groups: [
    g("Quantas peças", 1, 1, "soma", ["10 peças", "20 peças", "30 peças"]),
    g("Molhos", 0, 3, "soma", ["Shoyu", "Tarê", "Agridoce"]),
  ] },
  { key: "bebida", segment: "Bebida", name: "Bebida", hint: "Tamanho e temperatura", unit: "unidade", isDrink: true, groups: [
    g("Como prefere", 0, 1, "soma", ["Gelada", "Natural"]),
  ] },
  { key: "mercado", segment: "Mercado", name: "Produto de prateleira", hint: "Sem escolhas, vendido por unidade", unit: "unidade", groups: [] },
  { key: "mercado-peso", segment: "Mercado", name: "Produto por peso", hint: "Preço por quilo", unit: "kg", groups: [] },
  { key: "farmacia", segment: "Farmácia", name: "Produto de farmácia", hint: "Vendido por unidade ou caixa", unit: "caixa", groups: [] },
  { key: "pet", segment: "Pet", name: "Ração ou acessório", hint: "Tamanho da embalagem", unit: "unidade", groups: [
    g("Embalagem", 1, 1, "soma", ["1 kg", "3 kg", "10 kg"]),
  ] },
  { key: "hortifruti", segment: "Hortifruti", name: "Fruta, verdura ou legume", hint: "Preço por quilo", unit: "kg", groups: [] },
  { key: "eletronico", segment: "Eletrônicos", name: "Eletrônico", hint: "Voltagem e cor", unit: "unidade", groups: [
    g("Voltagem", 1, 1, "soma", ["110 V", "220 V", "Bivolt"]),
    g("Cor", 0, 1, "soma", ["Preto", "Branco"]),
  ] },
  { key: "celular", segment: "Celulares", name: "Celular", hint: "Memória, cor e garantia", unit: "unidade", groups: [
    g("Memória", 1, 1, "soma", ["128 GB", "256 GB"]),
    g("Cor", 1, 1, "soma", ["Preto", "Azul"]),
    g("Garantia estendida", 0, 1, "soma", ["Mais 12 meses"]),
  ] },
  { key: "acessorio-celular", segment: "Celulares", name: "Capinha, película ou carregador", hint: "Modelo do aparelho", unit: "unidade", groups: [
    g("Para qual aparelho", 1, 1, "soma", ["Modelo 1", "Modelo 2"]),
  ] },
  { key: "moda", segment: "Moda", name: "Roupa ou calçado", hint: "Tamanho e cor", unit: "unidade", groups: [
    g("Tamanho", 1, 1, "soma", ["P", "M", "G"]),
    g("Cor", 1, 1, "soma", ["Azul", "Preta"]),
  ] },
  { key: "beleza", segment: "Beleza", name: "Produto de beleza", hint: "Tom ou fragrância", unit: "unidade", groups: [
    g("Tom ou fragrância", 0, 1, "soma", ["Opção 1", "Opção 2"]),
  ] },
  { key: "gas", segment: "Gás e água", name: "Gás de cozinha", hint: "Troca do botijão ou botijão novo", unit: "unidade", groups: [
    g("Você tem o botijão vazio?", 1, 1, "soma", ["Sim, é só a troca", "Não, quero o botijão também"]),
  ] },
  { key: "agua", segment: "Gás e água", name: "Água mineral (galão)", hint: "Troca do galão", unit: "unidade", groups: [
    g("Você tem o galão vazio?", 1, 1, "soma", ["Sim, é só a troca", "Não, quero o galão também"]),
  ] },
  { key: "bolo", segment: "Padaria e doces", name: "Bolo ou torta", hint: "Tamanho, massa e recheio", unit: "unidade", groups: [
    g("Tamanho", 1, 1, "soma", ["Pequeno", "Médio", "Grande"]),
    g("Massa", 1, 1, "soma", ["Branca", "Chocolate"]),
    g("Recheio", 1, 2, "soma", ["Brigadeiro", "Doce de leite", "Morango"]),
  ] },
  { key: "padaria", segment: "Padaria e doces", name: "Pão, salgado ou doce", hint: "Vendido por unidade ou por quilo", unit: "unidade", groups: [] },
  { key: "casa", segment: "Casa", name: "Item para casa", hint: "Vendido por unidade ou metro", unit: "unidade", groups: [] },
];

export type DraftProduct = {
  name: string;
  priceCents: number | null;
  groups: { name: string; min: number; max: number; required: boolean; options: { name: string }[] }[];
};

/** O que ainda falta para publicar. Lista vazia = o botão de publicar pode ativar. */
export function productMissingFields(p: DraftProduct): string[] {
  const missing: string[] = [];
  if (!p.name.trim()) missing.push("nome do produto");
  if (p.priceCents == null || !Number.isInteger(p.priceCents) || p.priceCents < 0) missing.push("preço");
  for (const group of p.groups) {
    const label = group.name.trim() || "bloco sem nome";
    if (!group.name.trim()) missing.push("nome de um bloco de escolha");
    const min = group.required ? Math.max(1, group.min) : group.min;
    if (group.max < 1 || group.max < min) missing.push(`máximo maior ou igual ao mínimo em "${label}"`);
    if (group.options.length === 0) missing.push(`pelo menos uma opção em "${label}"`);
    else if (group.options.some((o) => !o.name.trim())) missing.push(`nome de todas as opções em "${label}"`);
    if (group.options.length > 0 && group.options.length < min) missing.push(`opções suficientes para o mínimo em "${label}"`);
  }
  return missing;
}
