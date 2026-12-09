import { BRAND_NAME } from "@app/shared";
import { colors } from "@app/ui";

export const theme = {
  title: `${BRAND_NAME} Parceiro`,
  statusBar: "light" as const,
  accent: colors.accent,
  background: colors.partnerBackground,
  surface: "#22242A",
  text: colors.partnerText,
  muted: "#A9AAB2",
  border: "#3A3C44",
};
