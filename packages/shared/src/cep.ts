// Endereço por CEP (lote 9): o cliente digita o CEP e o app preenche rua e bairro.
// Consulta o ViaCEP e, se ele falhar, a BrasilAPI. Os dois são gratuitos e sem chave.

export type CepAddress = { cep: string; street: string; neighborhood: string; city: string; state: string };

/** Só os números do CEP, ou null se não tiver 8. */
export function cleanCep(raw: string): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  return d.length === 8 ? d : null;
}
/** "75275000" -> "75275-000" (vai formatando enquanto digita). */
export function formatCep(raw: string): string {
  const d = (raw ?? "").replace(/\D/g, "").slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

const norm = (s: string) => (s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\b(setor|bairro|jardim|jd|vila|vl|residencial|res|parque|pq)\b\.?/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

/** Acha o bairro da cidade que bate com o do CEP (sem acento, sem "Setor", "Jardim" etc.). */
export function matchNeighborhood<T extends { id: string; name: string }>(cepHood: string, hoods: readonly T[]): T | null {
  const n = norm(cepHood);
  if (!n) return null;
  return hoods.find((h) => norm(h.name) === n) ?? hoods.find((h) => { const m = norm(h.name); return m.length > 2 && (m.includes(n) || n.includes(m)); }) ?? null;
}
/** O CEP é da cidade escolhida no app? */
export const sameCity = (cepCity: string, appCity: string) => norm(cepCity) === norm(appCity);

/** Lê a resposta do ViaCEP ({ erro: true } quando não existe). */
export function parseViaCep(j: unknown): CepAddress | null {
  const o = j as Record<string, unknown> | null;
  if (!o || o.erro || typeof o.cep !== "string") return null;
  return { cep: String(o.cep).replace(/\D/g, ""), street: String(o.logradouro ?? ""), neighborhood: String(o.bairro ?? ""), city: String(o.localidade ?? ""), state: String(o.uf ?? "") };
}
/** Lê a resposta da BrasilAPI. */
export function parseBrasilApi(j: unknown): CepAddress | null {
  const o = j as Record<string, unknown> | null;
  if (!o || typeof o.cep !== "string" || !o.city) return null;
  return { cep: String(o.cep).replace(/\D/g, ""), street: String(o.street ?? ""), neighborhood: String(o.neighborhood ?? ""), city: String(o.city ?? ""), state: String(o.state ?? "") };
}

/** Busca o CEP (ViaCEP, depois BrasilAPI). null = CEP não encontrado; lança erro se os dois estiverem fora. */
export async function lookupCep(raw: string, fetcher: typeof fetch = fetch): Promise<CepAddress | null> {
  const cep = cleanCep(raw);
  if (!cep) return null;
  const tries: [string, (j: unknown) => CepAddress | null][] = [
    [`https://viacep.com.br/ws/${cep}/json/`, parseViaCep],
    [`https://brasilapi.com.br/api/cep/v1/${cep}`, parseBrasilApi],
  ];
  let reached = false;
  for (const [url, parse] of tries) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 6000);
      const r = await fetcher(url, { signal: ctrl.signal });
      clearTimeout(t);
      if (r.status === 404 || r.status === 400) { reached = true; continue; }
      if (!r.ok) continue;
      reached = true;
      const a = parse(await r.json());
      if (a) return a;
    } catch {
      // tenta o próximo
    }
  }
  if (!reached) throw new Error("Não deu para consultar o CEP agora");
  return null;
}
