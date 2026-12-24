// "Precisa de ajuda?" (lote 9): uma aba pequena no canto direito, em todas as telas do app.
// Abre perguntas rápidas, o atalho para o pedido em andamento e o "Falar com a central"
// (chamado no Suporte da cidade, respondido no painel). Sem login, pede para entrar.
import {
  CUSTOMER_FAQ, CUSTOMER_GENERAL_HELP, customerHelpSubject, HELP_TICKET_SELECT, helpStatusText, helpSubjectShort, isActive,
  type HelpTicket, type OrderStatus,
} from "@app/shared";
import { router, usePathname } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useCity } from "../lib/city";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Button, Icon, T } from "./ui";

// O botão é redondo, inteiro, no canto de baixo à direita, acima do menu (antes era uma aba cortada na beira da tela).
// Telas em que o botão atrapalharia (o pedido já tem a própria ajuda; login e termos são curtos;
// loja, produto, sacola e pagamento têm botões e preços na borda direita que a aba cobria)
// No Início a aba cobria os filtros e as fileiras de lojas: lá a ajuda fica no Perfil ("Precisa de ajuda?").
const HIDDEN = [/^\/$/, /^\/loja\//, /^\/produto\//, /^\/sacola/, /^\/checkout/, /^\/grupo\//, /^\/pedido\//, /^\/entrar/, /^\/termos/, /^\/conversa\//, /^\/retrospectiva/, /^\/sugestao/, /^\/assistente/];

export function HelpButton() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  if (HIDDEN.some((re) => re.test(path))) return null;
  return (
    <>
      <Pressable style={s.tab} onPress={() => setOpen(true)} hitSlop={6} accessibilityRole="button" accessibilityLabel="Precisa de ajuda?">
        <Icon name="help" size={22} color={theme.text} />
      </Pressable>
      {open ? <HelpSheet screen={path} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

export function HelpSheet({ screen, onClose }: { screen: string; onClose: () => void }) {
  const { session } = useSession();
  const { city } = useCity();
  const uid = session?.user.id;
  const [faq, setFaq] = useState<number | null>(null);
  const [active, setActive] = useState<{ id: string; number: number } | null>(null);
  const [tickets, setTickets] = useState<HelpTicket[]>([]);
  const [writing, setWriting] = useState(false);
  const [category, setCategory] = useState<string>("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // a assistente virtual só aparece quando a cidade ligou
  const [assistant, setAssistant] = useState(false);
  const cityId = city?.id;
  useEffect(() => {
    if (!cityId) return;
    let on = true;
    void supabase.rpc("city_app_info", { city: cityId }).then(({ data }) => {
      if (on) setAssistant((data as { ai_assistant?: boolean } | null)?.ai_assistant === true);
    });
    return () => { on = false; };
  }, [cityId]);

  const load = useCallback(() => {
    if (!uid) return;
    void supabase.from("orders").select("id, number, status").eq("customer_id", uid)
      .order("created_at", { ascending: false }).limit(5)
      .then(({ data }) => setActive(((data ?? []) as { id: string; number: number; status: OrderStatus }[])
        .find((o) => isActive(o.status) && o.status !== "criado") ?? null));
    void supabase.from("support_tickets").select(HELP_TICKET_SELECT).eq("author_id", uid).or("order_id.is.null,assistant_chat_id.not.is.null")
      .order("created_at", { ascending: false }).limit(5).then(({ data }) => setTickets((data ?? []) as HelpTicket[]));
  }, [uid]);
  useEffect(load, [load]);

  const send = async () => {
    if (!uid || !city) return;
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.from("support_tickets").insert({
      city_id: city.id, author_id: uid, category, subject: customerHelpSubject(category, screen), body: text.trim(),
    });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: "Não deu para enviar agora. Tente de novo." });
    setMsg({ ok: true, text: "Recebido! A central responde aqui mesmo, nesta janela." });
    setWriting(false);
    setCategory("");
    setText("");
    load();
  };
  const go = (href: string) => { onClose(); router.push(href as never); };

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Fechar a ajuda" />
      <View style={s.sheet} accessibilityViewIsModal>
        <View style={s.head}>
          <T v="h2">Precisa de ajuda?</T>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fechar" hitSlop={10}><Icon name="close" size={24} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 24 }}>
          {active ? (
            <Pressable style={s.order} onPress={() => go(`/pedido/${active.id}`)} accessibilityRole="button">
              <Icon name="receipt-outline" color={theme.accent} />
              <View style={{ flex: 1 }}>
                <T v="title">Ajuda com o pedido #{active.number}</T>
                <T v="small">Atraso, item errado ou pagamento: resolva direto no pedido</T>
              </View>
              <Icon name="chevron-forward" size={18} />
            </Pressable>
          ) : null}

          {assistant ? (
            <Pressable style={s.assistant} onPress={() => go("/assistente")} accessibilityRole="button" accessibilityLabel="Conversar com a assistente virtual">
              <View style={s.assistantIcon}><Icon name="sparkles" size={20} color="#fff" /></View>
              <View style={{ flex: 1 }}>
                <T v="title" style={{ color: "#fff" }}>Conversar com a assistente</T>
                <T v="small" style={{ color: "#fff", opacity: 0.85 }}>Resposta na hora, a qualquer horário</T>
              </View>
              <Icon name="chevron-forward" size={18} color="#fff" />
            </Pressable>
          ) : null}

          <T v="muted">Perguntas rápidas</T>
          {CUSTOMER_FAQ.map((f, i) => (
            <Pressable key={f.q} style={s.faq} onPress={() => setFaq(faq === i ? null : i)} accessibilityRole="button" accessibilityState={{ expanded: faq === i }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <T v="body" style={{ flex: 1, fontFamily: "PlusJakartaSans_700Bold" }}>{f.q}</T>
                <Icon name={faq === i ? "chevron-up" : "chevron-down"} size={16} />
              </View>
              {faq === i ? <T v="small">{f.a}</T> : null}
            </Pressable>
          ))}

          <T v="muted">Falar com a central</T>
          {!uid ? (
            <>
              <T v="small">Entre com o seu telefone para mandar uma mensagem à central e ver a resposta aqui.</T>
              <Button label="Entrar" onPress={() => go("/entrar")} />
            </>
          ) : (
            <>
              {tickets.map((t) => (
                <View key={t.id} style={s.ticket}>
                  <T v="body">{helpSubjectShort(t.subject).replace(/\s*\(tela [^)]*\)$/, "").replace(/^Cliente · /, "")}</T>
                  {t.body ? <T v="small" lines={2}>{t.body}</T> : null}
                  <T v="small" style={{ color: t.reply ? theme.accentText : theme.muted }}>{helpStatusText(t)}</T>
                </View>
              ))}
              {msg ? <T v={msg.ok ? "small" : "accent"}>{msg.text}</T> : null}
              {writing ? (
                <>
                  {CUSTOMER_GENERAL_HELP.map(([k, label]) => (
                    <Pressable key={k} onPress={() => setCategory(k)} accessibilityRole="radio" accessibilityState={{ selected: category === k }}
                      style={[s.option, category === k && s.optionOn]}>
                      <T v="body">{label}</T>
                    </Pressable>
                  ))}
                  <TextInput value={text} onChangeText={setText} maxLength={1000} multiline placeholder="Conte para a gente" placeholderTextColor={theme.muted}
                    accessibilityLabel="Sua mensagem para a central" style={s.input} />
                  <Button label="Enviar para a central" busy={busy} disabled={!category || text.trim().length < 5} onPress={() => void send()} />
                  <Button secondary label="Voltar" onPress={() => setWriting(false)} />
                </>
              ) : <Button secondary label="Escrever para a central" onPress={() => { setWriting(true); setMsg(null); }} />}
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  tab: { position: "absolute", right: 16, bottom: 84, width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center",
    backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line,
    shadowColor: "#1B1B1F", shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: { maxHeight: "86%", backgroundColor: theme.background, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 10 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  order: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.tint, borderRadius: 16, padding: 14 },
  assistant: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.inverse, borderRadius: 16, padding: 14 },
  assistantIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.accent, alignItems: "center", justifyContent: "center" },
  faq: { backgroundColor: theme.surface, borderRadius: 14, padding: 12, gap: 6 },
  ticket: { backgroundColor: theme.surface, borderRadius: 14, padding: 12, gap: 4 },
  option: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, backgroundColor: theme.surface },
  optionOn: { borderColor: theme.accent, backgroundColor: theme.tint },
  input: { minHeight: 90, borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: 12, color: theme.text, backgroundColor: theme.surface, textAlignVertical: "top" },
});
