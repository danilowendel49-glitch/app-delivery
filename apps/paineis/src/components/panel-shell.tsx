"use client";

// Moldura dos painéis. No computador: menu na lateral, com ícones e grupos (Operação, Vendas, Dinheiro...).
// No celular: barra fina no topo e, embaixo, as 4 telas principais e "Mais" com o resto.
import { ConnectionBar, LiveBadge } from "@/components/connection-bar";
import { AskHost } from "@/components/ask-host";
import { useTableCards } from "@/lib/table-cards";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { BRAND_NAME } from "@app/shared";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ThemeToggle, useStoreTheme } from "@/components/loja/theme";

/** Nome curto na barra de baixo do celular, onde cabem uns 9 caracteres por botão. */
const MBAR_SHORT: Record<string, string> = {
  "Modo cozinha": "Cozinha", "Horários e loja": "Loja", "Horários e abertura": "Horários", "Encomendas e mototáxi": "Encomendas",
  "Horários de pico": "Pico", "Monitoramento": "Monitor", "Taxas e regras": "Regras", "Visão geral": "Início", "Ranking das cidades": "Ranking",
  "Cadastros e aprovações": "Cadastros", "Cupons e avisos": "Cupons", "Contas a pagar": "Contas", "Roleta e sorteios": "Roleta",
  "Extrato da fidelidade": "Fidelidade", "Pronto para ligar": "Pronto",
};

export type NavItem = {
  href: string;
  label: string;
  /** Grupo do menu lateral; itens seguidos do mesmo grupo ficam juntos */
  group?: string;
  /** Número pequeno ao lado (ex.: avaliações baixas, alertas) */
  badge?: number;
  /** Para telas que trocam por aba, sem mudar de endereço (painel da rede) */
  active?: boolean;
  onSelect?: () => void;
  /** Assuntos desta tela, para a busca (Ctrl K) achar "royalties" ou "feriado" */
  words?: string;
};

export function PanelShell({ area, nav, context, userName, onSignOut, children }: {
  area: string; nav: NavItem[]; context: ReactNode; userName: string | null; onSignOut: () => void; children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggle } = useStoreTheme();
  // O "Mais" fica aberto só na tela em que foi aberto: trocar de tela já fecha
  const [moreAt, setMoreAt] = useState<string | null>(null);
  const more = moreAt === pathname;
  const setMore = (v: boolean | ((m: boolean) => boolean)) => setMoreAt((typeof v === "function" ? v(more) : v) ? pathname : null);
  const initials = (userName ?? "?").replace(/\(.*\)/, "").trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
  const isOn = (i: NavItem) => i.active ?? pathname === i.href;
  const screenKey = `${pathname}:${nav.find(isOn)?.label ?? ""}`;
  useTableCards(screenKey);

  const item = (i: NavItem, cls: string) => {
    const body = (
      <>
        {isOn(i) && cls !== "msheet-link" ? <motion.span layoutId={`nav-on-${cls}`} className="nav-on" transition={{ type: "spring", stiffness: 520, damping: 38 }} /> : null}
        <NavIcon label={i.label} />
        <span className="nav-label">{cls === "mbar-link" ? (MBAR_SHORT[i.label] ?? i.label) : i.label}</span>
        {i.badge ? <span className="nav-badge">{i.badge}</span> : null}
      </>
    );
    const className = `${cls}${isOn(i) ? " active" : ""}`;
    return i.onSelect
      ? <button key={i.label} type="button" className={className} aria-current={isOn(i) ? "page" : undefined} onClick={() => { i.onSelect?.(); setMore(false); }}>{body}</button>
      : <Link key={i.href + i.label} href={i.href} className={className} aria-current={isOn(i) ? "page" : undefined}>{body}</Link>;
  };

  const groups: { name: string; items: NavItem[] }[] = [];
  for (const i of nav) {
    const g = i.group ?? "";
    const last = groups[groups.length - 1];
    if (last && last.name === g) last.items.push(i); else groups.push({ name: g, items: [i] });
  }
  // Menu grande (painel da cidade): cada grupo abre e fecha; o grupo da tela aberta fica sempre aberto.
  const collapsible = nav.length > 12;
  const [opened, setOpened] = useState<string[]>([]);
  const groupOpen = (g: { name: string; items: NavItem[] }) => !collapsible || !g.name || g.items.some(isOn) || opened.includes(g.name);
  const toggleGroup = (name: string) => setOpened((o) => (o.includes(name) ? o.filter((x) => x !== name) : [...o, name]));
  const main = nav.slice(0, 4);
  const rest = nav.slice(4);
  const restOn = rest.some(isOn);

  // Torre de controle (26/12): no computador, uma barra fina com os grupos (ícone + nome), a lista das telas do grupo ao lado
  // e, no topo, a busca de telas (Ctrl K), a hora e o "ao vivo". Clicar num grupo abre a primeira tela dele.
  const activeGroup = groups.find((g) => g.items.some(isOn))?.name ?? groups[0]?.name ?? "";
  const shownGroup = groups.find((g) => g.name === activeGroup) ?? groups[0];
  const openGroup = (g: { name: string; items: NavItem[] }) => {
    const first = g.items[0];
    if (!first) return;
    if (first.onSelect) first.onSelect(); else router.push(first.href);
  };
  const flat = groups.length > 1 && groups.every((g) => g.name);

  return (
    <MotionConfig reducedMotion="user">
    <div className={`shell${flat ? " torre" : ""}`}>
      {flat ? (
        <>
          <nav className="rail no-print" aria-label="Áreas do painel">
            <span className="rail-logo" aria-hidden="true" />
            {groups.map((g, n) => {
              const on = g.name === activeGroup;
              const badge = g.items.some((i) => i.badge);
              return (
                <button key={`${g.name}-${n}`} type="button" className={`rail-btn${on ? " on" : ""}`} aria-current={on ? "true" : undefined} onClick={() => openGroup(g)} title={g.items.map((i) => i.label).join(", ")}>
                  {on ? <motion.span layoutId="rail-on" className="rail-on" transition={{ type: "spring", stiffness: 520, damping: 40 }} /> : null}
                  <GroupIcon name={g.name} />
                  <span>{g.name === "Configurações" ? "Ajustes" : g.name}</span>
                  {badge ? <i className="rail-dot" aria-label="tem aviso" /> : null}
                </button>
              );
            })}
            <span className="rail-sp" />
            <ThemeToggle theme={theme} onToggle={toggle} />
            <span className="user-avatar rail-avatar" title={userName ?? ""}>{initials || "?"}</span>
          </nav>
          <aside className="subnav no-print" aria-label="Telas do grupo">
            <div className="side-brand"><div><strong>{BRAND_NAME}</strong><span>{area}</span></div></div>
            <div className="side-context">{context}</div>
            <p className="subnav-title">{shownGroup?.name}</p>
            <nav className="subnav-list">{shownGroup?.items.map((i) => item(i, "side-link"))}</nav>
            <div className="side-user">
              <span className="side-name" title={userName ?? ""}>{(userName ?? "Sem nome").replace(/\s*\(teste\)/i, "")}</span>
              <button className="linkbtn" onClick={onSignOut}>Sair</button>
            </div>
          </aside>
        </>
      ) : (
      <aside className="side no-print" aria-label="Menu do painel">
        <div className="side-brand"><span className="logo-dot" /><div><strong>{BRAND_NAME}</strong><span>{area}</span></div></div>
        <div className="side-context">{context}</div>
        <nav className="side-nav">
          {groups.map((g, n) => (
            <div key={`${g.name}-${n}`} className="side-group">
              {g.name && collapsible ? (
                <button type="button" className="side-title side-toggle" aria-expanded={groupOpen(g)} disabled={g.items.some(isOn)} onClick={() => toggleGroup(g.name)}>
                  <span>{g.name}</span>
                  {!groupOpen(g) ? <span className="side-count">{g.items.length}</span> : null}
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true" style={{ transform: groupOpen(g) ? "rotate(180deg)" : undefined }}><path d="M6 9l6 6 6-6" /></svg>
                </button>
              ) : g.name ? <p className="side-title">{g.name}</p> : null}
              {groupOpen(g) ? g.items.map((i) => item(i, "side-link")) : null}
            </div>
          ))}
        </nav>
        <div className="side-user">
          <span className="user-avatar">{initials || "?"}</span>
          <span className="side-name" title={userName ?? ""}>{(userName ?? "Sem nome").replace(/\s*\(teste\)/i, "")}</span>
          <ThemeToggle theme={theme} onToggle={toggle} />
          <button className="linkbtn" onClick={onSignOut}>Sair</button>
        </div>
      </aside>
      )}

      <header className="mtop no-print">
        <div className="side-brand"><span className="logo-dot" /><div><strong>{BRAND_NAME}</strong><span>{area}</span></div></div>
        <div className="mtop-context">{context}</div>
      </header>

      <div className="main-col">
      {flat ? <TopBar nav={nav} isOn={isOn} onGo={(i) => { if (i.onSelect) i.onSelect(); else router.push(i.href); }} /> : null}
      <main className="content">
        <ConnectionBar />
        {/* Troca de tela com um deslize curto (Motion); quem pediu menos animação no sistema não vê */}
        <motion.div key={screenKey} className="screen" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.25, 0.8, 0.3, 1] }}>
          {children}
        </motion.div>
      </main>
      <AskHost />
      </div>

      <nav className="mbar no-print" aria-label="Telas principais">
        {main.map((i) => item(i, "mbar-link"))}
        {rest.length ? (
          <button type="button" className={`mbar-link${restOn || more ? " active" : ""}`} onClick={() => setMore((m) => !m)} aria-expanded={more}>
            <NavIcon label="Mais" />
            <span className="nav-label">Mais</span>
          </button>
        ) : null}
      </nav>
      <AnimatePresence>
      {more ? (
        <motion.div key="more" className="msheet-bg no-print" onClick={() => setMore(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div className="msheet" role="dialog" aria-label="Mais telas" onClick={(e) => e.stopPropagation()}
            initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ type: "spring", stiffness: 420, damping: 40 }}>
            <div className="msheet-grab" />
            {/* No celular o "Mais" também separa por grupo, para achar a tela sem ler a lista toda */}
            {collapsible ? groups.map((g, n) => {
              const items = g.items.filter((i) => rest.includes(i));
              return items.length ? (
                <div key={`m-${g.name}-${n}`}>
                  {g.name ? <p className="side-title">{g.name}</p> : null}
                  <div className="msheet-grid">{items.map((i) => item(i, "msheet-link"))}</div>
                </div>
              ) : null;
            }) : <div className="msheet-grid">{rest.map((i) => item(i, "msheet-link"))}</div>}
            <div className="side-user">
              <span className="user-avatar">{initials || "?"}</span>
              <span className="side-name">{(userName ?? "Sem nome").replace(/\s*\(teste\)/i, "")}</span>
              <ThemeToggle theme={theme} onToggle={toggle} />
              <button className="linkbtn" onClick={onSignOut}>Sair</button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}

/** Ícones simples (traço), escolhidos pelo nome da tela. */
export const PATHS: Record<string, string> = {
  pedidos: "M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6",
  cardapio: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5zM4 19a2 2 0 0 1 2-2h13M9 7h6",
  painel: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  cupom: "M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3v4zM13 4v16",
  estrela: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
  carteira: "M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zM3 7l12-4v4M16 13h2",
  loja: "M4 10v10h16V10M3 10l2-6h14l2 6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M10 20v-5h4v5",
  equipe: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a5 5 0 0 0-4-5",
  ajuda: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01",
  central: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  mapa: "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14",
  relatorio: "M6 3h9l5 5v13H6zM14 3v6h6M9 13h7M9 17h7",
  raio: "M13 2L4 14h7l-1 8 9-12h-7z",
  saude: "M3 12h4l2-6 4 12 2-6h6",
  pessoas: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  dinheiro: "M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 9v.01M18 15v.01",
  nota: "M7 3h10v18l-5-3-5 3z",
  megafone: "M3 10v4h4l8 5V5L7 10H3zM19 9a4 4 0 0 1 0 6",
  presente: "M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9S10 3 7 5s5 4 5 4zm0 0s2-6 5-4-5 4-5 4z",
  ajustes: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  cidades: "M3 21V9l6-4v16M9 21V3l12 6v12M13 11h4M13 15h4",
  alerta: "M12 3l10 18H2zM12 10v5M12 18h.01",
  pronto: "M5 12l5 5L20 7",
  mais: "M5 12h.01M12 12h.01M19 12h.01",
  agenda: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 14h3",
  escudo: "M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM9 12l2 2 4-4",
  impressora: "M7 8V3h10v5M6 17H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-2M7 14h10v7H7z",
  pacote: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  relogio: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  cozinha: "M12 3c1 3 5 4.5 5 9a5 5 0 0 1-10 0c0-2.5 1.3-4 2.5-5 0 2 1 3.5 2.5 3.5 0-3-1-5.5 0-7.5zM4 21h16",
  fechar: "M6 6l12 12M18 6L6 18",
  cima: "M12 19V5M6 11l6-6 6 6",
  baixo: "M12 5v14M6 13l6 6 6-6",
  voltar: "M15 6l-6 6 6 6",
  avancar: "M9 6l6 6-6 6",
  seta: "M5 12h14M13 6l6 6-6 6",
  sobe: "M6 15l6-6 6 6",
  desce: "M6 9l6 6 6-6",
  circulo: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18",
  moto: "M5 17a2.5 2.5 0 1 0 0-.01M19 17a2.5 2.5 0 1 0 0-.01M7.5 17h7l3-6h-4l-2-3H8M14 8h3l2 3",
  sacola: "M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2",
  sino: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  "sino-off": "M6 8a6 6 0 0 1 9.5-4.9M18 8c0 7 3 9 3 9H9M6 8c0 3-.6 5-1.3 6.5M10.3 21a1.94 1.94 0 0 0 3.4 0M3 3l18 18",
  fogo: "M12 3c1 3 5 4.5 5 9a5 5 0 0 1-10 0c0-2.5 1.3-4 2.5-5 0 2 1 3.5 2.5 3.5 0-3-1-5.5 0-7.5z",
  ampulheta: "M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9",
  lapis: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  pausa: "M9 5v14M15 5v14",
  monitor: "M3 4h18v12H3zM8 20h8M12 16v4M7 12l3-3 2 2 4-4",
  brilho: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18",
  medalha: "M12 22a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.5 10.5L6 3h4l2 5 2-5h4l-2.5 7.5",
};
const ICON_FOR: [RegExp, keyof typeof PATHS][] = [
  [/^pedidos|central de pedidos/i, "pedidos"], [/^central/i, "central"], [/^monitoramento/i, "monitor"], [/cardápio/i, "cardapio"], [/dashboard|visão geral/i, "painel"],
  [/cupo|marketing/i, "cupom"], [/fidelidade/i, "dinheiro"], [/avalia|qualidade/i, "estrela"], [/repasse|financeiro|caixa/i, "carteira"], [/horários e abertura/i, "relogio"], [/horários e loja|^lojas$|gerenciar lojas|lojas no app/i, "loja"],
  [/equipe|entregadores$/i, "equipe"], [/suporte/i, "ajuda"], [/mapa/i, "mapa"], [/relatório/i, "relatorio"], [/pico/i, "raio"],
  [/saúde/i, "saude"], [/lojas e entregadores|cadastros|clientes/i, "pessoas"], [/notas/i, "nota"], [/avisos/i, "megafone"], [/roleta|sorteio/i, "presente"],
  [/taxas|configura/i, "ajustes"], [/cidades/i, "cidades"], [/alerta/i, "alerta"], [/pronto/i, "pronto"], [/contas a pagar/i, "agenda"], [/cozinha/i, "cozinha"], [/impressora/i, "impressora"], [/pagamentos/i, "dinheiro"], [/segurança/i, "escudo"], [/encomenda/i, "pacote"], [/^mais$/i, "mais"],
];
function NavIcon({ label }: { label: string }) {
  const key = ICON_FOR.find(([re]) => re.test(label))?.[1] ?? "mais";
  return (
    <svg className="nav-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[key]} />
    </svg>
  );
}

/** Ícone de cada grupo da barra fina (Torre de controle). */
const GROUP_ICON: [RegExp, keyof typeof PATHS][] = [
  [/opera/i, "central"], [/número|vendas/i, "painel"], [/pessoas/i, "pessoas"], [/dinheiro/i, "carteira"], [/marketing|crescimento/i, "megafone"],
  [/configura/i, "ajustes"], [/^loja$/i, "loja"], [/^rede$/i, "cidades"],
];
function GroupIcon({ name }: { name: string }) {
  const key = GROUP_ICON.find(([re]) => re.test(name))?.[1] ?? "mais";
  return (
    <svg className="nav-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[key]} />
    </svg>
  );
}

const CLOCK = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
function clockText(d: Date) {
  // "sáb., 26/12, 20:48" vira "sáb 26/12 · 20:48"
  const parts = Object.fromEntries(CLOCK.formatToParts(d).map((p) => [p.type, p.value]));
  return `${String(parts.weekday ?? "").replace(".", "")} ${parts.day}/${parts.month} · ${parts.hour}:${parts.minute}`;
}

/** Topo do painel no computador: busca de telas (Ctrl K), hora de Brasília e "ao vivo". */
function TopBar({ nav, isOn, onGo }: { nav: NavItem[]; isOn: (i: NavItem) => boolean; onGo: (i: NavItem) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [now, setNow] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const tick = () => setNow(clockText(new Date()));
    tick();
    const t = setInterval(tick, 20_000);
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); setQ(""); setSel(0); }
      if (e.key === "Escape") setOpen(false);
    };
    addEventListener("keydown", key);
    return () => { clearInterval(t); removeEventListener("keydown", key); };
  }, []);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  const norm = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const found = nav.filter((i) => !q || norm(`${i.label} ${i.group ?? ""} ${i.words ?? ""}`).includes(norm(q))).slice(0, 9);
  const go = (i: NavItem | undefined) => { if (!i) return; setOpen(false); onGo(i); };
  return (
    <header className="tbar no-print">
      <button type="button" className="tbar-search" onClick={() => { setOpen(true); setQ(""); setSel(0); }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>
        <span>Ir para uma tela…</span>
        <kbd>Ctrl K</kbd>
      </button>
      <span className="tbar-sp" />
      <LiveBadge />
      {now ? <span className="tbar-clock">{now}</span> : null}
      {/* O fundo escuro vai direto no <body>: dentro da barra do topo (que tem desfoque) ele só cobria a faixa de cima */}
      {now !== null ? createPortal(<AnimatePresence>
        {open ? (
          <motion.div key="cmd" className="cmd-bg" onClick={() => setOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
            <motion.div className="cmd" role="dialog" aria-label="Ir para uma tela" onClick={(e) => e.stopPropagation()}
              initial={{ opacity: 0, y: -8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.14 }}>
              <input ref={input} value={q} placeholder="Digite o nome da tela, por exemplo: repasses" aria-label="Nome da tela"
                onChange={(e) => { setQ(e.target.value); setSel(0); }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(found.length - 1, s + 1)); }
                  if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
                  if (e.key === "Enter") go(found[sel]);
                }} />
              <div className="cmd-list" role="listbox">
                {found.length === 0 ? <p className="muted cmd-empty">Nenhuma tela com esse nome.</p> : found.map((i, n) => (
                  <button key={`${i.href}-${i.label}`} type="button" role="option" aria-selected={n === sel} className={`cmd-item${n === sel ? " on" : ""}`} onMouseEnter={() => setSel(n)} onClick={() => go(i)}>
                    <NavIcon label={i.label} /><span>{i.label}</span><small>{i.group}{isOn(i) ? " · aberta" : ""}</small>
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>, document.body) : null}
    </header>
  );
}
