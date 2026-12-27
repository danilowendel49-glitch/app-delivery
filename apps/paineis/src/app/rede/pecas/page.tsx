"use client";

import { useState } from "react";
import { AskHost } from "@/components/ask-host";
import { ActionList, LiveStrip, Trend } from "@/components/dash-parts";
import { ThemeToggle, useStoreTheme } from "@/components/loja/theme";
import { PATHS } from "@/components/panel-shell";
import { Empty, HowItWorks, Loading, RowMenu, ShowMore, StatusTag, Switch } from "@/components/ui";
import { Ico, StarIco } from "@/components/viz";
import { askConfirm, notify } from "@/lib/ask";
import "@/components/cidade/dashboard.css";

/**
 * Página interna com todas as peças dos painéis (prompt de design, seção do padrão de peças).
 * Só desenho com dados de exemplo: não lê nem grava nada no banco. Serve para conferir o visual
 * de uma peça nos dois temas antes de usar numa tela nova.
 */
const COLORS: [string, string][] = [
  ["--accent", "Destaque (marca)"], ["--accent-fill", "Fundo de botão"], ["--accent-text", "Laranja em letra"],
  ["--text", "Texto"], ["--muted", "Texto de apoio"], ["--surface", "Bloco"], ["--soft", "Fundo suave"],
  ["--line", "Linha"], ["--ok", "Certo"], ["--warn", "Atenção"], ["--bad", "Problema"],
];
const SIZES = [34, 28, 22, 18, 16, 14, 13, 12, 11];

export default function PiecesPage() {
  const { theme, toggle } = useStoreTheme();
  const [on, setOn] = useState(true);
  const [seg, setSeg] = useState("30");
  const [shown, setShown] = useState(2);

  return (
    <main className="page pieces">
      <div className="row">
        <div>
          <h1 className="h1">Peças dos painéis</h1>
          <p className="muted m-0">Página interna. Tudo aqui é exemplo, nada vem do banco.</p>
        </div>
        <ThemeToggle theme={theme} onToggle={toggle} />
      </div>

      <section className="card stack">
        <h2>Cores</h2>
        <div className="pc-swatches">
          {COLORS.map(([v, label]) => (
            <div key={v} className="pc-swatch"><i style={{ background: `var(${v})` }} /><strong>{label}</strong><code>{v}</code></div>
          ))}
        </div>
      </section>

      <section className="card stack">
        <h2>Letras</h2>
        <p className="muted m-0">Escala única. Título da página 28 em 800; título de bloco 16 em 700; texto 14; apoio 13 e 12; rótulo mínimo 11.</p>
        {SIZES.map((s) => <p key={s} className="m-0" style={{ fontSize: s, fontWeight: s >= 22 ? 800 : s === 16 ? 700 : 500 }}>{s} px · Pedido #1026 saiu para entrega</p>)}
      </section>

      <section className="card stack">
        <h2>Botões</h2>
        <div className="row-left fw">
          <button className="btn primary">Salvar</button>
          <button className="btn">Cancelar</button>
          <button className="btn sm">Pequeno</button>
          <button className="btn danger-fill">Tirar da equipe</button>
          <button className="btn" disabled>Desligado</button>
          <button className="btn sm" aria-label="Subir"><Ico name="cima" size={14} /></button>
          <button className="linkbtn" aria-label="Dia anterior"><Ico name="voltar" size={16} /></button>
          <button className="linkbtn">Ver tudo</button>
          <RowMenu label="Ações do exemplo" items={[{ label: "Editar", onClick: () => notify("Exemplo: editar") }, { label: "Apagar", danger: true, onClick: () => notify("Exemplo: apagar", { error: true }) }]} />
        </div>
      </section>

      <section className="card stack">
        <h2>Etiquetas</h2>
        <div className="row-left fw">
          <StatusTag tone="ok">Aberta</StatusTag><StatusTag tone="warn">Pausada</StatusTag><StatusTag tone="bad">Atrasado</StatusTag><StatusTag tone="off">Fechada</StatusTag>
          <span className="tag" data-tone="accent">Novo</span>
          <span className="tag st-tag" style={{ ["--st" as string]: "var(--ok)" }}>Entregue</span>
        </div>
      </section>

      <section className="card stack">
        <h2>Campos</h2>
        <div className="form-grid">
          <label className="field">Nome da loja<input className="input" defaultValue="Açaí do Cerrado" /></label>
          <label className="field">Cidade<select className="input" defaultValue="orizona"><option value="orizona">Orizona · GO</option><option value="lb">Leopoldo de Bulhões · GO</option></select></label>
          <label className="field">Observação<textarea className="input" rows={2} defaultValue="Portão azul" /></label>
        </div>
        <div className="row-left fw">
          <label className="check"><input type="checkbox" defaultChecked /> Aceita Pix</label>
          <label className="check"><input type="checkbox" /> Aceita dinheiro</label>
          <div className="seg" role="group" aria-label="Período">
            {["7", "30", "90"].map((k) => <button key={k} className={seg === k ? "on" : ""} aria-pressed={seg === k} onClick={() => setSeg(k)}>{k} dias</button>)}
          </div>
        </div>
        <Switch checked={on} onChange={setOn} label="Bônus do pico" text={on ? "Ligado" : "Desligado"} />
      </section>

      <section className="card stack">
        <h2>Avisos e estados</h2>
        <p className="tip">Dica: a loja pode pausar um produto sem apagar.</p>
        <p className="tip row">Atenção: 2 lojas sem chave Pix para o repasse.</p>
        <p className="error">Não deu para salvar. Confira a internet e tente de novo.</p>
        <HowItWorks>O bônus vale por entrega feita no horário de pico, com o valor que a cidade escolheu.</HowItWorks>
        <Empty action={<button className="btn sm">Cadastrar cupom</button>}>Nenhum cupom ainda.</Empty>
        <div className="row-left fw">
          <button className="btn" onClick={() => void askConfirm("Tirar Marcos da equipe? Ele perde o acesso na hora.", { title: "Tirar da equipe", ok: "Tirar", danger: true }).then((ok) => notify(ok ? "Feito. Marcos saiu da equipe." : "Nada mudou."))}>Abrir confirmação</button>
          <button className="btn" onClick={() => notify("Pronto. Horário salvo.")}>Mostrar aviso “feito”</button>
          <button className="btn" onClick={() => notify("Não deu para salvar.", { error: true })}>Mostrar aviso de erro</button>
        </div>
      </section>

      <section className="card stack">
        <h2>Carregando</h2>
        <p className="muted m-0">kind = lines, table, cards, block, page</p>
        <Loading />
        <Loading kind="table" rows={3} />
        <Loading kind="cards" rows={3} />
      </section>

      <div className="dz">
      <LiveStrip label="Agora" note="exemplo" cells={[
        { label: "Em andamento", value: 5, sub: "2 preparando · 3 a caminho" },
        { label: "Atrasados", value: 1, sub: "há 12 min", tone: "bad" },
        { label: "Entregadores livres", value: 3, sub: "de 8 online" },
        { label: "Nota", value: <><StarIco size={16} /> 4,7</>, sub: "últimos 30 dias" },
      ]} />

      <ActionList items={[
        { id: "a", tone: "bad", title: "Pedido #1026 parado há 12 min", text: "A loja ainda não aceitou.", cta: "Abrir" },
        { id: "b", tone: "warn", title: "Poucos entregadores para o pico", text: "Ligue o bônus por 1 hora." },
        { id: "c", tone: "good", title: "Tudo em dia nas notas", text: "Nenhuma nota esperando." },
      ]} />

      </div>

      <section className="card stack dz">
        <div className="row"><h2>Tabela</h2><span className="muted">variação: <Trend cur={120} prev={100} /> <Trend cur={80} prev={100} /></span></div>
        <table className="table">
          <thead><tr><th>Loja</th><th>Situação</th><th className="num">Vendido</th><th>Nota</th></tr></thead>
          <tbody>
            {[["Burger da Praça", "ok", "R$ 2.354,70", 5], ["Container", "warn", "R$ 2.139,40", 4], ["Rústica", "off", "R$ 1.477,90", 3]].slice(0, shown + 1).map(([n, t, v, s]) => (
              <tr key={n as string}><td>{n}</td><td><StatusTag tone={t as "ok"}>{t === "ok" ? "Aberta" : t === "warn" ? "Pausada" : "Fechada"}</StatusTag></td><td className="num">{v}</td>
                <td><span className="stars" role="img" aria-label={`${s} de 5`}>{Array.from({ length: 5 }, (_, i) => <StarIco key={i} full={i < (s as number)} />)}</span></td></tr>
            ))}
          </tbody>
        </table>
        <ShowMore shown={shown + 1} total={3} onMore={() => setShown(2)} step={1} />
      </section>

      <section className="card stack">
        <h2>Ícones</h2>
        <div className="pc-icons">
          {Object.keys(PATHS).sort().map((k) => <span key={k}><Ico name={k} size={20} /><code>{k}</code></span>)}
        </div>
      </section>
      <AskHost />
    </main>
  );
}
