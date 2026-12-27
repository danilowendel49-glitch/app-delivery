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

/**
 * Canais de aviso "mudou" que o próprio banco manda quando um pedido ou uma oferta muda
 * (migração 20261227200000_telas_ao_vivo_leves). O aviso só traz ids e situação; a tela recarrega
 * pelas consultas de sempre. A permissão do canal é conferida pelo banco quando a tela entra nele.
 */
export const liveTopic = {
  city: (cityId: string) => `pedidos:cidade:${cityId}`,
  store: (storeId: string) => `pedidos:loja:${storeId}`,
  order: (orderId: string) => `pedidos:pedido:${orderId}`,
  customer: (profileId: string) => `pedidos:cliente:${profileId}`,
  offers: (partnerId: string) => `ofertas:entregador:${partnerId}`,
};

type LiveChannelLike = {
  on(type: "broadcast", filter: { event: string }, callback: (message: { payload?: unknown }) => void): LiveChannelLike;
  subscribe(callback?: (status: string, err?: Error) => void): unknown;
};
type LiveClientLike = {
  channel(name: string, opts: { config: { private: boolean } }): unknown;
  removeChannel(channel: never): unknown;
};
export type LiveStatus = "ligado" | "desligado";
type Entry = {
  channel: LiveChannelLike | null; listeners: Set<(payload: unknown) => void>; status: Set<(s: LiveStatus) => void>;
  current: LiveStatus; leaveTimer: ReturnType<typeof setTimeout> | null;
};
type Registry = { entries: Map<string, Entry>; closing: Map<string, Promise<unknown>> };
const registry = new WeakMap<object, Registry>();

/**
 * Ouve um canal de aviso. Várias partes da mesma tela podem ouvir o mesmo canal: o canal é um só
 * (o Supabase devolve o mesmo canal quando o nome se repete) e só desliga um pouco depois que a última
 * parte sai, para a tela que se monta de novo na hora reaproveitar o mesmo canal.
 * `onStatus` diz se o aviso ao vivo está ligado; desligado, a tela deve conferir mais vezes.
 * Devolve a função que para de ouvir.
 */
export function listenLive(client: LiveClientLike, topic: string, onChange: (payload: unknown) => void, onStatus?: (s: LiveStatus) => void): () => void {
  let reg = registry.get(client);
  if (!reg) { reg = { entries: new Map(), closing: new Map() }; registry.set(client, reg); }
  const r = reg;
  let entry = r.entries.get(topic);
  if (!entry) {
    const created: Entry = { channel: null, listeners: new Set(), status: new Set(), current: "desligado", leaveTimer: null };
    const open = () => {
      // A tela já saiu antes do canal antigo terminar de fechar
      if (r.entries.get(topic) !== created) return;
      const channel = client.channel(topic, { config: { private: true } }) as LiveChannelLike;
      created.channel = channel;
      channel.on("broadcast", { event: "mudou" }, (m) => created.listeners.forEach((fn) => fn(m.payload)));
      channel.subscribe((s) => {
        created.current = s === "SUBSCRIBED" ? "ligado" : "desligado";
        created.status.forEach((fn) => fn(created.current));
      });
    };
    r.entries.set(topic, created);
    const pending = r.closing.get(topic);
    if (pending) void pending.then(open, open); else open();
    entry = created;
  }
  const e = entry;
  if (e.leaveTimer) { clearTimeout(e.leaveTimer); e.leaveTimer = null; }
  e.listeners.add(onChange);
  if (onStatus) { e.status.add(onStatus); onStatus(e.current); }
  return () => {
    e.listeners.delete(onChange);
    if (onStatus) e.status.delete(onStatus);
    if (e.listeners.size > 0 || e.leaveTimer) return;
    e.leaveTimer = setTimeout(() => {
      e.leaveTimer = null;
      if (e.listeners.size > 0 || r.entries.get(topic) !== e) return;
      r.entries.delete(topic);
      if (!e.channel) return;
      const done = Promise.resolve(client.removeChannel(e.channel as never)).catch(() => undefined)
        .finally(() => { if (r.closing.get(topic) === done) r.closing.delete(topic); });
      r.closing.set(topic, done);
    }, 1500);
  };
}
