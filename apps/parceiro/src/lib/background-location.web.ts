// No navegador não existe envio em segundo plano: o app manda a posição só com a aba aberta.
export async function startBackgroundPings(): Promise<boolean> {
  return false;
}

export async function stopBackgroundPings(): Promise<void> {}
