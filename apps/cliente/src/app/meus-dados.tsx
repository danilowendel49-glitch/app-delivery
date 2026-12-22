// Meus dados (LGPD, art. 18): ver e corrigir o cadastro, ligar e desligar cada aceite e baixar uma cópia de tudo.
import { formatPhoneBR, isValidEmail, maskCPF } from "@app/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../components/require-login";
import { Button, Field, Icon, Loading, T } from "../components/ui";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";

type Profile = {
  full_name: string | null; cpf: string | null; email: string | null; birth_date: string | null;
  marketing_consent: boolean; marketing_email_consent: boolean; marketing_email_consent_at: string | null;
  terms_accepted_at: string | null; terms_version: string | null; created_at: string;
};
const COLUMNS = "full_name, cpf, email, birth_date, marketing_consent, marketing_email_consent, marketing_email_consent_at, terms_accepted_at, terms_version, created_at";
const day = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

function MeusDados() {
  const { session, refreshSignup } = useSession();
  const uid = session?.user.id;
  const [p, setP] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [consentMsg, setConsentMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    supabase.from("profiles").select(COLUMNS).eq("id", uid).single().then(({ data }) => {
      if (!active || !data) return;
      setP(data as Profile);
      setName(data.full_name ?? "");
      setEmail(data.email ?? "");
    });
    return () => {
      active = false;
    };
  }, [uid]);

  if (!uid || !p) return <Loading />;

  const update = async (patch: Partial<Profile>, ok: string, say: (m: string | null) => void = setMsg) => {
    setBusy(true);
    setMsg(null);
    setConsentMsg(null);
    const { data, error } = await supabase.from("profiles").update(patch).eq("id", uid).select(COLUMNS).single();
    setBusy(false);
    if (error || !data) return say("Não deu para salvar. Tente de novo.");
    setP(data as Profile);
    say(ok);
  };

  const saveProfile = () => {
    const n = name.trim().replace(/\s+/g, " ");
    const e = email.trim().toLowerCase();
    if (n.length < 3) return setMsg("Escreva seu nome completo");
    if (e && !isValidEmail(e)) return setMsg("E-mail inválido");
    if (!e && p.marketing_email_consent) return setMsg("Desligue as promoções por e-mail antes de apagar o e-mail");
    void update({ full_name: n, email: e || null }, "Cadastro atualizado.").then(() => refreshSignup());
  };

  const download = async () => {
    setDownloading(true);
    setDownloadMsg(null);
    const { data, error } = await supabase.rpc("my_data_export");
    setDownloading(false);
    if (error || !data) return setDownloadMsg("Não deu para montar a cópia agora. Tente de novo.");
    const text = JSON.stringify(data, null, 2);
    try {
      if (Platform.OS === "web") {
        const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = "meus-dados.json";
        a.click();
        URL.revokeObjectURL(url);
        setDownloadMsg("Arquivo meus-dados.json baixado.");
      } else {
        await Share.share({ title: "Meus dados", message: text });
        setDownloadMsg("Cópia pronta. Guarde em um lugar seguro: ela tem seus dados pessoais.");
      }
    } catch {
      setDownloadMsg("Não deu para salvar a cópia neste aparelho.");
    }
  };

  const changed = name.trim() !== (p.full_name ?? "") || email.trim().toLowerCase() !== (p.email ?? "");
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/perfil"))} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12}>
          <Icon name="arrow-back" />
        </Pressable>
        <T v="h2">Meus dados</T>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View style={s.card}>
          <T v="title">Meu cadastro</T>
          <Field label="Nome completo" value={name} onChange={setName} />
          <Field label="E-mail (opcional)" value={email} onChange={setEmail} keyboard="email-address" placeholder="voce@exemplo.com" />
          <Info label="Celular" value={session?.user.phone ? formatPhoneBR(`+${session.user.phone}`) : "Sem celular"} hint="Para trocar o celular, use o Perfil." />
          <Info label="CPF" value={p.cpf ? maskCPF(p.cpf) : "Não informado"} />
          {p.cpf ? (
            <Pressable onPress={() => void update({ cpf: null }, "CPF apagado. Se uma loja ou o pagamento pedir, você informa de novo.")} accessibilityRole="button" hitSlop={8}>
              <T v="accent">Apagar meu CPF</T>
            </Pressable>
          ) : null}
          <Info label="Conta criada em" value={day.format(new Date(p.created_at))} />
          {msg ? <T v="small" style={{ color: theme.text }}>{msg}</T> : null}
          {changed ? <Button label="Salvar" onPress={saveProfile} busy={busy} /> : null}
        </View>

        <View style={s.card}>
          <T v="title">O que eu aceitei</T>
          <Toggle title="Promoções por notificação" on={p.marketing_consent} busy={busy}
            text={p.marketing_consent ? "Ligado. Avisos do seu pedido chegam de qualquer jeito." : "Desligado. Avisos do seu pedido continuam chegando."}
            onChange={(v) => void update({ marketing_consent: v }, v ? "Promoções por notificação ligadas." : "Promoções por notificação desligadas.", setConsentMsg)} />
          <Toggle title="Promoções por e-mail" on={p.marketing_email_consent} busy={busy}
            text={p.marketing_email_consent ? `Ligado${p.marketing_email_consent_at ? ` desde ${day.format(new Date(p.marketing_email_consent_at))}` : ""}.` : p.email ? "Desligado." : "Desligado. Para ligar, informe um e-mail acima."}
            onChange={(v) => {
              if (v && !p.email) return setConsentMsg("Informe e salve um e-mail acima para receber promoções por e-mail");
              void update({ marketing_email_consent: v }, v ? "Promoções por e-mail ligadas." : "Promoções por e-mail desligadas.", setConsentMsg);
            }} />
          {consentMsg ? <T v="small" style={{ color: theme.text }}>{consentMsg}</T> : null}
          <View style={s.divider} />
          <Info label="Termos de uso e privacidade" value={p.terms_accepted_at ? `Aceitos em ${day.format(new Date(p.terms_accepted_at))}` : "Ainda não aceitos"}
            hint="O aceite dos termos vale enquanto a conta existir. Para retirar, exclua a conta no Perfil." />
          <Pressable onPress={() => router.push("/termos")} accessibilityRole="link" hitSlop={8}><T v="accent">Ler os termos</T></Pressable>
        </View>

        <View style={s.card}>
          <T v="title">Baixar uma cópia</T>
          <T v="small">A cópia traz seu cadastro, endereços, pedidos, avaliações, gorjetas, saldo e pedidos de ajuda. É a mesma informação que o app guarda sobre você.</T>
          <Button secondary label="Baixar meus dados" onPress={() => void download()} busy={downloading} />
          {downloadMsg ? <T v="small" style={{ color: theme.text }}>{downloadMsg}</T> : null}
        </View>

        <View style={s.card}>
          <T v="title">Apagar meus dados</T>
          <T v="small">Endereços você apaga em Meus endereços. Para apagar tudo, use Excluir minha conta, no fim do Perfil. Os dados dos pedidos ficam guardados pelo prazo que a lei pede.</T>
          <View style={{ flexDirection: "row", gap: 16 }}>
            <Pressable onPress={() => router.push("/enderecos")} accessibilityRole="link" hitSlop={8}><T v="accent">Meus endereços</T></Pressable>
            <Pressable onPress={() => router.push("/perfil")} accessibilityRole="link" hitSlop={8}><T v="accent">Perfil</T></Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Info({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <View style={s.line}><T v="muted">{label}</T><T v="body" style={{ flexShrink: 1, textAlign: "right" }}>{value}</T></View>
      {hint ? <T v="small">{hint}</T> : null}
    </View>
  );
}

function Toggle({ title, text, on, busy, onChange }: { title: string; text: string; on: boolean; busy: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable style={s.toggle} onPress={() => { if (!busy) onChange(!on); }} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={title}>
      <View style={{ flex: 1 }}>
        <T v="body">{title}</T>
        <T v="small">{text}</T>
      </View>
      <View style={[s.track, on && s.trackOn]}><View style={[s.knob, on && s.knobOn]} /></View>
    </Pressable>
  );
}

export default function MeusDadosScreen() {
  return (
    <RequireLogin next="/meus-dados">
      <MeusDados />
    </RequireLogin>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.surface },
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 10 },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
  divider: { height: 1, backgroundColor: theme.line },
  toggle: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 },
  track: { width: 46, height: 28, borderRadius: 14, backgroundColor: theme.control, padding: 3 },
  trackOn: { backgroundColor: theme.accent },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: "#fff" },
  knobOn: { marginLeft: 18 },
});
