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

pnpm --filter @app/paineis build
