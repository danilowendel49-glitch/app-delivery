import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listenLive, liveTopic, realtimeTopic } from "./realtime";

// Cliente falso do Supabase: guarda os canais abertos e deixa disparar avisos e mudanças de estado
function fakeClient() {
  const channels: { name: string; private: boolean; handler?: (m: { payload?: unknown }) => void; status?: (s: string) => void; removed: boolean }[] = [];
  let release: (() => void) | null = null;
  const client = {
    channels,
    slowRemove: false,
    finishRemove: () => release?.(),
    channel(name: string, opts: { config: { private: boolean } }) {
      const ch = { name, private: opts.config.private, removed: false } as (typeof channels)[number];
      channels.push(ch);
      const api = {
        on(_t: "broadcast", f: { event: string }, cb: (m: { payload?: unknown }) => void) { if (f.event === "mudou") ch.handler = cb; return api; },
        subscribe(cb?: (s: string) => void) { ch.status = cb; return api; },
        _ch: ch,
      };
      return api;
    },
    removeChannel(c: { _ch: (typeof channels)[number] }) {
      c._ch.removed = true;
      if (!client.slowRemove) return Promise.resolve("ok");
      return new Promise((r) => { release = () => r("ok"); });
    },
  };
  return client;
}

describe("realtimeTopic", () => {
  it("nunca repete o nome, mesmo com a mesma base", () => {
    const names = new Set(Array.from({ length: 200 }, () => realtimeTopic("pedidos-ativos-u1")));
    expect(names.size).toBe(200);
  });
  it("mantém a base no começo do nome", () => {
    expect(realtimeTopic("loja-42").startsWith("loja-42-")).toBe(true);
  });
});

describe("listenLive", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("usa nomes de canal fixos por cidade, loja, pedido, cliente e entregador", () => {
    expect(liveTopic.city("c1")).toBe("pedidos:cidade:c1");
    expect(liveTopic.store("s1")).toBe("pedidos:loja:s1");
    expect(liveTopic.order("o1")).toBe("pedidos:pedido:o1");
    expect(liveTopic.customer("u1")).toBe("pedidos:cliente:u1");
    expect(liveTopic.offers("p1")).toBe("ofertas:entregador:p1");
  });

  it("abre um canal privado só, mesmo com duas partes da tela ouvindo", () => {
    const c = fakeClient();
    const a = vi.fn(), b = vi.fn();
    const stopA = listenLive(c, "pedidos:loja:s1", a);
    const stopB = listenLive(c, "pedidos:loja:s1", b);
    expect(c.channels).toHaveLength(1);
    expect(c.channels[0]!.private).toBe(true);
    c.channels[0]!.handler?.({ payload: { ids: ["x"] } });
    expect(a).toHaveBeenCalledWith({ ids: ["x"] });
    expect(b).toHaveBeenCalledWith({ ids: ["x"] });
    stopA();
    vi.advanceTimersByTime(2000);
    expect(c.channels[0]!.removed).toBe(false);
    stopB();
    vi.advanceTimersByTime(2000);
    expect(c.channels[0]!.removed).toBe(true);
  });

  it("avisa se o canal ligou ou caiu", () => {
    const c = fakeClient();
    const status = vi.fn();
    listenLive(c, "pedidos:cidade:c1", () => {}, status);
    expect(status).toHaveBeenLastCalledWith("desligado");
    c.channels[0]!.status?.("SUBSCRIBED");
    expect(status).toHaveBeenLastCalledWith("ligado");
    c.channels[0]!.status?.("CHANNEL_ERROR");
    expect(status).toHaveBeenLastCalledWith("desligado");
  });

  it("tela que se monta de novo logo em seguida reaproveita o canal", () => {
    const c = fakeClient();
    const stop = listenLive(c, "pedidos:pedido:o1", () => {});
    stop();
    listenLive(c, "pedidos:pedido:o1", () => {});
    vi.advanceTimersByTime(5000);
    expect(c.channels).toHaveLength(1);
    expect(c.channels[0]!.removed).toBe(false);
  });

  it("espera o canal antigo fechar antes de abrir outro com o mesmo nome", async () => {
    const c = fakeClient();
    c.slowRemove = true;
    listenLive(c, "pedidos:pedido:o1", () => {})();
    vi.advanceTimersByTime(2000);
    expect(c.channels[0]!.removed).toBe(true);
    const fn = vi.fn();
    listenLive(c, "pedidos:pedido:o1", fn);
    expect(c.channels).toHaveLength(1);
    c.finishRemove();
    await vi.waitFor(() => expect(c.channels).toHaveLength(2));
    c.channels[1]!.handler?.({ payload: 1 });
    expect(fn).toHaveBeenCalledWith(1);
  });
});
