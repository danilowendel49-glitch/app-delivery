#!/usr/bin/env bash
# Temporario: abre o app do cliente no celular simulado com 3 botoes e mede barra de baixo, sininho e retrospectiva.
set -uo pipefail
CASO="${1:-antes}"; P=com.appdelivery.cliente; [[ "$CASO" = empresarial* ]] && P=com.appdelivery.empresarial
mkdir -p saida
fechar_aviso() {
  local xy
  adb shell uiautomator dump /sdcard/a.xml >/dev/null 2>&1
  xy=$(adb exec-out cat /sdcard/a.xml 2>/dev/null | tr '>' '\n' | grep 'text="Close app"' | grep -oE 'bounds="[^"]+"' | grep -oE '[0-9]+' | tr '\n' ' ')
  [ -n "$xy" ] && { set -- $xy; adb shell input tap $((($1+$3)/2)) $((($2+$4)/2)); echo "Fechei aviso do celular"; sleep 2; }
  return 0
}
foto() {
  adb exec-out screencap -p > "saida/$1.png"
  echo "::group::foto $1"
  convert "saida/$1.png" -resize 400x -quality 55 jpg:- | base64 -w 4000 | sed "s/^/FOTO $1 /"
  echo "::endgroup::"
}
dump() {
  adb shell uiautomator dump /sdcard/t.xml >/dev/null 2>&1
  echo "::group::xml $1"
  adb exec-out cat /sdcard/t.xml | tr '>' '\n' | grep -oE '(text|content-desc)="[^"]+"[^/]*bounds="[^"]+"' | sed "s/^/XML $1 /" | head -150
  echo "::endgroup::"
}
tocar() {
  fechar_aviso
  local caixa x1 y1 x2 y2
  for _ in 1 2 3 4; do
    adb shell uiautomator dump /sdcard/t.xml >/dev/null 2>&1
    caixa=$(adb exec-out cat /sdcard/t.xml | tr '>' '\n' | grep -E "(text|content-desc)=\"$1" | grep -oE 'bounds="\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]"' | tail -1 | grep -oE '[0-9]+' | tr '\n' ' ')
    if [ -n "$caixa" ]; then read -r x1 y1 x2 y2 <<< "$caixa"; adb shell input tap $(((x1+x2)/2)) $(((y1+y2)/2)); echo "Toquei: $1"; return 0; fi
    sleep 3
  done
  echo "Nao achei: $1"
}
adb shell cmd overlay enable com.android.internal.systemui.navbar.threebutton
adb shell cmd overlay disable com.android.internal.systemui.navbar.gestural || true
sleep 3
adb install -r -g /tmp/app.apk
abrir() { fechar_aviso; adb shell am force-stop $P; adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null; sleep "${1:-14}"; fechar_aviso; }
ir() { adb shell am start -a android.intent.action.VIEW -d "$1" $P >/dev/null; sleep "${2:-7}"; }
adb shell settings put global hide_error_dialogs 1
if [[ "$CASO" = empresarial* ]]; then
  for quem in Loja; do
    adb shell settings put system font_scale 1.0
    adb shell pm clear $P >/dev/null; adb shell pm grant $P android.permission.POST_NOTIFICATIONS
    abrir 20; tocar "$quem"; sleep 14; foto "$quem-1.0"
    for f in 1.15 1.3; do adb shell settings put system font_scale $f; abrir 14; foto "$quem-$f"; adb shell input swipe 540 1700 540 700 400; sleep 2; foto "$quem-rolado-$f"; done
  done
  echo fim; exit 0
fi
abrir 25
ir appdeliverycliente://entrar 6
for t in 1 2 3; do
  tocar "Cliente, Karoline"; sleep 14; ir appdeliverycliente://perfil
  adb shell uiautomator dump /sdcard/t.xml >/dev/null 2>&1; adb exec-out cat /sdcard/t.xml | grep -q "ainda não entrou" || break
  ir appdeliverycliente://entrar 6
done
for f in 1.0 1.3 pequeno; do
  [ $f = pequeno ] && { adb shell wm size 720x1280; adb shell wm density 320; } || adb shell settings put system font_scale $f
  abrir; foto "inicio-$f"
  adb shell input swipe 540 1800 540 500 400; sleep 3; foto "inicio-rolado-$f"
  ir appdeliverycliente://encomenda/nova; foto "encomenda-$f"
  ir appdeliverycliente://perfil; adb shell input swipe 400 900 400 100 200; sleep 1; adb shell input swipe 400 900 400 100 200; sleep 2; tocar "Precisa de ajuda"; sleep 2; foto "ajuda-$f"
  abrir
  ir appdeliverycliente://retrospectiva 3; foto "retro-0-$f"
  for i in 1 2 3 4 5 6 7 8; do adb shell input tap 900 1200; sleep 2; foto "retro-$i-$f"; done
done
adb logcat -d | grep -E " E ReactNativeJS" | head -20
echo fim
