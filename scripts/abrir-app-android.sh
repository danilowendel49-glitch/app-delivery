#!/usr/bin/env bash
# Baixa a última montagem de teste do Expo e abre num celular Android simulado, para saber se o app fecha sozinho.
# O celular simulado é x86_64: por isso o perfil "preview" do eas.json inclui essa arquitetura além das do celular.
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

# Toca no texto ou botão com este nome. Se não achar, só avisa: o que reprova o app é ele fechar sozinho.
tocar() {
  local nome="$1" caixa x1 y1 x2 y2
  for _ in 1 2 3 4; do
    adb shell rm -f /sdcard/tela.xml
    adb shell uiautomator dump /sdcard/tela.xml >/dev/null 2>&1 || true
    caixa=$(adb exec-out cat /sdcard/tela.xml 2>/dev/null | tr '>' '\n' | grep -E "(text|content-desc)=\"$nome\"" \
      | grep -oE 'bounds="\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]"' | tail -1 | grep -oE '[0-9]+' | tr '\n' ' ' || true)
    if [ -n "$caixa" ]; then
      read -r x1 y1 x2 y2 <<< "$caixa"
      adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
      echo "Toquei em: $nome"; return 0
    fi
    sleep 3
  done
  echo "::warning::Não achei \"$nome\" na tela do app $app"
}

# Toca num ponto da tela, em % da largura e da altura. O Início do entregador tem animação sem fim e o uiautomator não lê.
tocar_em() {
  local largura altura
  read -r largura altura <<< "$(adb shell wm size | tail -1 | grep -oE '[0-9]+x[0-9]+' | tr 'x' ' ')"
  adb shell input tap $((largura * $1 / 100)) $((altura * $2 / 100))
  echo "Toquei em: $3"
}

# Foto pequena dentro do registro, para quem não consegue baixar os arquivos da execução
mostrar_foto() {
  command -v convert >/dev/null || return 0
  echo "::group::foto $1"
  convert "saida/$1.png" -resize 360x -quality 60 jpg:- | base64 -w 4000 | sed "s/^/FOTO $1 /" || true
  echo "::endgroup::"
}

# Guarda a foto da tela e para tudo se o app tiver fechado
conferir() {
  adb exec-out screencap -p > "saida/$1.png" || true
  mostrar_foto "$1"
  adb logcat -d > saida/registro.txt
  adb logcat -d -b crash > saida/erro.txt
  if grep -q "$pacote" saida/erro.txt || ! adb shell pidof "$pacote" >/dev/null; then
    head -120 saida/erro.txt
    grep -E "ReactNativeJS|SoLoader" saida/registro.txt | tail -40 || true
    echo "::error::O app $app fechou sozinho em: $1"
    exit 1
  fi
  echo "Aberto: $1"
}

app="$2"
adb install -r -g /tmp/app.apk
adb logcat -c
abrir() { adb shell monkey -p "$pacote" -c android.intent.category.LAUNCHER 1 >/dev/null; sleep "${1:-10}"; }
# Reinstala para começar sem login e com as permissões dadas (o "pm clear" tira as permissões e o aviso do Android tampa a tela)
entrar_como() { adb uninstall "$pacote" >/dev/null; adb install -r -g /tmp/app.apk >/dev/null; adb logcat -c; abrir 20; tocar "$1"; sleep 12; }

# GPS simulado em Orizona, repetido como num celular de verdade (uma posição só não basta para o Android)
adb shell settings put secure location_mode 3
( while true; do adb emu geo fix -48.2964 -17.0314 >/dev/null 2>&1; sleep 2; done ) & gps=$!
trap 'kill $gps 2>/dev/null || true' EXIT
abrir 30
conferir 1-abriu
if [ "$app" = empresarial ]; then
  entrar_como Entregador
  conferir 2-entregador
  # Liga e desliga o "online": é o que usa o GPS com o app fechado
  # A demonstração pode estar online ou offline: o mesmo lugar da tela troca de um para o outro
  tocar_em 76 87 "botão de ficar online/pausar"; sleep 15
  conferir 3-entregador-trocou
  # Se ficou online, o serviço de localização aparece aqui
  adb shell dumpsys activity services "$pacote" | grep -E "ServiceRecord|isForeground" || true
  # Com a tela apagada o app tem de continuar ligado
  adb shell input keyevent KEYCODE_SLEEP; sleep 15
  adb shell input keyevent KEYCODE_WAKEUP; adb shell wm dismiss-keyguard; sleep 4
  conferir 3b-depois-da-tela-apagada
  entrar_como Loja
  conferir 4-loja
else
  entrar_como Cliente
  conferir 2-cliente
fi
grep -E " E ReactNativeJS" saida/registro.txt | head -20 || true
echo "O app $app abriu e continua aberto."
