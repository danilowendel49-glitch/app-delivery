/**
 * Tela de Segurança do painel da cidade: transforma o registro de auditoria em frases que qualquer um lê.
 */
import { formatBRL } from "./money";
import { formatBp } from "./percent";

export type CouponChange = { from: unknown; to: unknown };

const COUPON_TYPE: Record<string, string> = { valor: "valor em reais", percentual: "porcentagem", frete_gratis: "frete grátis" };
const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Valor de um campo do cupom do jeito que aparece no painel. `type` é o tipo do cupom (valor, percentual ou frete grátis). */
export function couponFieldText(field: string, value: unknown, type: string): string {
  if (value === null || value === undefined || value === "") {
    return field === "usage_limit" ? "sem limite" : field === "valid_from" || field === "valid_to" ? "sem data" : "vazio";
  }
  if (field === "value" && typeof value === "number") {
    return type === "percentual" ? formatBp(value) : type === "valor" ? formatBRL(value) : String(value);
  }
  if (field === "store_share_bp" && typeof value === "number") return formatBp(value);
  if (field === "active") return value ? "ligado" : "desligado";
  if (field === "type") return COUPON_TYPE[String(value)] ?? String(value);
  if ((field === "valid_from" || field === "valid_to") && typeof value === "string") return dateTime(value);
  return String(value);
}

const COUPON_FIELD: Record<string, string> = {
  code: "Código", title: "Título", type: "Tipo", value: "Desconto", usage_limit: "Limite de usos", active: "Cupom",
  valid_from: "Começa em", valid_to: "Vale até", store_share_bp: "Parte paga pela loja",
};

/** Uma frase por campo alterado: "Desconto: de R$ 5,00 para R$ 10,00". Campos internos ficam de fora. */
export function couponChangeLines(changes: Record<string, CouponChange> | null | undefined, type: string): string[] {
  if (!changes) return [];
  const lines: string[] = [];
  // quando o tipo muda, o valor antigo é lido com o tipo antigo
  const oldType = changes.type ? String(changes.type.from) : type;
  for (const field of Object.keys(COUPON_FIELD)) {
    const c = changes[field];
    if (!c) continue;
    lines.push(`${COUPON_FIELD[field]}: de ${couponFieldText(field, c.from, oldType)} para ${couponFieldText(field, c.to, type)}`);
  }
  if (changes.rules) lines.push("Regras de uso alteradas");
  if (changes.profile_id) lines.push("Cliente dono do cupom alterado");
  return lines;
}

export const COUPON_ACTION: Record<string, string> = { insert: "Criou", update: "Alterou", delete: "Apagou" };
export const PERSONAL_FIELD: Record<string, string> = { phone: "Telefone", cpf: "CPF", email: "E-mail" };
export const PHONE_CHANGE_METHOD: Record<string, string> = { codigo: "Pela própria pessoa, com código", central: "Pela central" };
