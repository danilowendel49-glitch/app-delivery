import { router } from "expo-router";

/** Voltar que funciona sempre: quem abriu a tela por um link não tem tela anterior e ia ficar preso. */
export function goBack(fallback = "/") {
  if (router.canGoBack()) router.back();
  else router.replace(fallback as never);
}
