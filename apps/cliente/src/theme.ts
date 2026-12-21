import { BRAND_NAME } from "@app/shared";
import { colors } from "@app/ui";

export const theme = {
  title: BRAND_NAME,
  statusBar: "dark" as const,
  accent: colors.accent,
  background: colors.background,
  surface: colors.surface,
  text: colors.text,
  muted: colors.muted,
  border: "#E3E3E8",
  /** Fundo em volta do app quando aberto no computador */
  page: "#E4E4E9",
};

/** No computador o app fica do tamanho de um celular grande, no meio da tela. */
export const APP_MAX_WIDTH = 480;
