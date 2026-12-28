import { BRAND_NAME } from "@app/shared";
import { colors } from "@app/ui";
import { isDarkNow, textScaleNow } from "./lib/appearance";

type Palette = {
  statusBar: "light" | "dark";
  accent: string; accentSoft: string; background: string; surface: string; surface2: string; line: string;
  text: string; muted: string; border: string; green: string; greenText: string; gold: string; danger: string;
  blue: string; page: string; map: string; greenBg: string; greenSoft: string; goldBg: string; dangerBg: string;
  heroOn: string; greenLine: string; track: string; goldTint: string; chipText: string; onColorSoft: string;
  control: string; inkGlass: string; medalBronze: string; medalSilver: string; medalGold: string; tipBg: string; tipIcon: string; tipText: string;
};

/** Cores que não mudam entre claro e escuro. */
const fixed = {
  /** Texto e ícone em cima de cor forte (botão laranja, botão verde, selo) */
  onColor: "#FFFFFF",
  shadow: "#000000",
  /** Fundo escuro atrás de uma janela que abre por cima */
  scrim: "rgba(0,0,0,0.6)",
  /** Bolinha, contador e botão translúcido em cima de cor forte */
  onColorGlass: "rgba(255,255,255,0.2)",
  onColorGlassStrong: "rgba(255,255,255,0.25)",
  /** Erro em fundo próprio (tela de entrar) */
  dangerStrong: "#D92D20",
} as const;

/** Tema escuro (protótipos 2-app-entregador): o padrão do app empresarial. */
const dark: Palette = {
  statusBar: "light",
  accent: colors.accent,
  /** Laranja claro para texto e ícone pequeno no fundo escuro */
  accentSoft: "#FB8C5F",
  background: colors.partnerBackground,
  surface: "#22242A",
  surface2: "#2A2D35",
  line: "#33363E",
  text: "#F4F4F6",
  muted: "#B4B4BC",
  border: "#3A3C44",
  green: "#15803D",
  greenText: "#4ADE80",
  gold: "#FDBA74",
  danger: "#F87171",
  blue: "#3B82F6",
  /** Fundo em volta do app quando ele abre numa tela grande (computador) */
  page: "#0C0D10",
  map: "#1E2026",
  greenBg: "#1F3A2A",
  greenSoft: "#86EFAC",
  goldBg: "#3A2A1F",
  dangerBg: "#3A1F22",
  /** Cartão do dia quando está online (verde bem escuro) */
  heroOn: "#16261D",
  greenLine: "rgba(74,222,128,0.3)",
  /** Trilho do anel e das barras */
  track: "rgba(255,255,255,0.08)",
  goldTint: "rgba(253,186,116,0.12)",
  /** Trilho do interruptor desligado */
  control: "#2A2D35",
  /** Botão um tom mais escuro em cima de fundo colorido */
  inkGlass: "rgba(0,0,0,0.25)",
  /** Letra do selo neutro */
  chipText: "#E4E4E7",
  /** Hora da mensagem dentro do balão laranja */
  onColorSoft: "#FFE4D9",
  medalBronze: "#D08B5B",
  medalSilver: "#C9CDD6",
  medalGold: "#FDBA74",
  /** Dica amarela (vitrine da loja) */
  tipBg: "#3A3120",
  tipIcon: "#FBBF24",
  tipText: "#FDE68A",
};

/** Tema claro: mesma marca e as mesmas cores do app do cliente. */
const light: Palette = {
  statusBar: "dark",
  accent: colors.accent,
  /** Laranja mais escuro para letra pequena no fundo claro (o da marca fica fraco) */
  accentSoft: "#CC3B12",
  background: colors.background,
  surface: colors.surface,
  surface2: "#F1F1F4",
  line: "#E6E6EB",
  text: colors.text,
  muted: colors.muted,
  border: "#DCDCE2",
  green: "#15803D",
  greenText: "#16A34A",
  gold: "#B45309",
  danger: "#B42318",
  blue: "#2563EB",
  page: "#E4E4E9",
  map: "#E9EAEE",
  greenBg: "#E7F6EC",
  greenSoft: "#15803D",
  goldBg: "#FFF4DB",
  dangerBg: "#FEE2E2",
  heroOn: "#ECF8F0",
  greenLine: "rgba(22,163,74,0.35)",
  track: "rgba(0,0,0,0.07)",
  goldTint: "rgba(180,83,9,0.1)",
  control: "#C4C4CC",
  inkGlass: "rgba(0,0,0,0.07)",
  chipText: "#3F3F46",
  onColorSoft: "#FFE4D9",
  medalBronze: "#B8703F",
  medalSilver: "#8A909C",
  medalGold: "#D97706",
  tipBg: "#FEF3C7",
  tipIcon: "#B45309",
  tipText: "#78350F",
};

/**
 * Tema do app empresarial (entregador e loja). É escolhido uma vez, quando o app abre (escuro, claro ou
 * igual ao celular, no Perfil); trocar a opção reabre o app com as cores novas.
 */
export const theme = { title: `${BRAND_NAME} Empresarial`, dark: isDarkNow(), ...fixed, ...(isDarkNow() ? dark : light) };

/**
 * Peças do app: o mesmo conjunto de medidas do app do cliente (antes eram 27 cantos e 17 tamanhos de letra
 * escritos à mão). Tela nova usa só font, fonts e radius daqui, nada de número solto.
 * Na opção "Letra maior" do Perfil, todos os tamanhos crescem juntos.
 */
const scale = textScaleNow();
/** Tamanho de letra que cresce junto com a opção "Letra maior" do Perfil. */
export const fs = (n: number) => Math.round(n * scale);

export const font = {
  /** Selo, contador, legenda curta */
  xs: fs(12),
  /** Texto de apoio */
  sm: fs(13),
  /** Texto corrido */
  md: fs(14),
  /** Título de linha, botão, campo */
  base: fs(15),
  /** Título de seção */
  lg: fs(18),
  /** Título de cartão grande */
  xl: fs(20),
  /** Título da tela */
  x2: fs(24),
  /** Número em destaque (código, valor) */
  x3: fs(30),
  x4: fs(36),
  /** Número de tela cheia */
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
  /** Folha que sobe, cartão grande */
  xl: 24,
  /** Pílula e bolinha */
  pill: 999,
} as const;

/** Largura máxima do app: no computador ele aparece como um celular no meio da tela. */
export const APP_MAX_WIDTH = 460;
