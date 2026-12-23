import { BRAND_NAME } from "@app/shared";
import { colors } from "@app/ui";
import { isDarkNow } from "./lib/appearance";

type Palette = {
  accent: string; accentText: string; background: string; surface: string; text: string; muted: string; border: string;
  line: string; soft: string; tint: string; tintStrong: string; tintIcon: string; success: string;
  successSoft: string; dangerSoft: string; warnSoft: string; control: string; inverse: string; page: string;
  statusBar: "dark" | "light";
};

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
  statusBar: "light",
};

/**
 * Tema do app. É escolhido uma vez, quando o app abre (claro, escuro ou igual ao celular, no Perfil);
 * trocar a opção reabre o app com as cores novas.
 */
export const theme = { title: BRAND_NAME, dark: isDarkNow(), ...(isDarkNow() ? dark : light) };

/** No computador o app fica do tamanho de um celular grande, no meio da tela. */
export const APP_MAX_WIDTH = 480;
