// Link de acompanhamento do pedido lançado pela loja (cliente que pediu por telefone, WhatsApp ou balcão):
// a loja manda o link e o cliente acompanha sem instalar o app. Mesma função do painel (order_track_link).
import { useState } from "react";
import { Platform, Share } from "react-native";
import { friendly } from "../lib/errors";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Button, T } from "./ui";

/** Endereço do site (no navegador é o próprio endereço aberto). */
const siteUrl = () => process.env.EXPO_PUBLIC_SITE_URL || (Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : "https://app-delivery-demo.vercel.app");

export function TrackLinkButton({ orderId, number }: { orderId: string; number: number }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const send = async () => {
    setBusy(true);
    setNote(null);
    const { data, error } = await supabase.rpc("order_track_link", { order_id: orderId });
    setBusy(false);
    if (error || !data) { setNote({ ok: false, text: error ? friendly(error) : "Não deu para gerar o link agora." }); return; }
    const url = `${siteUrl()}/acompanhar/${data}`;
    const message = `Acompanhe o seu pedido #${number} por aqui: ${url}`;
    try {
      if (Platform.OS === "web") {
        const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
        if (nav.share) await nav.share({ text: message });
        else { await navigator.clipboard.writeText(message); setNote({ ok: true, text: "Link copiado. Cole no WhatsApp do cliente." }); return; }
      } else {
        await Share.share({ message });
      }
      setNote({ ok: true, text: "Abre sem instalar o app." });
    } catch {
      setNote({ ok: false, text: `Copie o link: ${url}` });
    }
  };

  return (
    <>
      <Button label="Mandar link de acompanhamento" kind="secondary" busy={busy} onPress={() => { void send(); }} />
      {note ? <T v="small" style={{ color: note.ok ? theme.greenSoft : theme.text }}>{note.text}</T> : null}
    </>
  );
}
