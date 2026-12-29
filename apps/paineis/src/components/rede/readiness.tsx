"use client";

import { plural } from "@app/shared";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { Ico } from "@/components/viz";

type City = {
  id: string; name: string; status: string; gateway: string | null; stores_active: number; stores_no_pix: number; stores_no_hours: number;
  stores_no_products: number; test_stores: number; neighborhoods: number; partners_approved: number; staff: number; orders_30d: number; min_stores?: number; min_partners?: number;
};
type Keys = {
  asaas_key: boolean; asaas_webhook: boolean; asaas_production: boolean; mercadopago_key: boolean; mercadopago_webhook: boolean;
  whatsapp: boolean; whatsapp_template?: boolean; push: boolean; live_activity?: boolean; email?: boolean; menu_ai: boolean; cron_secret: boolean;
  simulated_payment: boolean; simulated_messages: boolean; simulated_ai: boolean;
  /** O que só o banco sabe. Vem vazio se a conferência do banco ainda não foi publicada. */
  server?: { vault_project_url: boolean; vault_cron_secret: boolean; jobs_failing: string[]; phones_cliente: number; phones_parceiro: number; push_failed_24h: number } | null;
};
type Line = { ok: boolean; text: string; must?: boolean };

const GATEWAY: Record<string, string> = { asaas: "Asaas", mercado_pago: "Mercado Pago" };
const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

function keyLines(k: Keys, gateways: Set<string>): Line[] {
  const lines: Line[] = [
    { ok: !k.simulated_payment, must: true, text: k.simulated_payment ? "O pagamento simulado está LIGADO: nenhum Pix ou cartão é cobrado de verdade" : "Pagamento simulado desligado" },
    { ok: !k.simulated_messages, must: true, text: k.simulated_messages ? "As mensagens estão simuladas: WhatsApp e avisos não saem de verdade" : "Mensagens simuladas desligadas" },
    { ok: !k.simulated_ai, text: k.simulated_ai ? "A leitura de cardápio por IA está simulada" : "IA simulada desligada" },
    { ok: k.cron_secret, must: true, text: k.cron_secret ? "Senha das rotinas automáticas no cofre" : "Falta a senha das rotinas automáticas (CRON_SECRET) no cofre" },
    { ok: k.whatsapp, must: true, text: k.whatsapp ? "Chave do WhatsApp e modelo de mensagem no cofre"
      : k.whatsapp_template === false ? "Falta o WhatsApp no cofre: a chave, o número ou o modelo de mensagem aprovado pela Meta (sem o modelo, nada é enviado)"
      : "Falta a chave do WhatsApp no cofre (código de login e avisos)" },
    { ok: k.push, text: k.push ? "Chave das notificações do celular no cofre" : "Falta a chave das notificações do celular (Expo)" },
    { ok: !!k.live_activity, text: k.live_activity ? "Chave da Apple para o pedido na ilha dinâmica do iPhone no cofre" : "Falta a chave da Apple para o pedido na ilha dinâmica do iPhone (APNs)" },
    { ok: Boolean(k.email), text: k.email ? "Chave do envio de e-mail no cofre" : "Falta a chave do envio de e-mail (campanhas por e-mail ficam simuladas)" },
    { ok: k.menu_ai, text: k.menu_ai ? "Chave da IA do cardápio no cofre" : "Falta a chave da IA do cardápio (Cadastrar com IA)" },
  ];
  const sv = k.server;
  if (sv) {
    const vault = sv.vault_project_url && sv.vault_cron_secret;
    lines.push({ ok: vault, must: true, text: vault ? "Tarefas automáticas ligadas no banco (mensagens, estornos e Pix vencido)"
      : "As tarefas automáticas estão paradas: faltam o endereço do projeto e a senha no cofre do banco. Mensagens, estornos e Pix vencido não rodam" });
    lines.push({ ok: sv.jobs_failing.length === 0, must: true, text: sv.jobs_failing.length === 0 ? "Nenhuma tarefa automática com erro"
      : `Tarefa automática com erro na última vez que rodou: ${sv.jobs_failing.join(", ")}` });
    lines.push({ ok: sv.phones_parceiro > 0, text: sv.phones_parceiro > 0 ? `${plural(sv.phones_parceiro, "celular de loja ou entregador recebe", "celulares de lojas e entregadores recebem")} aviso de pedido`
      : "Nenhum celular de loja ou entregador registrado para aviso de pedido (o app instalado ainda não foi aberto por ninguém)" });
    lines.push({ ok: sv.phones_cliente > 0, text: sv.phones_cliente > 0 ? `${plural(sv.phones_cliente, "celular de cliente recebe", "celulares de clientes recebem")} aviso do pedido`
      : "Nenhum celular de cliente registrado para aviso do pedido" });
    lines.push({ ok: sv.push_failed_24h === 0, text: sv.push_failed_24h === 0 ? "Nenhum aviso de pedido falhou nas últimas 24 horas"
      : `${plural(sv.push_failed_24h, "aviso de pedido falhou", "avisos de pedido falharam")} nas últimas 24 horas` });
  } else {
    lines.push({ ok: false, must: true, text: "Não deu para conferir as tarefas automáticas do banco. Publique as funções do servidor e abra esta tela de novo" });
  }
  if (gateways.has("asaas")) {
    lines.push({ ok: k.asaas_key && k.asaas_webhook, must: true, text: k.asaas_key && k.asaas_webhook ? "Chave e aviso do Asaas no cofre" : "Falta a chave ou o aviso (webhook) do Asaas no cofre" });
    lines.push({ ok: k.asaas_production, must: true, text: k.asaas_production ? "Asaas apontando para a conta de verdade" : "O Asaas ainda aponta para o ambiente de testes (sandbox)" });
  }
  if (gateways.has("mercado_pago")) {
    lines.push({ ok: k.mercadopago_key && k.mercadopago_webhook, must: true, text: k.mercadopago_key && k.mercadopago_webhook ? "Chave e aviso do Mercado Pago no cofre" : "Falta a chave ou o aviso (webhook) do Mercado Pago no cofre" });
  }
  return lines;
}

function cityLines(c: City): Line[] {
  return [
    { ok: c.stores_active > 0, must: true, text: c.stores_active > 0 ? plural(c.stores_active, "loja ativa", "lojas ativas") : "Nenhuma loja ativa" },
    { ok: c.test_stores === 0, must: true, text: c.test_stores === 0 ? "Sem lojas de teste" : `${plural(c.test_stores, "loja de teste ainda cadastrada", "lojas de teste ainda cadastradas")}: apague antes de abrir` },
    { ok: c.stores_no_products === 0, must: true, text: c.stores_no_products === 0 ? "Toda loja ativa tem cardápio" : `${plural(c.stores_no_products, "loja ativa", "lojas ativas")} sem produto no cardápio` },
    { ok: c.stores_no_hours === 0, must: true, text: c.stores_no_hours === 0 ? "Toda loja ativa tem horário" : `${plural(c.stores_no_hours, "loja ativa", "lojas ativas")} sem horário de funcionamento` },
    { ok: c.stores_no_pix === 0, text: c.stores_no_pix === 0 ? "Toda loja ativa tem chave Pix para o repasse" : `${plural(c.stores_no_pix, "loja ativa", "lojas ativas")} sem chave Pix para o repasse` },
    { ok: c.neighborhoods > 0, must: true, text: c.neighborhoods > 0 ? `${plural(c.neighborhoods, "bairro", "bairros")} com taxa de entrega` : "Nenhum bairro cadastrado" },
    { ok: c.partners_approved > 0, must: true, text: c.partners_approved > 0 ? plural(c.partners_approved, "entregador aprovado", "entregadores aprovados") : "Nenhum entregador aprovado" },
    // O mínimo combinado na ficha da cidade (não impede de abrir, mas avisa)
    ...((c.min_stores ?? 0) > c.stores_active && c.stores_active > 0 ? [{ ok: false, text: `Menos lojas que o mínimo da ficha (${c.stores_active} de ${c.min_stores})` }] : []),
    ...((c.min_partners ?? 0) > c.partners_approved && c.partners_approved > 0 ? [{ ok: false, text: `Menos entregadores que o mínimo da ficha (${c.partners_approved} de ${c.min_partners})` }] : []),
    { ok: c.staff > 0, must: true, text: c.staff > 0 ? `${plural(c.staff, "pessoa", "pessoas")} na central da cidade` : "Ninguém cadastrado na central da cidade" },
  ];
}

const mark = (l: Line) => <Ico name={l.ok ? "pronto" : l.must ? "fechar" : "alerta"} size={16} />;
const toneClass = (l: Line) => (l.ok ? "t-ok" : l.must ? "t-bad" : "t-warn");

function List({ lines }: { lines: Line[] }) {
  return (
    <ul className="check-list">
      {lines.map((l) => (
        <li key={l.text}>
          <strong aria-hidden className={toneClass(l)}>{mark(l)}</strong>
          <span><span className="sr-only">{l.ok ? "Certo: " : l.must ? "Falta: " : "Atenção: "}</span>{l.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** Conferência antes de abrir para clientes de verdade: chaves, simulações e o cadastro de cada cidade. */
export function Readiness() {
  const [cities, setCities] = useState<City[] | null>(null);
  const [keys, setKeys] = useState<Keys | null | "erro">(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const db = getSupabase();
    db.rpc("network_readiness").then(({ data, error: e }) => {
      if (!active) return;
      if (e) setError(e.message); else setCities((data ?? []) as unknown as City[]);
    });
    db.functions.invoke("pronto-para-ligar", { body: {} }).then(({ data, error: e }) => {
      if (active) setKeys(e || !data || (data as { error?: string }).error ? "erro" : (data as Keys));
    });
    return () => { active = false; };
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!cities) return <p className="muted">Conferindo…</p>;
  const gateways = new Set(cities.map((c) => c.gateway ?? "asaas"));
  const kl = keys && keys !== "erro" ? keyLines(keys, gateways) : [];
  const blocking = (ls: Line[]) => ls.filter((l) => !l.ok && l.must).length;

  return (
    <div className="d-grid gap-12">
      <p className="muted m-0">Confira esta lista antes de abrir uma cidade para clientes de verdade. O que está com o X vermelho precisa ser resolvido; o que está com o triângulo amarelo é recomendado.</p>
      <section className="card" aria-label="Chaves e simulações">
        <h2 className="mt-0">Chaves e simulações</h2>
        {DEMO ? <p className="t-bad fw-bold"><Ico name="fechar" size={16} className="ico-inline" /> Este painel está no modo demonstração (entrada com código fixo). O endereço de produção não pode usar este modo.</p> : null}
        {keys === null ? <p className="muted">Conferindo o cofre…</p>
          : keys === "erro" ? <p className="muted">Não deu para conferir as chaves do cofre por aqui. A conferência das chaves ainda não foi publicada no servidor, ou a conexão falhou.</p>
          : <List lines={kl} />}
        <p className="muted small-up">Esta tela só mostra se cada chave existe. O valor das chaves nunca aparece.</p>
      </section>
      {cities.map((c) => {
        const lines = [
          { ok: true, text: `Pagamento pelo app: ${GATEWAY[c.gateway ?? "asaas"] ?? c.gateway}` },
          ...cityLines(c),
        ];
        const n = blocking(lines);
        const warn = lines.filter((l) => !l.ok).length - n;
        return (
          <section key={c.id} className="card" aria-label={c.name}>
            <div className="row">
              <h2 className="m-0">{c.name}</h2>
              <span className="tag" data-tone={n ? "bad" : warn ? "warn" : "ok"}>
                {n ? (n === 1 ? "Falta 1 ponto" : `Faltam ${n} pontos`) : warn ? `Pode abrir, com ${plural(warn, "aviso", "avisos")}` : "Cadastro pronto"}
              </span>
            </div>
            <List lines={lines} />
            <p className="muted small-up">{plural(c.orders_30d, "pedido vendido", "pedidos vendidos")} nos últimos 30 dias.</p>
          </section>
        );
      })}
    </div>
  );
}
