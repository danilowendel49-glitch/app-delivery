"use client";

// Assistente virtual do cliente (Taxas e regras > Regras): chave de ligar na cidade e o resultado
// dos últimos 7 dias (quantas conversas ela resolveu sozinha e quantas passou para a central).
import { plural } from "@app/shared";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Week = { key: string; chats: number; handed: number } | null;

export function AssistantCard({ cityId, enabled, canEdit, onToggle }: {
  cityId: string; enabled: boolean; canEdit: boolean; onToggle: (on: boolean) => void;
}) {
  const [week, setWeek] = useState<Week>(null);
  const key = `${cityId}:${enabled}`;

  useEffect(() => {
    let active = true;
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    getSupabase().from("assistant_chats").select("status").eq("city_id", cityId).gte("created_at", since).limit(2000).then(({ data }) => {
      if (!active) return;
      const rows = data ?? [];
      setWeek({ key, chats: rows.length, handed: rows.filter((r) => r.status === "encaminhada").length });
    });
    return () => {
      active = false;
    };
  }, [cityId, key]);

  const w = week?.key === key ? week : null;
  const alone = w ? w.chats - w.handed : 0;
  return (
    <div className="row">
      <div>
        <strong>Assistente virtual no app do cliente</strong>
        <div className="muted small-up">
          Uma inteligência artificial faz o primeiro atendimento em “Precisa de ajuda?”, a qualquer hora: vê como está o pedido do
          próprio cliente, diz o que está aberto e tira dúvidas do app. Ela não cancela pedido nem devolve dinheiro: quando o caso
          precisa de gente, abre um chamado no Suporte já com o resumo. Cada cliente pode mandar até 30 mensagens por dia.
        </div>
        {w && w.chats > 0 ? (
          <div className="small-up" style={{ marginTop: 6 }}>
            Últimos 7 dias: <strong>{plural(w.chats, "conversa", "conversas")}</strong>, {plural(alone, "resolvida", "resolvidas")} sem
            precisar de gente e {plural(w.handed, "passada", "passadas")} para a central.
          </div>
        ) : null}
      </div>
      <div className="row-left">
        <label className="check">
          <input type="checkbox" checked={enabled} disabled={!canEdit} onChange={(e) => onToggle(e.target.checked)} aria-label="Assistente virtual no app do cliente" />
          {enabled ? "Ligada" : "Desligada"}
        </label>
      </div>
    </div>
  );
}

/** Copiloto da central: no Suporte, a IA resume o chamado e escreve um rascunho de resposta. */
export function CopilotCard({ enabled, canEdit, onToggle }: { enabled: boolean; canEdit: boolean; onToggle: (on: boolean) => void }) {
  return (
    <div className="row">
      <div>
        <strong>Copiloto da central no Suporte</strong>
        <div className="muted small-up">
          Em cada chamado aparece o botão “Sugerir resposta com IA”: a inteligência artificial lê o chamado e o pedido, faz um resumo
          e escreve um rascunho de resposta. Ela não envia nada sozinha: quem confere, ajusta e responde é a pessoa da central.
        </div>
      </div>
      <div className="row-left">
        <label className="check">
          <input type="checkbox" checked={enabled} disabled={!canEdit} onChange={(e) => onToggle(e.target.checked)} aria-label="Copiloto da central no Suporte" />
          {enabled ? "Ligado" : "Desligado"}
        </label>
      </div>
    </div>
  );
}

/** IA para as lojas: rascunho de resposta às avaliações dos clientes. */
export function StoreAiCard({ enabled, canEdit, onToggle }: { enabled: boolean; canEdit: boolean; onToggle: (on: boolean) => void }) {
  return (
    <div className="row">
      <div>
        <strong>Inteligência artificial para as lojas</strong>
        <div className="muted small-up">
          Na tela de Avaliações da loja aparece o botão “Sugerir resposta com IA”: a inteligência artificial lê a nota, o comentário
          e o que foi pedido e escreve um rascunho. Ela não vê nome, telefone nem endereço do cliente e não envia nada sozinha:
          a loja confere, ajusta e responde.
        </div>
      </div>
      <div className="row-left">
        <label className="check">
          <input type="checkbox" checked={enabled} disabled={!canEdit} onChange={(e) => onToggle(e.target.checked)} aria-label="Inteligência artificial para as lojas" />
          {enabled ? "Ligado" : "Desligado"}
        </label>
      </div>
    </div>
  );
}

/** Assistente virtual do entregador: tira dúvidas de ganhos e do app e abre chamado. */
export function PartnerAssistantCard({ enabled, canEdit, onToggle }: { enabled: boolean; canEdit: boolean; onToggle: (on: boolean) => void }) {
  return (
    <div className="row">
      <div>
        <strong>Assistente virtual do entregador</strong>
        <div className="muted small-up">
          No Perfil do entregador aparece “Tirar dúvidas com a assistente virtual”. Ela mostra os ganhos e as últimas corridas dele e
          explica o app. Não paga, não adianta nem corrige valores, não mexe em corrida nem em cadastro: o que precisa de gente vira
          chamado no Suporte, já resumido.
        </div>
      </div>
      <div className="row-left">
        <label className="check">
          <input type="checkbox" checked={enabled} disabled={!canEdit} onChange={(e) => onToggle(e.target.checked)} aria-label="Assistente virtual do entregador" />
          {enabled ? "Ligado" : "Desligado"}
        </label>
      </div>
    </div>
  );
}

/** Pedido por WhatsApp: a IA conversa, monta a sacola e manda o link; o cliente fecha no app. */
export function WhatsAppOrderCard({ enabled, canEdit, onToggle }: { enabled: boolean; canEdit: boolean; onToggle: (on: boolean) => void }) {
  return (
    <div className="row">
      <div>
        <strong>Pedido por WhatsApp com inteligência artificial</strong>
        <div className="muted small-up">
          O cliente escreve no WhatsApp da operação o que quer (“2 x-bacon e 1 coca”). A assistente acha os produtos nas lojas desta
          cidade, monta a sacola e manda um link. O cliente abre o app, confere o endereço e paga lá: ela não fecha pedido, não
          recebe pagamento e não anota endereço. Só atende quem já tem cadastro no app com aquele celular; os outros recebem o
          convite para se cadastrar. Precisa das chaves do WhatsApp e da IA no cofre para responder de verdade.
        </div>
      </div>
      <div className="row-left">
        <label className="check">
          <input type="checkbox" checked={enabled} disabled={!canEdit} onChange={(e) => onToggle(e.target.checked)} aria-label="Pedido por WhatsApp com inteligência artificial" />
          {enabled ? "Ligado" : "Desligado"}
        </label>
      </div>
    </div>
  );
}

/** Resumo da semana no Dashboard, escrito pela IA com os números da cidade. */
export function WeekAiToggleCard({ enabled, canEdit, onToggle }: { enabled: boolean; canEdit: boolean; onToggle: (on: boolean) => void }) {
  return (
    <div className="row">
      <div>
        <strong>Resumo da semana com inteligência artificial</strong>
        <div className="muted small-up">
          No Dashboard aparece o botão “Escrever o resumo da semana”: um texto curto com o que foi bem, o que pede atenção e o que
          fazer. A IA lê só os números da cidade (vendas, lojas, bairros, produtos), sem dado de cliente nem de entregador, e não muda
          nada no app.
        </div>
      </div>
      <div className="row-left">
        <label className="check">
          <input type="checkbox" checked={enabled} disabled={!canEdit} onChange={(e) => onToggle(e.target.checked)} aria-label="Resumo da semana com inteligência artificial" />
          {enabled ? "Ligado" : "Desligado"}
        </label>
      </div>
    </div>
  );
}
