import { BRAND_NAME } from "@app/shared";
import { colors } from "@app/ui";
import { isDarkNow, textScaleNow } from "./lib/appearance";

type Palette = {
  accent: string; accentText: string; background: string; surface: string; text: string; muted: string; border: string;
  line: string; soft: string; tint: string; tintStrong: string; tintIcon: string; success: string;
  successSoft: string; dangerSoft: string; warnSoft: string; control: string; inverse: string; page: string;
  successStrong: string; successLine: string; danger: string; dangerStrong: string; dangerLine: string; warn: string;
  star: string; gold: string; goldSoft: string; accentDeep: string; accentBright: string; tintLine: string;
  successDeep: string; onColor: string; ink: string; inkSoft: string; inkMuted: string; shadow: string; info: string;
  statusBar: "dark" | "light";
};

/** Cores que não mudam entre claro e escuro: texto sobre cor, faixas escuras, estrelas, prêmio. */
const fixed = {
  /** Texto e ícone em cima de cor forte (botão laranja, foto, faixa escura) */
  onColor: "#FFFFFF",
  /** Faixa escura (cronômetro, barra do pedido) e texto em cima de amarelo */
  ink: "#1B1B1F",
  inkSoft: "#2A2B31",
  /** Texto de apoio em cartão que fica sempre branco */
  inkMuted: "#6B6B76",
  shadow: "#000000",
  /** Fundo forte de selo com letra branca (laranja mais escuro, lê bem em letra pequena) */
  accentDeep: "#C83C14",
  /** Laranja claro em cima de fundo escuro */
  accentBright: "#FF6A3D",
  successStrong: "#16A34A",
  /** Verde escuro do cartão de saldo e do selo de cashback (letra branca em cima) */
  successDeep: "#166534",
  dangerStrong: "#D92D20",
  /** Estrela da nota */
  star: "#F5A524",
  /** Prêmio, giro, moeda */
  gold: "#FFC93C",
  /** Ponto azul do "você está aqui" no mapa (o mesmo dos apps de mapa) */
  info: "#1A73E8",
} as const;

/** Cores do app claro. */
const light: Palette = {
  accent: colors.accent,
  /** Laranja para letra pequena: o da marca fica fraco em texto pequeno no fundo claro (decisão do Danilo, 23/12) */
  accentText: "#CC3B12",
  background: colors.background,
  surface: colors.surface,
  text: colors.text,
  muted: colors.muted,
  border: "#E3E3E8",
  /** Linhas e bordas de cartão */
  line: "#EEEEF2",
  /** Fundo de chip, campo e botão neutro */
  soft: "#F4F4F6",
  /** Laranja bem claro (fundo de ícone, botão suave) */
  tint: "#FDEFEA",
  tintStrong: "#FDE7DF",
  tintIcon: "#F7B9A5",
  success: "#15803D",
  successSoft: "#E7F6EC",
  dangerSoft: "#FEE2E2",
  warnSoft: "#FFF4DB",
  /** Bolinha de opção desmarcada, trilho do interruptor */
  control: "#C4C4CC",
  /** Fundo escuro de algo selecionado (chip, aba) com texto branco */
  inverse: "#1B1B1F",
  /** Fundo em volta do app quando aberto no computador */
  page: "#E4E4E9",
  ...fixed,
  successLine: "#BBF7D0",
  danger: "#B42318",
  dangerLine: "#F5C2BE",
  warn: "#B45309",
  goldSoft: "#FDE68A",
  tintLine: "#FBD3C2",
  statusBar: "dark",
};

/** Cores do modo escuro: mesma marca, fundos escuros e textos claros. */
const dark: Palette = {
  accent: colors.accent,
  /** No escuro a letra pequena laranja fica mais clara, para ler bem no fundo escuro */
  accentText: "#FF6A3D",
  background: "#121316",
  surface: "#1C1D22",
  text: "#F4F4F6",
  muted: "#A3A3AD",
  border: "#33343B",
  line: "#2B2C32",
  soft: "#26272D",
  tint: "#3A231B",
  tintStrong: "#46281D",
  tintIcon: "#B8664C",
  success: "#4ADE80",
  successSoft: "#15301F",
  dangerSoft: "#3B1A1A",
  warnSoft: "#3A3120",
  control: "#55565E",
  inverse: "#3A3B42",
  page: "#08080A",
  ...fixed,
  successLine: "#14532D",
  danger: "#F87171",
  dangerLine: "#5B2A27",
  warn: "#FBBF24",
  goldSoft: "#4A3B12",
  tintLine: "#5A2E20",
  statusBar: "light",
};

/**
 * Tema do app. É escolhido uma vez, quando o app abre (claro, escuro ou igual ao celular, no Perfil);
 * trocar a opção reabre o app com as cores novas.
 */
export const theme = { title: BRAND_NAME, dark: isDarkNow(), ...(isDarkNow() ? dark : light) };

/**
 * Peças do app: um conjunto pequeno de medidas usado em todas as telas (antes eram 29 cantos e 21 tamanhos de letra
 * escritos à mão). Na opção "Letra maior" do Perfil, todos os tamanhos crescem juntos.
 */
const scale = textScaleNow();
/** Tamanho de letra fora da escala (só números gigantes de tela cheia). Cresce com a "Letra maior". */
export const fs = (n: number) => Math.round(n * scale);

/** Escala de letras: 10 tamanhos. */
export const font = {
  /** Selo, contador, legenda curta */
  xs: fs(12),
  /** Texto de apoio */
  sm: fs(13),
  /** Texto corrido e de apoio principal */
  md: fs(14),
  /** Título de linha, botão, campo */
  base: fs(15),
  /** Título de seção */
  lg: fs(18),
  /** Título de cartão grande */
  xl: fs(20),
  /** Título da tela */
  x2: fs(24),
  /** Número em destaque (prazo, saldo) */
  x3: fs(30),
  x4: fs(36),
  /** Número de tela cheia (retrospectiva) */
  display: fs(50),
} as const;

/** Os três pesos da Plus Jakarta Sans usados no app. */
export const fonts = {
  regular: "PlusJakartaSans_400Regular",
  bold: "PlusJakartaSans_700Bold",
  heavy: "PlusJakartaSans_800ExtraBold",
} as const;

/** Cantos: 5 medidas e o redondo (pílula ou bolinha). */
export const radius = {
  /** Selo pequeno, barra fina */
  xs: 6,
  /** Chip pequeno, miniatura */
  sm: 10,
  /** Botão, campo, linha clicável */
  md: 14,
  /** Cartão */
  lg: 18,
  /** Folha que sobe, foto grande */
  xl: 24,
  /** Pílula e bolinha */
  pill: 999,
} as const;

/**
 * Cores de festa e de prêmio (roleta, confete, retrospectiva, medalhas). Ficam só aqui, com nome, para nenhuma
 * tela inventar cor nova; não mudam no modo escuro porque ficam sempre sobre fundo próprio.
 */
export const decor = {
  purple: "#7C3AED",
  purpleSoft: "#EDE9FE",
  pink: "#EC4899",
  sky: "#38BDF8",
  blue: "#2563EB",
  lemon: "#FDE047",
  lime: "#D9F99D",
  bronze: "#CD7F32",
  /** Fundo do banner enquanto a foto carrega */
  photoBack: "#2A211D",
  /** Cartão do sorteio */
  raffleFrom: "#2A1060",
  raffleTo: "#B8320E",
  raffleInk: "#3B1408",
  /** Ouro da roleta e do selo de prêmio */
  goldPale: "#FFE58A",
  goldLight: "#FFF7C2",
  goldGlass: "#FFF1B0",
  goldCream: "#FFF4D6",
  goldInk: "#5B4A2A",
  goldEdge: "#8A4B08",
  amber: "#D97706",
  amberDeep: "#B45309",
  orangeLight: "#FF7A45",
  orangeGlow: "#FF8A3D",
  /** Trilho da barra de fidelidade no claro */
  track: "#DCE3F0",
  disabled: "#E9E9EE",
  /** Telas da retrospectiva: cor de cima, cor de baixo e brilho */
  stories: {
    abertura: { from: "#E8461A", to: "#7A1F06", glow: "#FFB020" },
    pedidos: { from: "#7C3AED", to: "#2E1065", glow: "#EC4899" },
    loja: { from: "#1B1B1F", to: "#1B1B1F", glow: "#E8461A" },
    prato: { from: "#C2410C", to: "#431407", glow: "#FDE047" },
    horario: { from: "#1D4ED8", to: "#172554", glow: "#38BDF8" },
    economia: { from: "#15803D", to: "#052E16", glow: "#FDE047" },
    posicao: { from: "#BE185D", to: "#500724", glow: "#FFB020" },
    resumo: { from: "#E8461A", to: "#5B1604", glow: "#FFB020" },
  },
} as const;

/** No computador o app fica do tamanho de um celular grande, no meio da tela. */
export const APP_MAX_WIDTH = 480;
