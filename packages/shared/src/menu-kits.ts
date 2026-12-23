import type { OptionPricing } from "./menu";
import type { ProductSegment } from "./product-templates";

/**
 * Cadastro manual do cardápio pensado para cada ramo (pedido do Danilo em 22/12).
 * Um "modelo do ramo" sugere as categorias, os complementos prontos e os modelos de produto mais comuns.
 * Nada tem preço: a loja preenche os valores dela. Nada é criado sem a loja marcar.
 */

export type OptionSetDraft = {
  name: string; min: number; max: number; pricing: OptionPricing;
  /** Opções de exemplo (nome e, às vezes, um texto curto). */
  items: { name: string; description?: string }[];
};

export type MenuKit = {
  key: string;
  name: string;
  /** Palavras que aparecem no nome do segmento da loja (sem acento, minúsculas). */
  match: string[];
  categories: string[];
  sets: OptionSetDraft[];
  /** Grupo de modelos de produto que aparece primeiro no "Novo produto". */
  templateSegment: ProductSegment;
  /** Pizzaria: oferece o assistente de pizzas. */
  pizza?: boolean;
  /** Dica curta mostrada no topo do modelo. */
  tip: string;
};

const set = (name: string, min: number, max: number, items: (string | [string, string])[], pricing: OptionPricing = "soma"): OptionSetDraft => ({
  name, min, max, pricing,
  items: items.map((i) => (typeof i === "string" ? { name: i } : { name: i[0], description: i[1] })),
});

export const MENU_KITS: MenuKit[] = [
  {
    key: "pizzaria", name: "Pizzaria", match: ["pizza", "esfiha", "esfirra"], pizza: true, templateSegment: "Comida",
    tip: "Use o assistente de pizzas: você cadastra os tamanhos, a tabela de sabores com o preço de cada tamanho, as massas e as bordas, e o app monta as pizzas. A bebida entra em \"Peça também\" na categoria das pizzas.",
    categories: ["Pizzas salgadas", "Pizzas doces", "Esfihas", "Combos", "Bebidas", "Sobremesas"],
    sets: [
      set("Adicionais da pizza", 0, 5, ["Bacon", "Catupiry extra", "Cheddar", "Azeitona"]),
    ],
  },
  {
    key: "lanches", name: "Lanchonete e hamburgueria", match: ["lanche", "hamburg", "burger", "sanduich", "hot dog", "cachorro"], templateSegment: "Comida",
    tip: "Crie os adicionais uma vez e coloque em todos os lanches. Depois, no lanche, escolha a bebida e a batata em \"Peça também\".",
    categories: ["Hambúrgueres", "Sanduíches", "Porções", "Combos", "Bebidas", "Sobremesas"],
    sets: [
      set("Adicionais", 0, 5, ["Bacon", "Queijo extra", "Ovo", "Cheddar", "Hambúrguer extra"]),
      set("Ponto da carne", 0, 1, ["Mal passada", "Ao ponto", "Bem passada"]),
      set("Quer tirar algum ingrediente?", 0, 5, ["Sem cebola", "Sem tomate", "Sem alface", "Sem maionese"]),
      set("Molhos", 0, 3, ["Maionese da casa", "Barbecue", "Ketchup", "Mostarda"]),
    ],
  },
  {
    key: "acai", name: "Açaí e sorveteria", match: ["acai", "sorvete", "gelato", "picole"], templateSegment: "Comida",
    tip: "Os complementos grátis e os pagos ficam em blocos separados: o cliente escolhe até 3 grátis e quantos quiser dos pagos.",
    categories: ["Açaí no copo", "Açaí na tigela", "Sorvetes", "Milk-shakes", "Bebidas"],
    sets: [
      set("Complementos grátis", 0, 3, ["Granola", "Leite em pó", "Banana", "Paçoca", "Leite condensado"]),
      set("Complementos pagos", 0, 10, ["Nutella", "Morango", "Kiwi", "Bis", "Ovomaltine"]),
      set("Cobertura", 0, 1, ["Chocolate", "Morango", "Caramelo"]),
    ],
  },
  {
    key: "restaurante", name: "Restaurante e marmitaria", match: ["restaurante", "marmita", "comida", "self", "prato", "almoco", "churrasc"], templateSegment: "Comida",
    tip: "Monte a marmita com tamanho, a carne e os acompanhamentos. Bebida e sobremesa entram em \"Peça também\".",
    categories: ["Marmitas", "Pratos executivos", "Porções", "Bebidas", "Sobremesas"],
    sets: [
      set("Tamanho", 1, 1, ["Pequena", "Média", "Grande"]),
      set("Escolha a carne", 1, 1, ["Frango grelhado", "Bife acebolado", "Carne de panela"]),
      set("Acompanhamentos", 0, 4, ["Arroz", "Feijão", "Farofa", "Salada", "Batata frita"]),
    ],
  },
  {
    key: "japonesa", name: "Comida japonesa", match: ["japon", "sushi", "temaki", "oriental"], templateSegment: "Comida",
    tip: "Cadastre os combinados com a quantidade de peças e os molhos num complemento pronto.",
    categories: ["Combinados", "Temakis", "Hot rolls", "Pratos quentes", "Bebidas"],
    sets: [set("Molhos", 0, 3, ["Shoyu", "Tarê", "Agridoce"]), set("Hashi", 0, 1, ["Com hashi", "Sem hashi"])],
  },
  {
    key: "bebidas", name: "Bebidas e adega", match: ["bebida", "adega", "distribuidora", "conveniencia", "cerveja"], templateSegment: "Bebida",
    tip: "Marque \"Só para maiores de 18\" nas bebidas alcoólicas. O cliente confirma a idade antes de pôr na sacola.",
    categories: ["Cervejas", "Destilados", "Vinhos", "Refrigerantes", "Águas e sucos", "Gelo e carvão", "Petiscos"],
    sets: [set("Como prefere", 0, 1, ["Gelada", "Natural"])],
  },
  {
    key: "mercado", name: "Mercado e mercearia", match: ["mercado", "mercearia", "supermercado", "atacad", "emporio"], templateSegment: "Mercado",
    tip: "Use a planilha para subir muitos produtos de uma vez. Frutas, carnes e frios podem ser vendidos por quilo, com o peso escolhido pelo cliente.",
    categories: ["Hortifruti", "Açougue", "Frios e laticínios", "Padaria", "Mercearia", "Bebidas", "Limpeza", "Higiene", "Bebê", "Pet"],
    sets: [set("Corte da carne", 0, 1, ["Inteira", "Em bifes", "Em cubos", "Moída"])],
  },
  {
    key: "farmacia", name: "Farmácia e drogaria", match: ["farmac", "drogaria", "drogas", "manipula"], templateSegment: "Farmácia",
    tip: "Cadastre só o que é vendido sem receita. Use o código de barras para achar o produto rápido e o campo \"Apresentação\" para o tamanho da caixa.",
    categories: ["Medicamentos sem receita", "Dor e febre", "Vitaminas", "Higiene", "Beleza", "Bebê", "Primeiros socorros"],
    sets: [set("Apresentação", 1, 1, ["Caixa com 10", "Caixa com 20"])],
  },
  {
    key: "gas-agua", name: "Gás e água", match: ["gas", "agua"], templateSegment: "Gás e água",
    tip: "No gás e no galão, pergunte se o cliente tem o vasilhame vazio. A opção \"quero o botijão também\" leva o preço do casco.",
    categories: ["Gás de cozinha", "Água mineral", "Acessórios"],
    sets: [set("Você tem o vasilhame vazio?", 1, 1, ["Sim, é só a troca", "Não, quero o vasilhame também"])],
  },
  {
    key: "padaria", name: "Padaria, doceria e confeitaria", match: ["padaria", "doce", "bolo", "confeitaria", "salgado", "cafe"], templateSegment: "Padaria e doces",
    tip: "Pão e salgado podem ser vendidos por unidade ou por quilo. Bolos ganham tamanho, massa e recheio.",
    categories: ["Pães", "Salgados", "Bolos e tortas", "Doces", "Café da manhã", "Bebidas"],
    sets: [set("Recheio", 1, 2, ["Brigadeiro", "Doce de leite", "Morango", "Ninho"]), set("Massa", 1, 1, ["Branca", "Chocolate"])],
  },
  {
    key: "pet", name: "Pet shop", match: ["pet", "racao", "veterin", "agropec"], templateSegment: "Pet",
    tip: "Ração costuma ter o mesmo produto em vários pesos: use um bloco \"Embalagem\" com o preço de cada peso.",
    categories: ["Ração para cães", "Ração para gatos", "Petiscos", "Higiene", "Acessórios", "Farmácia pet"],
    sets: [set("Embalagem", 1, 1, ["1 kg", "3 kg", "10 kg", "15 kg"])],
  },
  {
    key: "celulares", name: "Celulares e eletrônicos", match: ["celular", "eletron", "informat", "games", "assistencia"], templateSegment: "Celulares",
    tip: "Celular e eletrônico vendem pela memória, cor e voltagem. Coloque a garantia estendida como opção paga.",
    categories: ["Celulares", "Capinhas e películas", "Carregadores e cabos", "Fones e caixas de som", "Informática", "Eletrodomésticos"],
    sets: [
      set("Cor", 1, 1, ["Preto", "Branco", "Azul"]),
      set("Voltagem", 1, 1, ["110 V", "220 V", "Bivolt"]),
      set("Garantia estendida", 0, 1, ["Mais 12 meses"]),
    ],
  },
  {
    key: "moda", name: "Moda e calçados", match: ["moda", "roupa", "calcad", "boutique", "confec"], templateSegment: "Moda",
    tip: "Tamanho e cor viram blocos de escolha. Cada opção pode ter estoque e foto próprios (ex.: a foto da cor).",
    categories: ["Feminino", "Masculino", "Infantil", "Calçados", "Acessórios"],
    sets: [set("Tamanho", 1, 1, ["P", "M", "G", "GG"]), set("Numeração", 1, 1, ["36", "38", "40", "42"]), set("Cor", 1, 1, ["Preta", "Branca"])],
  },
  {
    key: "beleza", name: "Beleza e cosméticos", match: ["beleza", "cosmet", "perfum", "maquiag"], templateSegment: "Beleza",
    tip: "Use o bloco \"Tom ou fragrância\" e uma foto por opção.",
    categories: ["Cabelo", "Pele", "Maquiagem", "Perfumes", "Unhas"],
    sets: [set("Tom ou fragrância", 1, 1, ["Opção 1", "Opção 2"]), set("Para presente?", 0, 1, ["Embalar para presente"])],
  },
  {
    key: "casa", name: "Casa e construção", match: ["casa", "constru", "ferragem", "utilidade", "presente", "papelaria"], templateSegment: "Casa",
    tip: "Fio, mangueira e tecido podem ser vendidos por metro. Tinta e ferramenta ganham cor e voltagem.",
    categories: ["Ferramentas", "Elétrica", "Hidráulica", "Tintas", "Utilidades", "Jardim"],
    sets: [set("Cor", 1, 1, ["Branco", "Preto"]), set("Voltagem", 1, 1, ["110 V", "220 V"])],
  },
  {
    key: "hortifruti", name: "Hortifruti e açougue", match: ["hortifruti", "sacolao", "verdur", "fruta", "acougue", "frigorif"], templateSegment: "Hortifruti",
    tip: "Venda por quilo com o peso escolhido pelo cliente (ex.: de 100 em 100 g). O estoque baixa em gramas.",
    categories: ["Frutas", "Verduras", "Legumes", "Carnes", "Frango", "Ovos"],
    sets: [set("Corte da carne", 0, 1, ["Inteira", "Em bifes", "Em cubos", "Moída"])],
  },
];

/** Tira acento e deixa minúsculo, para comparar o nome do segmento com as palavras do modelo. */
export const plainText = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Modelos que combinam com os segmentos da loja (na ordem dos segmentos). Sem nenhum, a loja escolhe da lista toda. */
export function kitsForSegments(segmentNames: string[]): MenuKit[] {
  const found: MenuKit[] = [];
  for (const name of segmentNames) {
    const plain = plainText(name);
    if (!plain) continue;
    for (const kit of MENU_KITS) {
      if (!found.includes(kit) && kit.match.some((w) => plain.includes(w))) found.push(kit);
    }
  }
  return found;
}

/** O que o modelo ainda vai criar (o que a loja já tem, pelo nome, fica de fora). */
export function kitPlan(kit: MenuKit, existingCategories: string[], existingSets: string[]): { categories: string[]; sets: OptionSetDraft[] } {
  const hasCat = new Set(existingCategories.map(plainText));
  const hasSet = new Set(existingSets.map(plainText));
  return {
    categories: kit.categories.filter((c) => !hasCat.has(plainText(c))),
    sets: kit.sets.filter((s) => !hasSet.has(plainText(s.name))),
  };
}

// ---------------------------------------------------------------------------
// Assistente de pizzaria
// ---------------------------------------------------------------------------
export type PizzaSize = { key: string; name: string; slices: number; max_flavors: number };
export type PizzaFlavor = { key: string; name: string; description?: string; active?: boolean; prices: Record<string, number> };
export type PizzaCrust = { key: string; name: string; active?: boolean; prices: Record<string, number> };
export type PizzaDough = { key: string; name: string; price_cents: number; active?: boolean };
export type PizzaConfig = {
  /** Pizza de mais de um sabor: cobra pelo mais caro ou pela média (regra da loja). */
  pricing: "maior" | "media";
  sizes: PizzaSize[]; flavors: PizzaFlavor[]; crusts: PizzaCrust[]; doughs: PizzaDough[];
};

export const PIZZA_MAX_FLAVORS = 4;

/** Chave curta e estável a partir do nome ("Frango c/ Catupiry" → "frango-c-catupiry"). */
export function pizzaKey(name: string, taken: string[] = []): string {
  const base = plainText(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 16) || "item";
  let key = base;
  for (let i = 2; taken.includes(key); i++) key = `${base.slice(0, 13)}-${i}`;
  return key;
}

/** Começo comum de pizzaria do interior: o dono troca os nomes, os pedaços e os preços. */
export function starterPizzaConfig(): PizzaConfig {
  return {
    pricing: "maior",
    sizes: [
      { key: "broto", name: "Broto", slices: 4, max_flavors: 1 },
      { key: "media", name: "Média", slices: 6, max_flavors: 2 },
      { key: "grande", name: "Grande", slices: 8, max_flavors: 2 },
      { key: "familia", name: "Família", slices: 12, max_flavors: 3 },
    ],
    flavors: [
      { key: "mussarela", name: "Mussarela", description: "Molho de tomate, mussarela e orégano", prices: {} },
      { key: "calabresa", name: "Calabresa", description: "Calabresa, cebola e azeitona", prices: {} },
      { key: "frango-catupiry", name: "Frango com catupiry", description: "Frango desfiado e catupiry", prices: {} },
      { key: "portuguesa", name: "Portuguesa", description: "Presunto, ovo, cebola, ervilha e mussarela", prices: {} },
    ],
    crusts: [
      { key: "catupiry", name: "Borda de catupiry", prices: {} },
      { key: "cheddar", name: "Borda de cheddar", prices: {} },
    ],
    doughs: [
      { key: "tradicional", name: "Tradicional", price_cents: 0 },
      { key: "fina", name: "Fina", price_cents: 0 },
    ],
  };
}

/** Problemas que travam o "Salvar pizzas" (a mesma conferência é feita no banco). */
export function pizzaConfigProblems(c: PizzaConfig): string[] {
  const out: string[] = [];
  if (c.sizes.length === 0) out.push("cadastre pelo menos um tamanho");
  if (c.flavors.length === 0) out.push("cadastre pelo menos um sabor");
  for (const s of c.sizes) {
    if (!s.name.trim()) out.push("dê nome a todos os tamanhos");
    if (s.max_flavors < 1 || s.max_flavors > PIZZA_MAX_FLAVORS) out.push(`"${s.name || "tamanho"}": de 1 a ${PIZZA_MAX_FLAVORS} sabores por pizza`);
    if (!c.flavors.some((f) => Number.isInteger(f.prices[s.key]))) out.push(`"${s.name || "tamanho"}": coloque o preço de pelo menos um sabor`);
  }
  if (c.flavors.some((f) => !f.name.trim())) out.push("dê nome a todos os sabores");
  if ([...c.crusts, ...c.doughs].some((x) => !x.name.trim())) out.push("dê nome a todas as bordas e massas");
  return [...new Set(out)];
}

/** Preço de uma pizza montada: sabores pela regra da loja + borda + massa. Em centavos. */
export function pizzaPriceCents(c: PizzaConfig, sizeKey: string, flavorKeys: string[], crustKey?: string | null, doughKey?: string | null): number {
  const prices = flavorKeys.map((k) => c.flavors.find((f) => f.key === k)?.prices[sizeKey]).filter((p): p is number => Number.isInteger(p));
  if (prices.length === 0) return 0;
  const flavors = c.pricing === "maior" ? Math.max(...prices) : Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
  const crust = crustKey ? c.crusts.find((x) => x.key === crustKey)?.prices[sizeKey] ?? 0 : 0;
  const dough = doughKey ? c.doughs.find((x) => x.key === doughKey)?.price_cents ?? 0 : 0;
  return flavors + crust + dough;
}

// ---------------------------------------------------------------------------
// Peça também
// ---------------------------------------------------------------------------
export type SuggestionCandidate = { id: string; available: boolean };

/**
 * Sugestões para mostrar depois de pôr um produto na sacola: as do produto, ou as da categoria quando o produto não tem.
 * Tira o que já está na sacola, o próprio produto e o que está indisponível. No máximo 3.
 */
export function pickSuggestions(own: string[], fromCategory: string[], productId: string, inCart: string[], candidates: SuggestionCandidate[], max = 3): string[] {
  const list = own.length > 0 ? own : fromCategory;
  const ok = new Map(candidates.map((c) => [c.id, c.available]));
  return [...new Set(list)].filter((id) => id !== productId && !inCart.includes(id) && ok.get(id) === true).slice(0, max);
}
