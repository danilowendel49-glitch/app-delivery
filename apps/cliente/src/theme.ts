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
};
