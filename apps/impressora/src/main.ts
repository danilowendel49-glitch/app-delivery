// App da impressora da loja: fica aberto no computador do balcão e imprime cada pedido aceito.
// Busca a fila "print_jobs" a cada 5 s e também ouve o banco ao vivo; se a internet ou a
// impressora cair, tenta de novo sozinho na próxima volta (nada se perde).
import { buildJobTicket, buildReceipt, itemExtraLines, itemsForJob, loginBlockedMessage, normalizePhoneBR, parseLoginGuard, wrongCodeMessage, type CodePage, type Database, type ItemSnapshotExtras, type PrintJobInfo, type ReceiptOrder, type StationMode } from "@app/shared";
import { createClient, type Session } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";

const sb = createClient<Database>(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
const app = document.querySelector<HTMLElement>("#app")!;

// Uma loja pode ter várias impressoras cadastradas no painel (Caixa, Cozinha, Bar...).
// Este computador atende uma ou mais delas; cada uma ligada a uma impressora do Windows ou de rede.
// Loja sem impressoras cadastradas: uma vaga só (printerId null), como antes.
type Slot = { printerId: string | null; name: string; mode: StationMode; target: string; width: 32 | 48; codePage: CodePage };
type Config = { storeId: string; storeName: string; slots: Slot[] };
type Station = { id: string; name: string; mode: StationMode };
type LogLine = { at: string; text: string; ok: boolean };

const CONFIG_KEY = "impressora:config";
const loadConfig = (): Config | null => {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "null") as (Config & { target?: string; width?: 32 | 48; codePage?: CodePage }) | null;
    if (!c) return null;
    // Configuração antiga (uma impressora só)
    if (!c.slots && c.target) return { storeId: c.storeId, storeName: c.storeName, slots: [{ printerId: null, name: "Impressora", mode: "completa", target: c.target, width: c.width ?? 48, codePage: c.codePage ?? "cp850" }] };
    return c;
  } catch { return null; }
};
const saveConfig = (c: Config | null) => (c ? localStorage.setItem(CONFIG_KEY, JSON.stringify(c)) : localStorage.removeItem(CONFIG_KEY));

const hm = (d = new Date()) => d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let session: Session | null = null;
let log: LogLine[] = [];
let lastError: string | null = null;
let stopWorker: (() => void) | null = null;

// ---------------------------------------------------------------------------
// Telas
// ---------------------------------------------------------------------------
function renderLogin(step: "phone" | "code" = "phone", phone = "", error = "") {
  app.innerHTML = `
    <h1>Impressora de pedidos</h1>
    <p class="muted">Entre com o telefone de quem cuida da loja.</p>
    <form class="card" id="f">
      ${step === "phone"
        ? `<label>Telefone<input id="phone" inputmode="tel" placeholder="(62) 99999-1234" value="${esc(phone)}" autofocus></label>
           <button class="primary">Receber código</button>`
        : `<label>Código que chegou por SMS<input id="code" inputmode="numeric" maxlength="6" placeholder="000000" autofocus></label>
           <button class="primary">Entrar</button>`}
      ${error ? `<p class="error">${esc(error)}</p>` : ""}
    </form>`;
  app.querySelector<HTMLFormElement>("#f")!.onsubmit = async (e) => {
    e.preventDefault();
    if (step === "phone") {
      const raw = app.querySelector<HTMLInputElement>("#phone")!.value;
      const normalized = normalizePhoneBR(raw);
      if (!normalized) return renderLogin("phone", raw, "Telefone inválido");
      const guard = parseLoginGuard((await sb.rpc("login_status", { phone: normalized })).data);
      if (guard.locked) return renderLogin("phone", raw, loginBlockedMessage(guard));
      const { error: err } = await sb.auth.signInWithOtp({ phone: normalized });
      return err ? renderLogin("phone", raw, "Não deu para enviar o código. Tente de novo.") : renderLogin("code", normalized);
    }
    const token = app.querySelector<HTMLInputElement>("#code")!.value.trim();
    const { error: err } = await sb.auth.verifyOtp({ phone, token, type: "sms" });
    if (!err) return void sb.rpc("login_ok");
    // Só código recusado conta como erro. No terceiro, o banco bloqueia por 15 minutos.
    const refused = typeof err.status === "number" && err.status >= 400 && err.status < 500 && err.status !== 429;
    const guard = refused ? parseLoginGuard((await sb.rpc("login_failed", { phone })).data) : null;
    renderLogin(guard?.locked ? "phone" : "code", phone, guard ? wrongCodeMessage(guard) : "Sem conexão. Tente de novo.");
  };
}

async function loadStations(storeId: string): Promise<Station[]> {
  const { data } = await sb.from("store_printers").select("id, name, mode").eq("store_id", storeId).eq("active", true).order("position").order("created_at");
  return (data ?? []) as Station[];
}

const slotTarget = (t: string) => (t.startsWith("tcp://") ? `rede ${t.slice(6)}` : t);

async function renderSetup(error = "", pickedStore?: string) {
  const { data: roles } = await sb.from("user_roles").select("store_id").in("role", ["loja_dono", "loja_funcionario"]).not("store_id", "is", null);
  const ids = (roles ?? []).map((r) => r.store_id!);
  const { data: stores } = ids.length ? await sb.from("stores").select("id, name").in("id", ids).order("name") : { data: [] };
  let printers: string[] = [];
  try { printers = await invoke<string[]>("list_printers"); } catch { /* fora do app (navegador) */ }
  const old = loadConfig();
  const storeId = pickedStore ?? old?.storeId ?? stores?.[0]?.id ?? "";
  const stations = storeId ? await loadStations(storeId) : [];
  // Loja sem impressoras cadastradas: uma vaga "padrão"
  const rows: { printerId: string | null; name: string; mode: StationMode }[] = stations.length
    ? stations.map((s) => ({ printerId: s.id, name: s.name, mode: s.mode }))
    : [{ printerId: null, name: "Impressora", mode: "completa" }];
  const oldSlot = (id: string | null) => (old?.storeId === storeId ? old.slots.find((x) => x.printerId === id) : undefined);

  const block = (r: (typeof rows)[number], i: number) => {
    const o = oldSlot(r.printerId);
    const on = stations.length ? Boolean(o) : true;
    return `
    <fieldset class="card" data-i="${i}">
      ${stations.length
        ? `<label class="check"><input type="checkbox" class="use" ${on ? "checked" : ""}> <strong>${esc(r.name)}</strong> <span class="muted">${r.mode === "completa" ? "comanda completa" : "só o preparo"}</span></label>`
        : ""}
      <div class="opts" ${on ? "" : `style="display:none"`}>
        <label>Impressora<select class="printer">
          ${printers.map((p) => `<option value="${esc(p)}" ${o?.target === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
          <option value="tcp" ${o?.target.startsWith("tcp://") || printers.length === 0 ? "selected" : ""}>Impressora de rede (IP)</option>
        </select></label>
        <label class="ipBox">IP da impressora de rede<input class="ip" placeholder="192.168.0.50" value="${esc(o?.target.startsWith("tcp://") ? o.target.slice(6) : "")}"></label>
        <div class="row">
          <label>Papel<select class="width"><option value="48" ${o?.width !== 32 ? "selected" : ""}>80 mm</option><option value="32" ${o?.width === 32 ? "selected" : ""}>58 mm</option></select></label>
          <label>Acentos<select class="cp">
            <option value="cp850" ${o?.codePage === "cp850" ? "selected" : ""}>Padrão (CP850)</option>
            <option value="cp860" ${o?.codePage === "cp860" ? "selected" : ""}>Português (CP860)</option>
            <option value="ascii" ${o?.codePage === "ascii" ? "selected" : ""}>Sem acentos</option>
          </select></label>
        </div>
        <button type="button" class="test">Imprimir teste</button>
      </div>
    </fieldset>`;
  };

  app.innerHTML = `
    <h1>Configurar impressora</h1>
    ${(stores ?? []).length === 0 ? `<p class="error">Este telefone não cuida de nenhuma loja.</p>` : ""}
    <form id="f">
      <div class="card"><label>Loja<select id="store">${(stores ?? []).map((s) => `<option value="${s.id}" ${storeId === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      ${stations.length ? `<p class="muted">Esta loja tem ${stations.length} impressoras cadastradas no painel. Marque as que ficam ligadas neste computador.</p>` : ""}</div>
      ${rows.map(block).join("")}
      ${error ? `<p class="error">${esc(error)}</p>` : ""}
      <button class="primary" ${(stores ?? []).length === 0 ? "disabled" : ""}>Salvar e começar</button>
    </form>
    <button id="out">Sair</button>`;

  const storeSel = app.querySelector<HTMLSelectElement>("#store")!;
  storeSel.onchange = () => void renderSetup("", storeSel.value);
  const sets = [...app.querySelectorAll<HTMLElement>("fieldset[data-i]")];
  for (const fs of sets) {
    const sel = fs.querySelector<HTMLSelectElement>(".printer")!;
    const ipBox = fs.querySelector<HTMLElement>(".ipBox")!;
    const syncIp = () => (ipBox.style.display = sel.value === "tcp" ? "" : "none");
    sel.onchange = syncIp;
    syncIp();
    const use = fs.querySelector<HTMLInputElement>(".use");
    if (use) use.onchange = () => (fs.querySelector<HTMLElement>(".opts")!.style.display = use.checked ? "" : "none");
  }

  const readSlot = (fs: HTMLElement): Slot | string | null => {
    const r = rows[Number(fs.dataset.i)]!;
    const use = fs.querySelector<HTMLInputElement>(".use");
    if (use && !use.checked) return null;
    const sel = fs.querySelector<HTMLSelectElement>(".printer")!;
    const ip = fs.querySelector<HTMLInputElement>(".ip")!.value.trim();
    if (sel.value === "tcp" && !ip) return `Informe o IP da impressora de rede (${r.name})`;
    return {
      printerId: r.printerId, name: r.name, mode: r.mode,
      target: sel.value === "tcp" ? `tcp://${ip}` : sel.value,
      width: Number(fs.querySelector<HTMLSelectElement>(".width")!.value) as 32 | 48,
      codePage: fs.querySelector<HTMLSelectElement>(".cp")!.value as CodePage,
    };
  };
  const storeName = () => storeSel.selectedOptions[0]?.text ?? "";
  for (const fs of sets) {
    fs.querySelector<HTMLButtonElement>(".test")!.onclick = async () => {
      const slot = readSlot(fs);
      if (typeof slot === "string" || !slot) return renderSetup(slot ?? "", storeSel.value);
      try { await printTest(storeName(), slot); alertOk(fs, "Teste enviado. Saiu certinho, com acentos?"); } catch (e) { renderSetup(String(e), storeSel.value); }
    };
  }
  app.querySelector<HTMLFormElement>("#f")!.onsubmit = (e) => {
    e.preventDefault();
    const slots: Slot[] = [];
    for (const fs of sets) {
      const s2 = readSlot(fs);
      if (typeof s2 === "string") return renderSetup(s2, storeSel.value);
      if (s2) slots.push(s2);
    }
    if (slots.length === 0) return renderSetup("Marque pelo menos uma impressora para este computador.", storeSel.value);
    const c: Config = { storeId: storeSel.value, storeName: storeName(), slots };
    saveConfig(c);
    start(c);
  };
  app.querySelector<HTMLButtonElement>("#out")!.onclick = () => { saveConfig(null); void sb.auth.signOut(); };
}

function alertOk(where: HTMLElement, text: string) {
  const p = document.createElement("p");
  p.className = "muted";
  p.textContent = text;
  where.append(p);
}

let outdated = false; // a loja cadastrou impressoras depois que este computador foi configurado

function renderRunning(c: Config) {
  app.innerHTML = `
    <h1>Impressora de pedidos</h1>
    <div class="card">
      <div class="status"><span class="dot ${lastError || outdated ? "off" : ""}"></span>${lastError ? "Problema para imprimir" : outdated ? "Escolha as impressoras de novo" : "Pronta: imprime sozinha ao aceitar"}</div>
      <div class="muted">${esc(c.storeName)}</div>
      ${c.slots.map((s) => `<div class="muted">${c.slots.length > 1 || s.printerId ? `<strong>${esc(s.name)}</strong> · ` : ""}${esc(slotTarget(s.target))} · ${s.width === 48 ? "80" : "58"} mm</div>`).join("")}
      ${outdated ? `<p class="error">Esta loja agora tem várias impressoras cadastradas no painel. Toque em “Trocar impressora” e marque quais ficam neste computador.</p>` : ""}
      ${lastError ? `<p class="error">${esc(lastError)}</p><p class="muted">Confira se a impressora está ligada e com papel. Vou tentar de novo sozinho.</p>` : ""}
      <div class="row"><button id="test">Imprimir teste</button><button id="cfg">Trocar impressora</button></div>
    </div>
    <div class="card">
      <strong>Últimas impressões</strong>
      <div class="log">${log.length ? log.map((l) => `<div><span>${esc(l.text)}</span><span class="${l.ok ? "muted" : "error"}">${l.at}</span></div>`).join("") : `<span class="muted">Nada impresso ainda.</span>`}</div>
    </div>
    <p class="muted">Deixe este programa aberto enquanto a loja estiver funcionando.</p>`;
  app.querySelector<HTMLButtonElement>("#test")!.onclick = () => Promise.all(c.slots.map((s) => printTest(c.storeName, s))).then(
    () => addLog("Teste", true, c), (e) => { lastError = String(e); renderRunning(c); });
  app.querySelector<HTMLButtonElement>("#cfg")!.onclick = () => { stopWorker?.(); void renderSetup(); };
}

function addLog(text: string, ok: boolean, c: Config) {
  log = [{ at: hm(), text, ok }, ...log].slice(0, 12);
  renderRunning(c);
}

// ---------------------------------------------------------------------------
// Impressão
// ---------------------------------------------------------------------------
async function send(s: Slot, bytes: Uint8Array) {
  await invoke("print_raw", { target: s.target, bytes: Array.from(bytes) });
}

function printTest(storeName: string, s: Slot) {
  const now = new Date().toISOString();
  const order: ReceiptOrder = {
    number: 0, storeName, createdAt: now, type: "entrega", paymentMethod: "pix_online",
    subtotalCents: 3490, deliveryFeeCents: 500, discountCents: 0, totalCents: 3990, changeForCents: null,
    notes: "Teste de impressão: ç ã õ é ê ó á", customerName: "Teste", customerPhone: null,
    address: { street: "Praça da Matriz", number: "10", neighborhood: "Centro" },
    items: [{ quantity: 1, name: "Combo clássico", totalCents: 3490, options: ["Suco natural"], notes: "sem cebola" }],
  };
  const opts = { width: s.width, codePage: s.codePage };
  return send(s, s.printerId
    ? buildJobTicket(order, { reason: "aceito", itemIds: null, copies: 1, station: { name: s.name, mode: s.mode } }, opts)
    : buildReceipt(order, opts));
}

type JobOrder = {
  number: number; type: "entrega" | "retirada"; payment_method: ReceiptOrder["paymentMethod"]; created_at: string;
  subtotal_cents: number; delivery_fee_cents: number; discount_cents: number; total_cents: number; change_for_cents: number | null;
  notes: string | null; address_snapshot: ReceiptOrder["address"]; stores: { name: string } | null;
  order_items: { id: string; quantity: number; total_cents: number; product_snapshot: { name?: string; notes?: string | null } & ItemSnapshotExtras; options_snapshot: { name: string }[] }[];
};
type Job = { id: string; order_id: string; reason: PrintJobInfo["reason"]; printer_id: string | null; item_ids: string[] | null; copies: number; store_printers: Station | null };

async function ticketFor(job: Job, c: Config, s: Slot) {
  const { data, error } = await sb.from("orders").select(`number, type, payment_method, created_at, subtotal_cents, delivery_fee_cents,
    discount_cents, total_cents, change_for_cents, notes, address_snapshot, stores(name),
    order_items(id, quantity, total_cents, product_snapshot, options_snapshot)`).eq("id", job.order_id).single();
  if (error || !data) throw new Error("Não achei o pedido");
  const o = data as unknown as JobOrder;
  const { data: cust } = await sb.rpc("order_customer", { order_id: job.order_id });
  const customer = (cust ?? {}) as { name?: string; phone?: string | null };
  return {
    number: o.number,
    bytes: buildJobTicket({
      number: o.number, storeName: o.stores?.name ?? c.storeName, createdAt: o.created_at, type: o.type,
      paymentMethod: o.payment_method, subtotalCents: o.subtotal_cents, deliveryFeeCents: o.delivery_fee_cents,
      discountCents: o.discount_cents, totalCents: o.total_cents, changeForCents: o.change_for_cents, notes: o.notes,
      customerName: customer.name ?? "Cliente", customerPhone: customer.phone ?? null, address: o.address_snapshot,
      items: itemsForJob(o.order_items, job.item_ids).map((i) => ({
        quantity: i.quantity, name: i.product_snapshot?.name ?? "Item", totalCents: i.total_cents,
        options: [...(i.options_snapshot ?? []).map((x) => x.name), ...itemExtraLines(i.product_snapshot)], notes: i.product_snapshot?.notes ?? null,
      })),
    }, {
      reason: job.reason, itemIds: job.item_ids, copies: job.copies,
      station: job.store_printers ?? (s.printerId ? { name: s.name, mode: s.mode } : null),
    }, { width: s.width, codePage: s.codePage }),
  };
}

const jobLabel = (j: Job, n: number, s: Slot, many: boolean) =>
  `${many ? `${s.name}: ` : ""}Pedido #${n}${j.reason === "reimpressao" ? " (2ª via)" : j.reason === "cancelado" ? " CANCELADO" : ""}`;

function start(c: Config) {
  stopWorker?.();
  let running = false;
  let stopped = false;
  const stationIds = c.slots.map((s) => s.printerId).filter((x): x is string => Boolean(x));
  // A comanda completa também pega o pedido que nenhuma impressora de preparo pegou (não some)
  const takesLoose = c.slots.some((s) => s.printerId === null || s.mode === "completa");
  const looseSlot = c.slots.find((s) => s.printerId === null) ?? c.slots.find((s) => s.mode === "completa");
  const many = c.slots.length > 1;
  outdated = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      // Só o que entrou nas últimas 12 h (não imprime fila antiga ao instalar)
      const since = new Date(Date.now() - 12 * 3600_000).toISOString();
      let q = sb.from("print_jobs").select("id, order_id, reason, printer_id, item_ids, copies, store_printers(id, name, mode)")
        .eq("store_id", c.storeId).is("printed_at", null).gte("created_at", since);
      q = stationIds.length && takesLoose ? q.or(`printer_id.is.null,printer_id.in.(${stationIds.join(",")})`)
        : stationIds.length ? q.in("printer_id", stationIds) : q.is("printer_id", null);
      const { data: jobs, error } = await q.order("created_at").limit(10);
      if (error) throw new Error("Sem conexão com o servidor");
      for (const job of (jobs ?? []) as unknown as Job[]) {
        const slot = job.printer_id ? c.slots.find((s) => s.printerId === job.printer_id) : looseSlot;
        if (!slot) continue;
        const r = await ticketFor(job, c, slot);
        await send(slot, r.bytes);
        await sb.from("print_jobs").update({ printed_at: new Date().toISOString(), printer: slot.target }).eq("id", job.id);
        lastError = null;
        addLog(jobLabel(job, r.number, slot, many), true, c);
      }
      if (lastError) { lastError = null; renderRunning(c); }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastError) { lastError = msg; renderRunning(c); }
    } finally {
      running = false;
    }
  };

  // Avisa o painel que as impressoras deste computador estão ligadas; confere se a loja mudou as impressoras
  const beat = async () => {
    if (stationIds.length) await sb.rpc("printer_heartbeat", { printer_ids: stationIds });
    else {
      const now = (await loadStations(c.storeId)).length > 0;
      if (now !== outdated) { outdated = now; renderRunning(c); }
    }
  };

  const channel = sb.channel(`impressora-${c.storeId}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "print_jobs", filter: `store_id=eq.${c.storeId}` }, () => void tick())
    .subscribe();
  const timer = setInterval(tick, 5000);
  const beatTimer = setInterval(() => void beat(), 60_000);
  stopWorker = () => { stopped = true; clearInterval(timer); clearInterval(beatTimer); void sb.removeChannel(channel); };
  renderRunning(c);
  void tick();
  void beat();
}

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------
sb.auth.onAuthStateChange((_event, s) => {
  const changed = (s?.user.id ?? null) !== (session?.user.id ?? null);
  session = s;
  if (!changed) return;
  stopWorker?.();
  if (!s) return renderLogin();
  const c = loadConfig();
  if (c) start(c); else void renderSetup();
});
void sb.auth.getSession().then(({ data }) => { if (!data.session) renderLogin(); });
