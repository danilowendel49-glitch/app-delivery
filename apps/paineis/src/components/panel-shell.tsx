"use client";

// Moldura dos painéis: barra no topo com navegação em "pílulas" (visual claro com cartões laranja).
import { BRAND_NAME } from "@app/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export type NavItem = { href: string; label: string };

export function PanelShell({ area, nav, context, userName, onSignOut, children }: {
  area: string; nav: NavItem[]; context: ReactNode; userName: string | null; onSignOut: () => void; children: ReactNode;
}) {
  const pathname = usePathname();
  const initials = (userName ?? "?").replace(/\(.*\)/, "").trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
  return (
    <div className="shell">
      <header className="topnav no-print">
        <div className="topnav-brand"><span className="logo-dot" /><div><strong>{BRAND_NAME}</strong><span>{area}</span></div></div>
        <nav className="pills" aria-label="Seções do painel">
          {nav.map((i) => (
            <Link key={i.href} href={i.href} className={`pill${pathname === i.href ? " active" : ""}`}>{i.label}</Link>
          ))}
        </nav>
        <div className="topnav-right">
          {context}
          <div className="user-chip" title={userName ?? ""}>
            <span className="user-avatar">{initials || "?"}</span>
            <button className="linkbtn small-up" onClick={onSignOut}>Sair</button>
          </div>
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
  );
}
