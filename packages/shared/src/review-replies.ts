// Respostas prontas para as avaliações da loja (briefing, seção 7, item 8).
// A loja escolhe uma, ajusta o texto se quiser e envia. Nenhuma resposta promete desconto ou dinheiro:
// compensação é decisão da loja, escrita por ela.

/** Nota baixa: 1 ou 2 estrelas. Aparece em vermelho e com alerta até a loja responder. */
export const LOW_RATING_MAX = 2;
export const isLowRating = (rating: number | null | undefined) => rating != null && rating <= LOW_RATING_MAX;

const LOW = [
  "Sentimos muito pela experiência. Vamos conferir o que aconteceu com o seu pedido para não se repetir.",
  "Obrigado por avisar. Já conversamos com a equipe da cozinha sobre o seu pedido. Esperamos uma nova chance.",
  "Pedimos desculpas pelo atraso. Estamos ajustando o preparo para os próximos pedidos chegarem no tempo certo.",
];
const MID = [
  "Obrigado pela avaliação! Queremos melhorar: conte pelo chat do app o que faltou para ser nota 5.",
  "Valeu pelo retorno! Vamos caprichar ainda mais no próximo pedido.",
];
const HIGH = [
  "Muito obrigado! Ficamos felizes que você gostou. Volte sempre!",
  "Que bom que chegou tudo certinho! Obrigado pela preferência.",
];

/** Sugestões de resposta conforme a nota (1 a 5). Sem nota, as neutras. */
export function suggestedReplies(rating: number | null | undefined): string[] {
  if (rating == null) return MID;
  if (isLowRating(rating)) return LOW;
  return rating >= 4 ? HIGH : MID;
}
