// Avisos da cidade na tela inicial (lote 7): feriado de hoje com bloqueio de entrega e o botão
// para entrar no grupo de WhatsApp da cidade. Só aparecem quando a cidade configurou.
import { holidayNotice, whatsappGroupLink } from "@app/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme } from "../theme";
import { Icon, T } from "./ui";

type Info = { holiday: { name: string; block: string } | null; whatsapp_group_url: string | null; store_order_mode?: string; ai_assistant?: boolean };

export function useCityInfo(cityId: string | undefined) {
  const [info, setInfo] = useState<Info | null>(null);
  useFocusEffect(useCallback(() => {
    if (!cityId) return;
    let active = true;
    void supabase.rpc("city_app_info", { city: cityId }).then(({ data }) => { if (active) setInfo((data as unknown as Info) ?? null); });
    return () => { active = false; };
  }, [cityId]));
  return info;
}

export function HolidayCallout({ info }: { info: Info | null }) {
  const text = holidayNotice(info?.holiday);
  if (!text) return null;
  return (
    <View style={s.holiday} accessibilityRole="alert">
      <Icon name="calendar-outline" color="#B45309" size={22} />
      <T style={{ flex: 1, color: "#1B1B1F" }}>{text}</T>
    </View>
  );
}

/** Fora do horário do app na cidade (a cidade define): avisa quando volta, em vez de só mostrar tudo fechado. */
export function CityClosedCallout({ cityId }: { cityId: string | undefined }) {
  const [state, setState] = useState<{ open: boolean; opens_today_at?: string | null } | null>(null);
  useFocusEffect(useCallback(() => {
    if (!cityId) return;
    let active = true;
    const load = () => supabase.rpc("city_open_now", { city: cityId }).then(({ data }) => { if (active) setState((data as unknown as { open: boolean; opens_today_at?: string | null }) ?? null); });
    void load();
    const t = setInterval(load, 60_000);
    return () => { active = false; clearInterval(t); };
  }, [cityId]));
  if (!state || state.open) return null;
  return (
    <View style={s.holiday} accessibilityRole="alert">
      <Icon name="time-outline" color="#B45309" size={22} />
      <T style={{ flex: 1, color: "#1B1B1F" }}>{state.opens_today_at
        ? `O app está fechado agora na cidade. Abre hoje às ${state.opens_today_at}. Dá para ver as lojas e, onde a loja aceita, agendar.`
        : "O app está fechado agora na cidade. Volta no próximo horário de funcionamento. Dá para ver as lojas e, onde a loja aceita, agendar."}</T>
    </View>
  );
}

export function WhatsappGroupCallout({ info }: { info: Info | null }) {
  const link = whatsappGroupLink(info?.whatsapp_group_url);
  if (!link) return null;
  return (
    <Pressable style={s.group} onPress={() => void Linking.openURL(link)} accessibilityRole="link" accessibilityLabel="Entrar no grupo de promoções no WhatsApp">
      <Icon name="logo-whatsapp" color="#15803D" size={24} />
      <View style={{ flex: 1 }}>
        <T v="title" style={{ color: "#1B1B1F" }}>Grupo de promoções</T>
        <T v="small" lines={2} style={{ color: "#3F3F46" }}>Entre no grupo da cidade no WhatsApp e fique sabendo das ofertas.</T>
      </View>
      <Icon name="chevron-forward" size={18} color="#1B1B1F" />
    </Pressable>
  );
}

const s = StyleSheet.create({
  holiday: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: theme.warnSoft, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: theme.dark ? theme.line : "#FDE68A" },
  group: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: theme.successSoft, borderRadius: 16, padding: 14, minHeight: 64, borderWidth: 1, borderColor: theme.dark ? theme.line : "#BBF7D0" },
});
