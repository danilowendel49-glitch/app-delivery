#!/usr/bin/env bash
# Baixa a última montagem de teste do Expo e abre num celular Android simulado, para saber se o app fecha sozinho.
# Uso: scripts/abrir-app-android.sh baixar|abrir empresarial|cliente
set -euo pipefail
cd "$(dirname "$0")/.."
CONTA="${CONTA_EXPO:-reinaldocharless-team}"
case "$2" in
  empresarial) pasta=parceiro; pacote=com.appdelivery.empresarial ;;
  cliente) pasta=cliente; pacote=com.appdelivery.cliente ;;
  *) echo "App desconhecido: $2"; exit 2 ;;
esac
mkdir -p saida

if [ "$1" = baixar ]; then
  cd "apps/$pasta"
  eas init --account "$CONTA" --force --non-interactive
  eas build:list --platform android --status finished --limit 1 --json --non-interactive > /tmp/montagem.json
  echo "Montagem: $(jq -r '.[0].id' /tmp/montagem.json) ($(jq -r '.[0].gitCommitHash' /tmp/montagem.json))"
  curl -fsSL "$(jq -r '.[0].artifacts | .applicationArchiveUrl // .buildUrl' /tmp/montagem.json)" -o /tmp/app.apk
  exit 0
fi

adb install -r -g /tmp/app.apk
adb logcat -c
adb shell monkey -p "$pacote" -c android.intent.category.LAUNCHER 1 >/dev/null
sleep "${ESPERA:-45}"
adb exec-out screencap -p > saida/tela.png || true
adb logcat -d > saida/registro.txt
adb logcat -d -b crash > saida/erro.txt
echo "::group::Erros do app"
cat saida/erro.txt | head -120
grep -E "ReactNativeJS|AndroidRuntime|SoLoader|FATAL" saida/registro.txt | head -80 || true
echo "::endgroup::"
if grep -q "$pacote" saida/erro.txt || ! adb shell pidof "$pacote"; then
  echo "::error::O app $2 fechou sozinho ao abrir."
  exit 1
fi
echo "O app $2 abriu e continua aberto."
