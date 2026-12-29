import { formatBRL } from "@app/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { supabase } from "../lib/supabase";
import { theme, radius } from "../theme";
import { Icon, T } from "./ui";

type Split = {
  total_cents: number; store_cents: number; has_courier: boolean; own_delivery: boolean;
  courier_cents: number | null; courier_pending: boolean; platform_cents: number; platform_paid_cents: number;
};

/** "Para onde vai seu dinheiro": quanto do pedido fica com a loja, com o entregador e com a plataforma. */
export function MoneySplit({ orderId, version, storeName, paid }: {
  orderId: string; version: number; storeName: string;
  /** Já pagou? Dinheiro e maquininha só são pagos quando o pedido chega */
  paid: boolean;
}) {
  const [split, setSplit] = useState<Split | null>(null);

  useEffect(() => {
    let active = true;
    supabase.rpc("my_order_split", { order_id: orderId }).then(({ data }) => {
      if (active && data) setSplit(data as unknown as Split);
    });
    return () => {
      active = false;
    };
  }, [orderId, version]);

  if (!split) return null;
  return (
    <View style={s.card}>
      <T v="title">Para onde vai seu dinheiro</T>
      <Part icon="storefront-outline" label={storeName} hint={split.own_delivery ? "Produtos e entrega (motoboy da loja)" : "Produtos"} value={formatBRL(split.store_cents)} />
      {split.has_courier ? (
        <Part icon="bicycle-outline" label="Entregador" hint={split.courier_pending ? "Definido quando um entregador aceitar" : "Ganho por esta entrega"}
          value={split.courier_cents == null ? "A definir" : formatBRL(split.courier_cents)} />
      ) : null}
      {/* Quando a plataforma pagou descontos do próprio bolso, a parte dela é negativa: assim as três partes somam o total pago */}
      <Part icon="phone-portrait-outline" label="Plataforma"
        hint={split.platform_paid_cents > 0 ? "Pagou do próprio bolso (descontos, cashback ou bônus)" : split.courier_pending ? "Inclui a parte do entregador, até ele aceitar" : "Serviço do app e custos de pagamento"}
        value={split.platform_paid_cents > 0 ? `− ${formatBRL(split.platform_paid_cents)}` : formatBRL(split.platform_cents)} />
      <View style={s.divider} />
      <View style={s.row}>
        <T v="title" style={{ flex: 1 }}>{paid ? "Total que você pagou" : "Total que você vai pagar"}</T>
        <T v="title">{formatBRL(split.total_cents)}</T>
      </View>
      {split.platform_paid_cents > 0 ? (
        <T v="small">Neste pedido a plataforma colocou {formatBRL(split.platform_paid_cents)} do próprio bolso (descontos, cashback ou bônus do entregador).</T>
      ) : null}
      <T v="small">Gorjeta, quando você dá, vai inteira para o entregador e não entra nesta conta.</T>
    </View>
  );
}

function Part({ icon, label, hint, value }: { icon: React.ComponentProps<typeof Icon>["name"]; label: string; hint: string; value: string }) {
  return (
    <View style={s.row}>
      <View style={s.icon}><Icon name={icon} size={18} color={theme.accent} /></View>
      <View style={{ flex: 1 }}>
        <T v="body" lines={1}>{label}</T>
        <T v="small">{hint}</T>
      </View>
      <T v="body">{value}</T>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: theme.surface, borderRadius: radius.lg, padding: 14, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 34, height: 34, borderRadius: radius.sm, backgroundColor: theme.tint, alignItems: "center", justifyContent: "center" },
  divider: { height: 1, backgroundColor: theme.line },
});
