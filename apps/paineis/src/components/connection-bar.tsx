"use client";

import { useEffect, useState } from "react";
import { Ico } from "@/components/viz";
import { useConnection } from "@/lib/connection";

const hhmm = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/**
 * Faixa que aparece quando a internet cai. O que está na tela continua lá (é o último dado recebido),
 * mas a pessoa precisa saber que ele pode estar velho. Sem internet, trocar de tela daria a página de
 * erro do navegador: o clique é segurado e a faixa avisa.
 */
export function ConnectionBar() {
  const { online, lastOkAt } = useConnection();
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (online) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.origin !== location.origin || a.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setBlocked(true);
    };
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); setBlocked(false); };
  }, [online]);

  if (online) return null;
  return (
    <div className="conn-bar no-print" role="status" aria-live="polite">
      <Ico name="alerta" size={18} />
      <div>
        <strong>Sem conexão com a internet</strong>
        <span>
          {lastOkAt ? `O que está na tela é de ${hhmm(lastOkAt)} e pode estar desatualizado.` : "O que está na tela pode estar desatualizado."}
          {" "}{blocked ? "Para abrir outra tela, espere a conexão voltar." : "Volta sozinho quando a conexão voltar."}
        </span>
      </div>
    </div>
  );
}

/** "Ao vivo" do topo: verde com conexão, cinza sem. */
export function LiveBadge() {
  const { online } = useConnection();
  return online
    ? <span className="tbar-live"><i aria-hidden="true" />Ao vivo</span>
    : <span className="tbar-live off"><i aria-hidden="true" />Sem conexão</span>;
}
