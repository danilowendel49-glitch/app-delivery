// Cadastro de produtos com inteligência artificial: lê foto, PDF, texto ou link do cardápio e devolve
// um rascunho para a loja revisar. Esta função NÃO grava produto nenhum: quem grava é o painel, depois
// que a loja confere, com as permissões normais do cardápio.
// A chave da IA é da operação (ANTHROPIC_API_KEY no cofre). Cada leitura fica em menu_imports e conta
// no limite diário da loja (MENU_AI_DAILY_LIMIT, padrão 20).
import { cors, db, getUser, json } from "../_shared/asaas.ts";
import {
  describeProducts, type DescribeItem, fetchMenuPage, hasMenuAi, MAX_DESCRIBE, MAX_TEXT_CHARS, MenuAiError, menuAiSimulated, type MenuSource,
  readMenu, SAMPLE_MENU, sampleDescriptions,
} from "../_shared/menu-ai.ts";

const DAILY_LIMIT = Math.max(1, Number(Deno.env.get("MENU_AI_DAILY_LIMIT") ?? 20) || 20);
const MAX_FILES = 8;
const MAX_FILES_BASE64 = 24_000_000; // cerca de 18 MB de arquivos
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

type Role = { role: string; store_id: string | null; city_id: string | null };
type Store = { id: string; name: string; city_id: string };

/** Quem pode cadastrar o cardápio desta loja: a equipe dela, a equipe da cidade dela ou a rede. */
const canManage = (roles: Role[], store: Store) =>
  roles.some((r) =>
    r.role === "rede_admin" ||
    ((r.role === "loja_dono" || r.role === "loja_funcionario") && r.store_id === store.id) ||
    ((r.role === "cidade_admin" || r.role === "cidade_operador") && r.city_id === store.city_id));

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Limite diário por loja (leitura de cardápio e descrições contam juntas). Devolve quantas já foram usadas. */
async function usedToday(storeId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  return (await db.select<{ id: string }>("menu_imports", `store_id=eq.${storeId}&created_at=gte.${since}&select=id`)).length;
}

async function describe(body: Record<string, unknown>, store: Store, userId: string) {
  const raw = Array.isArray(body.products) ? body.products as unknown[] : [];
  if (!raw.length) return json({ error: "Escolha os produtos" }, 400);
  if (raw.length > MAX_DESCRIBE) return json({ error: `Escolha no máximo ${MAX_DESCRIBE} produtos por vez` }, 400);
  const items: DescribeItem[] = [];
  for (const r of raw) {
    const o = (r ?? {}) as Record<string, unknown>;
    if (typeof o.id !== "string" || !UUID.test(o.id)) return json({ error: "Produto inválido" }, 400);
    const name = str(o.name, 120);
    if (!name) return json({ error: "Produto sem nome" }, 400);
    items.push({ id: o.id, name, category: str(o.category, 60), choices: str(o.choices, 200) });
  }
  // Só produtos desta loja
  const own = await db.select<{ id: string }>("products", `store_id=eq.${store.id}&id=in.(${items.map((i) => i.id).join(",")})&select=id`);
  if (own.length !== items.length) return json({ error: "Algum produto não é desta loja" }, 403);

  const used = await usedToday(store.id);
  if (used >= DAILY_LIMIT) return json({ error: `Esta loja já usou a inteligência artificial ${DAILY_LIMIT} vezes nas últimas 24 horas. Tente amanhã.` }, 429);
  const simulated = !hasMenuAi();
  if (simulated && !menuAiSimulated()) return json({ error: "A inteligência artificial ainda não foi ligada. Fale com a central." }, 503);

  const result = simulated
    ? { descriptions: sampleDescriptions(items), model: "simulado", input_tokens: 0, output_tokens: 0 }
    : await describeProducts(items, store.name);
  await db.insert("menu_imports", {
    city_id: store.city_id, store_id: store.id, created_by: userId, sources: 0,
    products_read: result.descriptions.length, model: result.model, input_tokens: result.input_tokens, output_tokens: result.output_tokens, simulated,
  });
  return json({ descriptions: result.descriptions, simulated, remaining_today: DAILY_LIMIT - used - 1 });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const storeId = body?.store_id;
    if (typeof storeId !== "string" || !UUID.test(storeId)) return json({ error: "Loja não informada" }, 400);

    const user = await getUser(req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "");
    if (!user) return json({ error: "Faça login primeiro" }, 401);
    const store = await db.one<Store>("stores", `id=eq.${storeId}&select=id,name,city_id`);
    const roles = await db.select<Role>("user_roles", `profile_id=eq.${user.id}&select=role,store_id,city_id`);
    if (!store || !canManage(roles, store)) return json({ error: "Você não cuida do cardápio desta loja" }, 403);

    // ---- "Turbinar": descrições para produtos que já existem nesta loja ----
    if (body?.mode === "descricoes") return await describe(body, store, user.id);

    // ---- O que foi enviado ----
    const sources: MenuSource[] = [];
    const files = Array.isArray(body?.files) ? body!.files as unknown[] : [];
    if (files.length > MAX_FILES) return json({ error: `Envie no máximo ${MAX_FILES} arquivos por vez` }, 400);
    let size = 0;
    for (const f of files) {
      const file = (f ?? {}) as Record<string, unknown>;
      const type = file.media_type, data = file.data;
      if (typeof type !== "string" || typeof data !== "string" || !data || !BASE64.test(data)) return json({ error: "Arquivo inválido" }, 400);
      size += data.length;
      if (type === "application/pdf") sources.push({ kind: "pdf", data });
      else if (IMAGE_TYPES.includes(type)) sources.push({ kind: "image", media_type: type, data });
      else return json({ error: "Envie fotos (JPG, PNG) ou PDF" }, 400);
    }
    if (size > MAX_FILES_BASE64) return json({ error: "Os arquivos são grandes demais. Envie menos páginas por vez." }, 413);

    const pasted = typeof body?.text === "string" ? body.text.trim() : "";
    if (pasted.length > MAX_TEXT_CHARS) return json({ error: "O texto é grande demais. Envie uma parte por vez." }, 413);
    if (pasted) sources.push({ kind: "text", label: "texto colado pela loja", text: pasted });

    const link = typeof body?.link === "string" ? body.link.trim() : "";
    if (!sources.length && !link) return json({ error: "Envie uma foto, um PDF, o texto ou o link do cardápio" }, 400);

    // ---- Limite por loja (a chave é da operação) ----
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const used = await db.select<{ id: string }>("menu_imports", `store_id=eq.${store.id}&created_at=gte.${since}&select=id`);
    if (used.length >= DAILY_LIMIT) {
      return json({ error: `Esta loja já fez ${DAILY_LIMIT} leituras nas últimas 24 horas. Tente amanhã ou fale com a central.` }, 429);
    }

    const simulated = !hasMenuAi();
    if (simulated && !menuAiSimulated()) return json({ error: "A leitura por inteligência artificial ainda não foi ligada. Fale com a central." }, 503);

    if (link && !simulated) {
      const page = await fetchMenuPage(link);
      if (page.length > MAX_TEXT_CHARS) return json({ error: "A página do link é grande demais. Copie e cole o texto do cardápio." }, 413);
      sources.push({ kind: "text", label: "página do link enviado pela loja", text: page });
    }

    const result = simulated
      ? { menu: SAMPLE_MENU, model: "simulado", input_tokens: 0, output_tokens: 0 }
      : await readMenu(sources, store.name);

    const categories = (result.menu as { categorias?: { produtos?: unknown[] }[] })?.categorias;
    const count = Array.isArray(categories) ? categories.reduce((n, c) => n + (Array.isArray(c?.produtos) ? c.produtos.length : 0), 0) : 0;
    await db.insert("menu_imports", {
      city_id: store.city_id, store_id: store.id, created_by: user.id, sources: sources.length + (simulated && link ? 1 : 0),
      products_read: count, model: result.model, input_tokens: result.input_tokens, output_tokens: result.output_tokens, simulated,
    });

    return json({ menu: result.menu, simulated, remaining_today: DAILY_LIMIT - used.length - 1 });
  } catch (e) {
    if (e instanceof MenuAiError) return json({ error: e.message }, e.status);
    console.error("importar-cardapio:", e instanceof Error ? e.message : e);
    return json({ error: "Não foi possível ler o cardápio agora. Tente de novo." }, 500);
  }
});
