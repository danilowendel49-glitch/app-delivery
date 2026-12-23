let seq = 0;

/**
 * Nome único para um canal ao vivo do Supabase.
 * O Supabase devolve o mesmo canal quando o nome se repete, e um canal já ligado não aceita
 * novos avisos: a tela quebra (fica branca). Isso acontece quando a mesma parte aparece em duas
 * abas abertas ao mesmo tempo, ou quando a tela religa o canal antes do antigo ser desligado.
 */
export function realtimeTopic(base: string): string {
  seq += 1;
  return `${base}-${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
