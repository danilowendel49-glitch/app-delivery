import { BRAND_NAME } from "@app/shared";
import { colors } from "@app/ui";

/** Tema escuro do app do parceiro (protótipos 2-app-entregador). */
export const theme = {
  title: `${BRAND_NAME} Empresarial`,
  statusBar: "light" as const,
  accent: colors.accent,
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
};

/** Largura máxima do app: no computador ele aparece como um celular no meio da tela. */
export const APP_MAX_WIDTH = 460;
