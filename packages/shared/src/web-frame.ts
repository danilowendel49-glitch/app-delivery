/**
 * Versão web dos apps (demonstração e "instalar no celular"): esconde as barras de rolagem grossas
 * do navegador no computador. A rolagem continua funcionando com o dedo, a roda do mouse e o teclado.
 * No celular de verdade (Android/iOS nativo) não faz nada, porque não existe `document`.
 */
export const WEB_FRAME_CSS = [
  "html, body { overscroll-behavior: none; }",
  "* { scrollbar-width: none; -ms-overflow-style: none; }",
  "*::-webkit-scrollbar { display: none; width: 0; height: 0; }",
  // Campo de texto: sem o contorno quadrado do navegador por dentro da caixa arredondada (o campo mostra o foco na própria borda)
  "input:focus, textarea:focus { outline: none; }",
].join("\n");

export function installWebFrame(doc: Document | undefined = typeof document === "undefined" ? undefined : document): boolean {
  if (!doc || doc.getElementById("web-frame")) return false;
  const style = doc.createElement("style");
  style.id = "web-frame";
  style.textContent = WEB_FRAME_CSS;
  doc.head.appendChild(style);
  return true;
}
