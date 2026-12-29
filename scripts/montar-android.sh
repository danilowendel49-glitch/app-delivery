#!/usr/bin/env bash
# Monta no Expo (EAS) o arquivo de instalação do Android (.apk) de teste de um ou dos dois apps.
# Uso: scripts/montar-android.sh cliente|parceiro [...]
# Precisa de: EXPO_TOKEN, SUPABASE_ACCESS_TOKEN e SUPABASE_PROJECT_ID (banco da demonstração), eas, jq, curl.
# Não publica nada em loja. O app instalado usa o mesmo banco da demonstração, com os botões de entrada dela.
set -euo pipefail
cd "$(dirname "$0")/.."

CONTA="${CONTA_EXPO:-reinaldocharless-team}"
RESUMO="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
INTERVALO="${INTERVALO:-60}"   # segundos entre uma consulta e outra
TENTATIVAS="${TENTATIVAS:-100}"
trabalho=$(mktemp -d)
trap 'rm -rf "$trabalho"' EXIT

nome() { [ "$1" = cliente ] && echo "App do cliente" || echo "App empresarial"; }

# Só a chave PÚBLICA do banco (a mesma que já vai no site da demonstração). A chave de serviço nunca é usada aqui.
url="https://${SUPABASE_PROJECT_ID}.supabase.co"
publica=$(curl -fsS -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_ID/api-keys" \
  | jq -r '([.[] | select(.name == "anon")] + [.[] | select(.type == "publishable")])[0].api_key // empty')
[ -n "$publica" ] || { echo "::error::Não achei a chave pública do banco da demonstração."; exit 1; }

# 1. Cria (ou reencontra) o projeto no Expo, guarda o endereço do banco e pede a montagem
for app in "$@"; do
  echo "::group::$(nome "$app"): pedido de montagem"
  (
    cd "apps/$app"
    eas init --account "$CONTA" --force --non-interactive
    eas env:set preview --name EXPO_PUBLIC_SUPABASE_URL --value "$url" --visibility plaintext --non-interactive
    eas env:set preview --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "$publica" --visibility plaintext --non-interactive
    eas build --platform android --profile preview --non-interactive --no-wait --json > "$trabalho/$app.pedido.json"
  )
  id=$(jq -r '.[0].id' "$trabalho/$app.pedido.json")
  slug=$(jq -r '.[0].app.slug' "$trabalho/$app.pedido.json")
  echo "$id" > "$trabalho/$app.id"
  echo "https://expo.dev/accounts/$CONTA/projects/$slug/builds/$id" > "$trabalho/$app.link"
  echo "$(nome "$app"): $(cat "$trabalho/$app.link")"
  echo "::endgroup::"
done

# 2. Espera cada montagem e escreve o resultado no resumo
falhou=0
for app in "$@"; do
  id=$(cat "$trabalho/$app.id"); link=$(cat "$trabalho/$app.link"); estado=""
  for _ in $(seq 1 "$TENTATIVAS"); do
    (cd "apps/$app" && eas build:view "$id" --json) > "$trabalho/$app.json" || echo '{}' > "$trabalho/$app.json"
    estado=$(jq -r '.status // "?"' "$trabalho/$app.json")
    echo "$(date +%H:%M) $(nome "$app"): $estado"
    case "$estado" in FINISHED|ERRORED|CANCELED) break ;; esac
    sleep "$INTERVALO"
  done
  {
    echo "## $(nome "$app")"
    case "$estado" in
      FINISHED)
        echo "Pronto. Abra no celular Android para instalar: $link"
        apk=$(jq -r '.artifacts.applicationArchiveUrl // .artifacts.buildUrl // empty' "$trabalho/$app.json")
        assinador=$(find "${ANDROID_HOME:-/nada}/build-tools" -name apksigner 2>/dev/null | sort -V | tail -1 || true)
        if [ -n "$apk" ] && [ -n "$assinador" ] && curl -fsSL "$apk" -o "$trabalho/$app.apk"; then
          # Impressão digital pública do app: é ela que prende a chave do Google Maps a este aplicativo
          "$assinador" verify --print-certs "$trabalho/$app.apk" | sed -n 's/.*SHA-1 digest: /SHA-1: /p' | head -1 || true
          echo "Tamanho: $(du -m "$trabalho/$app.apk" | cut -f1) MB"
        fi ;;
      ERRORED|CANCELED)
        echo "A montagem falhou: $(jq -r '.error.message // "sem motivo informado"' "$trabalho/$app.json")"
        echo "Detalhes: $link" ;;
      *) echo "Ainda na fila do Expo quando este trabalho parou de esperar. Acompanhe em: $link" ;;
    esac
  } | tee -a "$RESUMO"
  if [ "$estado" = ERRORED ] || [ "$estado" = CANCELED ]; then
    falhou=1
    echo "::group::Fim do registro da montagem"
    for u in $(jq -r '.logFileUrls[]? // empty' "$trabalho/$app.json"); do
      curl -fsSL --compressed "$u" | jq -rR 'fromjson? | .msg // empty' | tail -150 || true
    done
    echo "::endgroup::"
  fi
done
exit "$falhou"
