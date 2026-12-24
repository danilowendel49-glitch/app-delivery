import { Platform, useWindowDimensions } from "react-native";

/** A partir desta largura (no navegador) o app vira site: menu em cima, lojas lado a lado e sacola ao lado do cardápio. */
export const WIDE_MIN = 1100;
/** Largura máxima das telas largas (início, loja, busca, promoções). */
export const WIDE_PAGE = 1200;
/** Largura das telas de leitura e formulário (pedido, perfil, pagamento…) no computador. */
export const NARROW_PAGE = 720;

/** true no navegador do computador (tela larga). No celular e no app instalado é sempre false: o app fica igual. */
export function useWide() {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width >= WIDE_MIN;
}
