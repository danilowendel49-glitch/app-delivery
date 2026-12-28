// Impressora da loja por Bluetooth: procurar, escolher, imprimir teste e ligar a impressão automática.
import type { CodePage, StationMode } from "@app/shared";
import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorText, Icon, Loading, T } from "../components/ui";
import { BackHeader } from "../components/form";
import { bluetoothAvailable, classicAvailable, pairedPrinters, printBytes, scanPrinters, useSavedPrinter, type FoundPrinter, type SavedPrinter } from "../lib/printer";
import { testReceipt } from "../lib/receipt";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";

const WIDTHS: [32 | 48, string][] = [[32, "58 mm (pequena)"], [48, "80 mm (grande)"]];
const PAGES: [CodePage, string][] = [["cp850", "Padrão"], ["cp860", "Português (CP860)"], ["ascii", "Sem acentos"]];

export default function StorePrinter() {
  const { store } = useStore();
  const { printer, save } = useSavedPrinter();
  const [found, setFound] = useState<FoundPrinter[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Impressoras cadastradas no painel da loja (Caixa, Cozinha, Bar...)
  const [stations, setStations] = useState<{ id: string; name: string; mode: StationMode }[]>([]);
  useEffect(() => {
    if (!store) return;
    let active = true;
    void supabase.from("store_printers").select("id, name, mode").eq("store_id", store.id).eq("active", true).order("position")
      .then(({ data }) => { if (active) setStations((data ?? []) as { id: string; name: string; mode: StationMode }[]); });
    return () => { active = false; };
  }, [store]);

  if (store === null) return <Redirect href="/" />;
  if (!store || printer === undefined) return <Loading />;
  const available = bluetoothAvailable();

  const scan = async () => {
    setScanning(true);
    setError(null);
    setMsg(null);
    setFound([]);
    try {
      const list = await scanPrinters(setFound);
      if (list.length === 0) setError("Nenhum aparelho encontrado. Ligue a impressora, deixe perto do celular e procure de novo.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
    }
  };

  const paired = async () => {
    setScanning(true);
    setError(null);
    setMsg(null);
    try {
      const list = await pairedPrinters();
      setFound(list);
      if (list.length === 0) setError("Nenhum aparelho pareado. Pareie a impressora em Configurações > Bluetooth do celular (a senha costuma ser 0000 ou 1234) e volte aqui.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
    }
  };

  const update = async (patch: Partial<SavedPrinter>) => {
    if (!printer) return;
    await save({ ...printer, ...patch });
  };

  const test = async (p: SavedPrinter) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const target = await printBytes(p, testReceipt(store.name, p));
      // guarda por onde a impressora aceitou, para a próxima comanda sair mais rápido
      await save({ ...p, ...target });
      setMsg("Comanda de teste enviada. Confira se os acentos saíram certos.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const choose = async (f: FoundPrinter) => {
    const p: SavedPrinter = { id: f.id, name: f.name, kind: f.kind, width: printer?.width ?? 32, codePage: printer?.codePage ?? "cp850", autoPrint: printer?.autoPrint ?? true, station: printer?.station ?? null };
    await save(p);
    setFound(null);
    await test(p);
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.content}>
        <BackHeader title="Impressora" subtitle="Impressora térmica por Bluetooth, ligada a este celular" fallback="/loja/conta" />

        {!available ? (
          <Card style={{ gap: 6 }}>
            <T v="title">Só no app instalado</T>
            <T v="muted">A impressão por Bluetooth funciona no app [MARCA] Empresarial instalado no celular (Android ou iPhone). Pelo navegador, use o app de impressora no computador.</T>
          </Card>
        ) : null}

        {printer ? (
          <Card style={{ gap: 12 }}>
            <View style={s.row}>
              <Icon name="print-outline" color={theme.greenSoft} />
              <T v="title" style={{ flex: 1 }}>{printer.name}</T>
              <Chip label="Escolhida" tone="green" />
            </View>
            <T v="small">Tamanho do papel</T>
            <View style={s.row}>
              {WIDTHS.map(([w, label]) => (
                <Pressable key={w} accessibilityRole="button" accessibilityState={{ selected: printer.width === w }} onPress={() => update({ width: w })}>
                  <Chip label={label} tone={printer.width === w ? "accent" : "neutral"} />
                </Pressable>
              ))}
            </View>
            <T v="small">Acentos (troque se o teste sair com letras estranhas)</T>
            <View style={s.row}>
              {PAGES.map(([c, label]) => (
                <Pressable key={c} accessibilityRole="button" accessibilityState={{ selected: printer.codePage === c }} onPress={() => update({ codePage: c })}>
                  <Chip label={label} tone={printer.codePage === c ? "accent" : "neutral"} />
                </Pressable>
              ))}
            </View>
            {stations.length > 0 ? (
              <>
                <T v="small">Qual impressora da loja é esta? (cadastradas no painel, em Impressoras)</T>
                <View style={s.row}>
                  {stations.map((st) => (
                    <Pressable key={st.id} accessibilityRole="button" accessibilityState={{ selected: printer.station?.id === st.id }} onPress={() => update({ station: st })}>
                      <Chip label={`${st.name}${st.mode === "producao" ? " (preparo)" : ""}`} tone={printer.station?.id === st.id ? "accent" : "neutral"} />
                    </Pressable>
                  ))}
                  <Pressable accessibilityRole="button" accessibilityState={{ selected: !printer.station }} onPress={() => update({ station: null })}>
                    <Chip label="Pedido inteiro" tone={!printer.station ? "accent" : "neutral"} />
                  </Pressable>
                </View>
                <T v="small">{printer.station?.mode === "producao" ? "Sai só o que esta impressora prepara, sem preço e com letra grande." : "Sai a comanda completa, com preço, pagamento e endereço."}</T>
              </>
            ) : null}
            <Pressable accessibilityRole="switch" accessibilityState={{ checked: printer.autoPrint }} onPress={() => update({ autoPrint: !printer.autoPrint })} style={s.switchRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="title">Imprimir sozinho ao aceitar</T>
                <T v="small">Se a loja também usa o app de impressora no computador, deixe ligado só em um dos dois para não sair a comanda duas vezes.</T>
              </View>
              <Chip label={printer.autoPrint ? "Ligado" : "Desligado"} tone={printer.autoPrint ? "green" : "neutral"} />
            </Pressable>
            <Button label="Imprimir teste" busy={busy} disabled={!available} onPress={() => test(printer)} />
            <Button label="Esquecer esta impressora" kind="secondary" disabled={busy} onPress={() => { void save(null); setMsg(null); }} />
          </Card>
        ) : null}

        {msg ? <T v="body" style={{ color: theme.greenSoft }}>{msg}</T> : null}
        <ErrorText>{error}</ErrorText>

        <Button label={scanning ? "Procurando…" : printer ? "Trocar de impressora" : "Procurar impressora"} kind={printer ? "secondary" : "primary"}
          busy={scanning} disabled={!available || busy} onPress={scan} />
        {classicAvailable() ? (
          <Button label="Usar impressora já pareada (Bluetooth antigo)" kind="secondary" disabled={scanning || busy} onPress={paired} />
        ) : null}
        {found && found.length > 0 ? (
          <View style={{ gap: 8 }}>
            <T v="small">Toque na sua impressora (ela imprime um teste)</T>
            {found.map((f) => (
              <Card key={f.id} onPress={() => choose(f)} style={s.row}>
                <Icon name={f.printer ? "print-outline" : "bluetooth-outline"} color={f.printer ? theme.text : theme.muted} />
                <T v={f.printer ? "title" : "body"} style={{ flex: 1 }}>{f.name}</T>
                {f.kind === "classico" ? <Chip label="pareada" /> : null}
                {f.printer ? <Chip label="impressora" tone="gold" /> : null}
              </Card>
            ))}
          </View>
        ) : null}
        <T v="small">Ligue a impressora antes de procurar. As impressoras com Bluetooth novo (BLE) aparecem em “Procurar” sem parear. No Android, as que só têm o Bluetooth antigo precisam ser pareadas antes nas configurações do celular e aparecem em “Usar impressora já pareada”. No iPhone só funciona o Bluetooth novo.</T>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.surface2, borderRadius: radius.md, padding: 12 },
});
