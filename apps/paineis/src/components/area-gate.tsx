"use client";

import { Loading } from "@/components/ui";
import type { Role } from "@app/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { getSupabase, loginPath } from "@/lib/supabase";
import { useAccess, type Access } from "@/lib/use-access";

/** Mostra a área só para quem tem um dos papéis; quem não entrou vai para /entrar. */
export function AreaGate({ title, roles, children }: { title: string; roles: Role[]; children: (a: Access) => ReactNode }) {
  const access = useAccess();
  const router = useRouter();

  useEffect(() => {
    if (!access.loading && !access.session) router.replace(loginPath());
  }, [access.loading, access.session, router]);

  if (access.loading || !access.session) return <main className="page"><Loading kind="page" /></main>;

  const allowed = access.roles.some((r) => roles.includes(r.role));
  return (
    <main className="page">
      <div className="topbar">
        <Link href="/" className="muted">← Áreas</Link>
        <span className="muted">
          {access.name ?? "Sem nome"} · <button className="linkbtn" onClick={() => getSupabase().auth.signOut()}>Sair</button>
        </span>
      </div>
      <h1 className="brand">{title}</h1>
      {allowed ? children(access) : <p className="error">Você não tem acesso a esta área.</p>}
    </main>
  );
}
