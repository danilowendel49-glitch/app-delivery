/**
 * Endereço completo de uma foto. As fotos da demonstração são gravadas como caminho do site ("/demo/fotos/x.jpg"):
 * o navegador completa sozinho, mas o app instalado não, e a foto ficava em branco.
 * Endereços já completos (https:, file:, data:) voltam iguais.
 */
export function fullPhotoUrl(url: string, siteUrl: string): string {
  return url.startsWith("/") && !url.startsWith("//") ? siteUrl.replace(/\/+$/, "") + url : url;
}
