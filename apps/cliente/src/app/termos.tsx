// Termos de uso e política de privacidade. TEXTO PROVISÓRIO: o texto final vem do advogado
// (briefing seção 26). Quando ele chegar, troque aqui e mude a versão em app.terms_version()
// numa migração nova, para todo cliente aceitar de novo.
import { BRAND_NAME } from "@app/shared";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Icon, T } from "../components/ui";
import { theme } from "../theme";

const SECTIONS: [string, string][] = [
  ["O que o app faz", `O ${BRAND_NAME} liga você às lojas da sua cidade. O pedido é preparado pela loja e entregue por um entregador parceiro ou pelo motoboy da loja.`],
  ["Seus dados", "Pedimos só o necessário: celular para entrar, nome para a loja e o entregador, endereço para a entrega. CPF e e-mail só quando a forma de pagamento exige."],
  ["Quem vê o quê", "A loja vê seu nome, os itens e o endereço do pedido, mas não vê seu telefone. O entregador vê seu nome e o endereço só durante a entrega. Ninguém vê seu CPF."],
  ["Propaganda", "Promoções por e-mail ou notificação só se você ligar. Dá para desligar quando quiser, em Perfil > Meus dados."],
  ["Pagamento", "Pix e cartão pelo app são feitos pelo banco parceiro. Os dados do cartão ficam com ele, não com o app."],
  ["Ver e baixar seus dados", "Em Perfil > Meus dados você vê e corrige o cadastro, baixa uma cópia de tudo e apaga o CPF."],
  ["Para onde vai seu dinheiro", "Em cada pedido o app mostra quanto fica com a loja, com o entregador e com a plataforma."],
  ["Excluir a conta", "No Perfil você pode excluir a conta. Os dados dos pedidos ficam guardados pelo prazo que a lei pede. O resto é apagado."],
];

export default function Termos() {
  return (
    <SafeAreaView style={s.screen}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} accessibilityRole="button" accessibilityLabel="Voltar" hitSlop={12}>
          <Icon name="arrow-back" />
        </Pressable>
        <T v="h2">Termos e privacidade</T>
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
        <View style={s.draft}>
          <T v="title" style={{ color: "#8A5A00" }}>Texto provisório</T>
          <T v="body">Este é um resumo para os testes. O texto oficial dos termos e da política de privacidade ainda vai ser escrito pelo advogado.</T>
        </View>
        {SECTIONS.map(([title, text]) => (
          <View key={title} style={s.card}>
            <T v="title">{title}</T>
            <T v="body" style={{ fontSize: 15, lineHeight: 22 }}>{text}</T>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.background },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: theme.surface },
  draft: { backgroundColor: theme.warnSoft, borderRadius: 16, padding: 14, gap: 4 },
  card: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, gap: 6 },
});
