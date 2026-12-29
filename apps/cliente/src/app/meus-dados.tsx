// Meus dados (LGPD, art. 18): ver e corrigir o cadastro, ver o que foi aceito (mudar é em Notificações) e baixar uma cópia de tudo.
import { formatPhoneBR, isValidEmail, maskCPF } from "@app/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { RequireLogin } from "../components/require-login";
import { Button, Field, Loading, T, ScreenHeader } from "../components/ui";
import { useSession } from "../lib/session";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";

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
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);

  // Recarrega ao voltar de Notificações, sem apagar o que está sendo digitado aqui
  const loaded = useRef<Profile | null>(null);
  useFocusEffect(useCallback(() => {
    if (!uid) return;
    let active = true;
    supabase.from("profiles").select(COLUMNS).eq("id", uid).single().then(({ data }) => {
      if (!active || !data) return;
      const old = loaded.current;
      loaded.current = data as Profile;
      setP(data as Profile);
      // O e-mail pode ter sido escrito em Notificações: só troca o campo que a pessoa não mexeu aqui
      setName((v) => (!old || v === (old.full_name ?? "") ? data.full_name ?? "" : v));
      setEmail((v) => (!old || v === (old.email ?? "") ? data.email ?? "" : v));
    });
    return () => {
      active = false;
    };
  }, [uid]));

  if (!uid || !p) return <Loading />;

  const update = async (patch: Partial<Profile>, ok: string) => {
    setBusy(true);
    setMsg(null);
    const { data, error } = await supabase.from("profiles").update(patch).eq("id", uid).select(COLUMNS).single();
    setBusy(false);
    if (error || !data) return setMsg("Não deu para salvar. Tente de novo.");
    setP(data as Profile);
    setMsg(ok);
  };

  const saveProfile = () => {
    const n = name.trim().replace(/\s+/g, " ");
    const e = email.trim().toLowerCase();
    if (n.length < 3) return setMsg("Escreva seu nome completo");
    if (e && !isValidEmail(e)) return setMsg("E-mail inválido");
    if (!e && p.marketing_email_consent) return setMsg("Desligue as promoções por e-mail em Notificações antes de apagar o e-mail");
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
      <ScreenHeader title="Meus dados" fallback="/perfil" />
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
          <Info label="Promoções no celular e no WhatsApp" value={p.marketing_consent ? "Ligadas" : "Desligadas"} />
          <Info label="Promoções por e-mail" value={p.marketing_email_consent ? `Ligadas${p.marketing_email_consent_at ? ` desde ${day.format(new Date(p.marketing_email_consent_at))}` : ""}` : "Desligadas"} />
          <Pressable style={{ minHeight: 44, justifyContent: "center" }} onPress={() => router.push("/notificacoes")} accessibilityRole="link"><T v="accent">Mudar em Notificações</T></Pressable>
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
            <Pressable style={{ minHeight: 44, justifyContent: "center" }} onPress={() => router.push("/enderecos?gerenciar=1")} accessibilityRole="link"><T v="accent">Meus endereços</T></Pressable>
            <Pressable style={{ minHeight: 44, justifyContent: "center" }} onPress={() => router.push("/perfil")} accessibilityRole="link"><T v="accent">Perfil</T></Pressable>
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

export default function MeusDadosScreen() {
  return (
    <RequireLogin next="/meus-dados">
      <MeusDados />
    </RequireLogin>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10 },
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
  divider: { height: 1, backgroundColor: theme.line },
});
