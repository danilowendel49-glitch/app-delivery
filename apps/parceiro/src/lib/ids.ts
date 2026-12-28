// Identificador novo (UUID v4) para gravar várias linhas ligadas de uma vez (categoria, produto, escolhas).
// Usa o gerador do aparelho quando existe; senão, um v4 comum. Colisão é desprezível para cadastro de cardápio.
export function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}
