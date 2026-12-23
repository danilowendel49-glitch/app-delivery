// Tela do pedido na ilha dinâmica e na tela de bloqueio do iPhone ("Atividade ao Vivo").
// O expo-widgets transforma esta função em SwiftUI no build do app (EAS). Ela roda fora do app,
// então tudo que ela usa precisa estar dentro dela: nada de constantes de fora, nada de conta de hora.
// Os textos já chegam prontos (packages/shared/src/live-order.ts e app.order_live_props no banco).
import { HStack, Image, ProgressView, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import { font, foregroundStyle, padding, tint } from "@expo/ui/swift-ui/modifiers";
import type { LiveOrderProps } from "@app/shared";
import { createLiveActivity, type LiveActivityEnvironment } from "expo-widgets";

/** Mesmo nome que a função pedido-ao-vivo do servidor usa (ACTIVITY_NAME). */
export const LIVE_ACTIVITY_NAME = "PedidoAoVivo";

function PedidoAoVivo(p: LiveOrderProps, env: LiveActivityEnvironment) {
  "widget";
  const accent = "#E8461A";
  const text = env.colorScheme === "dark" ? "#FFFFFF" : "#1B1B1F";
  const muted = env.colorScheme === "dark" ? "#B5B5BD" : "#6B6B75";
  const color = p.cancelled ? "#C62828" : accent;
  const progress = p.steps > 0 ? p.step / p.steps : 1;
  // Apagado quando o iPhone acha que a informação ficou velha (sem notícia há 1 hora)
  const stale = env.isStale === true;

  const head = (
    <HStack spacing={8}>
      <Image systemName={p.icon as never} color={color} size={18} />
      <Text modifiers={[font({ size: 13, weight: "semibold" }), foregroundStyle(muted)]}>{`${p.store} · #${p.number}`}</Text>
      <Spacer />
    </HStack>
  );

  // Etapa à esquerda; à direita "Chega entre" com a hora embaixo (cabe no iPhone pequeno)
  const main = (
    <HStack alignment="bottom">
      <Text modifiers={[font({ size: 20, weight: "bold" }), foregroundStyle(text)]}>{p.title}</Text>
      <Spacer />
      {p.eta ? (
        <VStack alignment="trailing" spacing={0}>
          <Text modifiers={[font({ size: 12 }), foregroundStyle(muted)]}>{p.etaLabel}</Text>
          <Text modifiers={[font({ size: 16, weight: "bold" }), foregroundStyle(color)]}>{p.eta}</Text>
        </VStack>
      ) : null}
    </HStack>
  );

  const bar = p.steps > 0 ? <ProgressView value={progress} modifiers={[tint(color)]} /> : null;

  const detail = (
    <Text modifiers={[font({ size: 13 }), foregroundStyle(muted)]}>
      {stale ? "Abra o app para ver o andamento." : p.detail}
    </Text>
  );

  // Na ilha fechada: à esquerda o símbolo da etapa, à direita a hora que chega (ou a etapa, quando acabou)
  const shortEta = p.eta ? p.eta.split(" ")[0] : p.title;

  return {
    banner: (
      <VStack alignment="leading" spacing={8} modifiers={[padding({ all: 16 })]}>
        {head}
        {main}
        {bar}
        {detail}
      </VStack>
    ),
    compactLeading: <Image systemName={p.icon as never} color={color} size={16} />,
    compactTrailing: (
      <Text modifiers={[font({ size: 14, weight: "semibold" }), foregroundStyle(color)]}>{shortEta}</Text>
    ),
    minimal: <Image systemName={p.icon as never} color={color} size={16} />,
    expandedLeading: (
      <HStack spacing={6} modifiers={[padding({ leading: 4 })]}>
        <Image systemName={p.icon as never} color={color} size={20} />
        <Text modifiers={[font({ size: 14, weight: "semibold" }), foregroundStyle("#FFFFFF")]}>{p.store}</Text>
      </HStack>
    ),
    expandedTrailing: p.eta ? (
      <Text modifiers={[font({ size: 14, weight: "bold" }), foregroundStyle(accent), padding({ trailing: 4 })]}>{p.eta}</Text>
    ) : null,
    expandedBottom: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ horizontal: 4, bottom: 4 })]}>
        <Text modifiers={[font({ size: 18, weight: "bold" }), foregroundStyle("#FFFFFF")]}>{p.title}</Text>
        {bar}
        <Text modifiers={[font({ size: 12 }), foregroundStyle("#B5B5BD")]}>
          {stale ? "Abra o app para ver o andamento." : p.detail}
        </Text>
      </VStack>
    ),
  };
}

export const PedidoAoVivoActivity = createLiveActivity<LiveOrderProps>(LIVE_ACTIVITY_NAME, PedidoAoVivo);
export const liveActivitiesAvailable = true;
