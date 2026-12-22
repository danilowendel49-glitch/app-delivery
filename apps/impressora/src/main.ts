// App da impressora da loja: fica aberto no computador do balcão e imprime cada pedido aceito.
// Busca a fila "print_jobs" a cada 5 s e também ouve o banco ao vivo; se a internet ou a
// impressora cair, tenta de novo sozinho na próxima volta (nada se perde).
import { buildReceipt, itemExtraLines, loginBlockedMessage, normalizePhoneBR, parseLoginGuard, wrongCodeMessage, type CodePage, type Database, type ItemSnapshotExtras, type ReceiptOrder } from "@app/shared";
import { createClient, type Session } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";

const sb = createClient<Database>(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
const app = document.querySelector<HTMLElement>("#app")!;

type Config = { storeId: string; storeName: string; target: string; width: 32 | 48; codePage: CodePage };
type LogLine = { at: string; text: string; ok: boolean };

const CONFIG_KEY = "impressora:config";
const loadConfig = (): Config | null => {
  try { return JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "null"); } catch { return null; }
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

async function renderSetup(error = "") {
  const { data: roles } = await sb.from("user_roles").select("store_id").in("role", ["loja_dono", "loja_funcionario"]).not("store_id", "is", null);
  const ids = (roles ?? []).map((r) => r.store_id!);
  const { data: stores } = ids.length ? await sb.from("stores").select("id, name").in("id", ids).order("name") : { data: [] };
  let printers: string[] = [];
  try { printers = await invoke<string[]>("list_printers"); } catch { /* fora do app (navegador) */ }
  const old = loadConfig();

  app.innerHTML = `
    <h1>Configurar impressora</h1>
    ${(stores ?? []).length === 0 ? `<p class="error">Este telefone não cuida de nenhuma loja.</p>` : ""}
    <form class="card" id="f">
      <label>Loja<select id="store">${(stores ?? []).map((s) => `<option value="${s.id}" ${old?.storeId === s.id ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <label>Impressora<select id="printer">
        ${printers.map((p) => `<option value="${esc(p)}" ${old?.target === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
        <option value="tcp" ${old?.target.startsWith("tcp://") || printers.length === 0 ? "selected" : ""}>Impressora de rede (IP)</option>
      </select></label>
      <label id="ipBox">IP da impressora de rede<input id="ip" placeholder="192.168.0.50" value="${esc(old?.target.startsWith("tcp://") ? old.target.slice(6) : "")}"></label>
      <div class="row">
        <label>Papel<select id="width"><option value="48" ${old?.width === 48 ? "selected" : ""}>80 mm</option><option value="32" ${old?.width === 32 ? "selected" : ""}>58 mm</option></select></label>
        <label>Acentos<select id="cp">
          <option value="cp850" ${old?.codePage === "cp850" ? "selected" : ""}>Padrão (CP850)</option>
          <option value="cp860" ${old?.codePage === "cp860" ? "selected" : ""}>Português (CP860)</option>
          <option value="ascii" ${old?.codePage === "ascii" ? "selected" : ""}>Sem acentos</option>
        </select></label>
      </div>
      ${error ? `<p class="error">${esc(error)}</p>` : ""}
      <button type="button" id="test">Imprimir teste</button>
      <button class="primary" ${(stores ?? []).length === 0 ? "disabled" : ""}>Salvar e começar</button>
    </form>
    <button id="out">Sair</button>`;

  const printerSel = app.querySelector<HTMLSelectElement>("#printer")!;
  const ipBox = app.querySelector<HTMLElement>("#ipBox")!;
  const syncIp = () => (ipBox.style.display = printerSel.value === "tcp" ? "" : "none");
  printerSel.onchange = syncIp;
  syncIp();

  const read = (): Config | string => {
    const storeSel = app.querySelector<HTMLSelectElement>("#store")!;
    const ip = app.querySelector<HTMLInputElement>("#ip")!.value.trim();
    if (printerSel.value === "tcp" && !ip) return "Informe o IP da impressora de rede";
    return {
      storeId: storeSel.value, storeName: storeSel.selectedOptions[0]?.text ?? "",
      target: printerSel.value === "tcp" ? `tcp://${ip}` : printerSel.value,
      width: Number(app.querySelector<HTMLSelectElement>("#width")!.value) as 32 | 48,
      codePage: app.querySelector<HTMLSelectElement>("#cp")!.value as CodePage,
    };
  };
  app.querySelector<HTMLButtonElement>("#test")!.onclick = async () => {
    const c = read();
    if (typeof c === "string") return renderSetup(c);
    try { await printTest(c); alertOk("Teste enviado. Saiu certinho, com acentos?"); } catch (e) { renderSetup(String(e)); }
  };
  app.querySelector<HTMLFormElement>("#f")!.onsubmit = (e) => {
    e.preventDefault();
    const c = read();
    if (typeof c === "string") return renderSetup(c);
    saveConfig(c);
    start(c);
  };
  app.querySelector<HTMLButtonElement>("#out")!.onclick = () => { saveConfig(null); void sb.auth.signOut(); };
}

function alertOk(text: string) {
  const p = document.createElement("p");
  p.className = "muted";
  p.textContent = text;
  app.querySelector("#f")?.append(p);
}

function renderRunning(c: Config) {
  app.innerHTML = `
    <h1>Impressora de pedidos</h1>
    <div class="card">
      <div class="status"><span class="dot ${lastError ? "off" : ""}"></span>${lastError ? "Problema para imprimir" : "Pronta: imprime sozinha ao aceitar"}</div>
      <div class="muted">${esc(c.storeName)} · ${esc(c.target.startsWith("tcp://") ? `rede ${c.target.slice(6)}` : c.target)} · ${c.width === 48 ? "80" : "58"} mm</div>
      ${lastError ? `<p class="error">${esc(lastError)}</p><p class="muted">Confira se a impressora está ligada e com papel. Vou tentar de novo sozinho.</p>` : ""}
      <div class="row"><button id="test">Imprimir teste</button><button id="cfg">Trocar impressora</button></div>
    </div>
    <div class="card">
      <strong>Últimas impressões</strong>
      <div class="log">${log.length ? log.map((l) => `<div><span>${esc(l.text)}</span><span class="${l.ok ? "muted" : "error"}">${l.at}</span></div>`).join("") : `<span class="muted">Nada impresso ainda.</span>`}</div>
    </div>
    <p class="muted">Deixe este programa aberto enquanto a loja estiver funcionando.</p>`;
  app.querySelector<HTMLButtonElement>("#test")!.onclick = () => printTest(c).then(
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
async function send(c: Config, bytes: Uint8Array) {
  await invoke("print_raw", { target: c.target, bytes: Array.from(bytes) });
}

function printTest(c: Config) {
  const now = new Date().toISOString();
  return send(c, buildReceipt({
    number: 0, storeName: c.storeName, createdAt: now, type: "entrega", paymentMethod: "pix_online",
    subtotalCents: 3490, deliveryFeeCents: 500, discountCents: 0, totalCents: 3990, changeForCents: null,
    notes: "Teste de impressão: ç ã õ é ê ó á", customerName: "Teste", customerPhone: null,
    address: { street: "Praça da Matriz", number: "10", neighborhood: "Centro" },
    items: [{ quantity: 1, name: "Combo clássico", totalCents: 3490, options: ["Suco natural"], notes: "sem cebola" }],
  }, { width: c.width, codePage: c.codePage }));
}

type JobOrder = {
  number: number; type: "entrega" | "retirada"; payment_method: ReceiptOrder["paymentMethod"]; created_at: string;
  subtotal_cents: number; delivery_fee_cents: number; discount_cents: number; total_cents: number; change_for_cents: number | null;
  notes: string | null; address_snapshot: ReceiptOrder["address"]; stores: { name: string } | null;
  order_items: { quantity: number; total_cents: number; product_snapshot: { name?: string; notes?: string | null } & ItemSnapshotExtras; options_snapshot: { name: string }[] }[];
};

async function receiptFor(orderId: string, reprint: boolean, c: Config) {
  const { data, error } = await sb.from("orders").select(`number, type, payment_method, created_at, subtotal_cents, delivery_fee_cents,
    discount_cents, total_cents, change_for_cents, notes, address_snapshot, stores(name),
    order_items(quantity, total_cents, product_snapshot, options_snapshot)`).eq("id", orderId).single();
  if (error || !data) throw new Error("Não achei o pedido");
  const o = data as unknown as JobOrder;
  const { data: cust } = await sb.rpc("order_customer", { order_id: orderId });
  const customer = (cust ?? {}) as { name?: string; phone?: string | null };
  return {
    number: o.number,
    bytes: buildReceipt({
      number: o.number, storeName: o.stores?.name ?? c.storeName, createdAt: o.created_at, type: o.type,
      paymentMethod: o.payment_method, subtotalCents: o.subtotal_cents, deliveryFeeCents: o.delivery_fee_cents,
      discountCents: o.discount_cents, totalCents: o.total_cents, changeForCents: o.change_for_cents, notes: o.notes,
      customerName: customer.name ?? "Cliente", customerPhone: customer.phone ?? null, address: o.address_snapshot, reprint,
      items: o.order_items.map((i) => ({
        quantity: i.quantity, name: i.product_snapshot?.name ?? "Item", totalCents: i.total_cents,
        options: [...(i.options_snapshot ?? []).map((x) => x.name), ...itemExtraLines(i.product_snapshot)], notes: i.product_snapshot?.notes ?? null,
      })),
    }, { width: c.width, codePage: c.codePage }),
  };
}

function start(c: Config) {
  stopWorker?.();
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      // Só o que entrou nas últimas 12 h (não imprime fila antiga ao instalar)
      const since = new Date(Date.now() - 12 * 3600_000).toISOString();
      const { data: jobs, error } = await sb.from("print_jobs").select("id, order_id, reason")
        .eq("store_id", c.storeId).is("printed_at", null).gte("created_at", since).order("created_at").limit(10);
      if (error) throw new Error("Sem conexão com o servidor");
      for (const job of jobs ?? []) {
        const r = await receiptFor(job.order_id, job.reason === "reimpressao", c);
        await send(c, r.bytes);
        await sb.from("print_jobs").update({ printed_at: new Date().toISOString(), printer: c.target }).eq("id", job.id);
        lastError = null;
        addLog(`Pedido #${r.number}${job.reason === "reimpressao" ? " (2ª via)" : ""}`, true, c);
      }
      if (lastError) { lastError = null; renderRunning(c); }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== lastError) { lastError = msg; renderRunning(c); }
    } finally {
      running = false;
    }
  };

  const channel = sb.channel(`impressora-${c.storeId}`)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "print_jobs", filter: `store_id=eq.${c.storeId}` }, () => void tick())
    .subscribe();
  const timer = setInterval(tick, 5000);
  stopWorker = () => { stopped = true; clearInterval(timer); void sb.removeChannel(channel); };
  renderRunning(c);
  void tick();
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
