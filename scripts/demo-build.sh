#!/usr/bin/env bash
# Monta a demonstração num endereço só (usado pela Vercel):
#   /            painéis (loja, cidade, rede) e a página da demonstração
#   /app/        app do cliente (versão web)
#   /parceiro/   app do entregador (versão web)
set -euo pipefail
cd "$(dirname "$0")/.."

# Os apps usam as mesmas chaves públicas dos painéis (só a URL e a chave pública do Supabase).
export EXPO_PUBLIC_SUPABASE_URL="${EXPO_PUBLIC_SUPABASE_URL:-${NEXT_PUBLIC_SUPABASE_URL:-}}"
export EXPO_PUBLIC_SUPABASE_ANON_KEY="${EXPO_PUBLIC_SUPABASE_ANON_KEY:-${NEXT_PUBLIC_SUPABASE_ANON_KEY:-}}"
export EXPO_PUBLIC_GOOGLE_MAPS_API_KEY="${EXPO_PUBLIC_GOOGLE_MAPS_API_KEY:-${NEXT_PUBLIC_GOOGLE_MAPS_API_KEY:-}}"
export EXPO_PUBLIC_SENTRY_DSN="${EXPO_PUBLIC_SENTRY_DSN:-${NEXT_PUBLIC_SENTRY_DSN:-}}"
export NEXT_PUBLIC_DEMO=1 EXPO_PUBLIC_DEMO=1 EXPO_OFFLINE=1 CI=1

if [ -z "$EXPO_PUBLIC_SUPABASE_URL" ]; then
  echo "Falta NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY (veja o README, seção Demonstração)." >&2
  exit 1
fi

public=apps/paineis/public
rm -rf "$public/app" "$public/parceiro"
mkdir -p "$public"

(cd apps/cliente && EXPO_BASE_URL=/app npx expo export --platform web --output-dir dist-demo --clear)
(cd apps/parceiro && EXPO_BASE_URL=/parceiro npx expo export --platform web --output-dir dist-demo --clear)
mv apps/cliente/dist-demo "$public/app"
mv apps/parceiro/dist-demo "$public/parceiro"

# Cada app vira um aplicativo instalável (ícone próprio, janela sem a barra do navegador).
# O manifesto, os ícones e o botão "Instalar" ficam em apps/paineis/public (manifestos/, icones/, instalar.js).
instalavel() { # instalavel <pasta> <id do manifesto> <cor da barra>
  local tags="<link rel=\"manifest\" href=\"/manifestos/$2.webmanifest\"><link rel=\"apple-touch-icon\" href=\"/icones/$2-192.png\"><meta name=\"theme-color\" content=\"$3\"><meta name=\"apple-mobile-web-app-capable\" content=\"yes\"><script src=\"/instalar.js\" defer></script>"
  sed -i "s|</head>|${tags}</head>|" "$1/index.html"
  grep -q "manifestos/$2" "$1/index.html" || { echo "Não consegui ligar o app $2 como instalável." >&2; exit 1; }
}
instalavel "$public/app" cliente "#E8461A"

# O app do cliente também é o site para pedir pelo computador: página em português, com descrição
# para o Google e para a prévia do link no WhatsApp (no modo "single" o Expo não usa o +html.tsx).
sed -i 's|<html lang="en">|<html lang="pt-BR">|' "$public/app/index.html" "$public/parceiro/index.html"
sed -i 's|</head>|<meta name="description" content="Peça das lojas da sua cidade pelo celular ou pelo computador e acompanhe a entrega ao vivo."></head>|' "$public/app/index.html"
instalavel "$public/parceiro" entregador "#16171B"

pnpm --filter @app/paineis build
