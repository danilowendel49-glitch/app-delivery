#!/usr/bin/env bash
# Temporario: abre o app do cliente no celular simulado com 3 botoes e mede barra de baixo, sininho e retrospectiva.
set -uo pipefail
P=com.appdelivery.cliente
mkdir -p saida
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
  local caixa x1 y1 x2 y2
  for _ in 1 2 3 4; do
    adb shell uiautomator dump /sdcard/t.xml >/dev/null 2>&1
    caixa=$(adb exec-out cat /sdcard/t.xml | tr '>' '\n' | grep -E "(text|content-desc)=\"$1\"" | grep -oE 'bounds="\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]"' | tail -1 | grep -oE '[0-9]+' | tr '\n' ' ')
    if [ -n "$caixa" ]; then read -r x1 y1 x2 y2 <<< "$caixa"; adb shell input tap $(((x1+x2)/2)) $(((y1+y2)/2)); echo "Toquei: $1"; return 0; fi
    sleep 3
  done
  echo "Nao achei: $1"
}
adb shell cmd overlay enable com.android.internal.systemui.navbar.threebutton
adb shell cmd overlay disable com.android.internal.systemui.navbar.gestural || true
sleep 3
adb install -r -g /tmp/app.apk
adb shell wm size; adb shell wm density
adb shell dumpsys window | grep -iE "navigationBar|InsetsSource.*navigation" | head -8
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null; sleep 30
foto 0-abriu; dump 0-abriu
tocar Cliente; sleep 15
foto 1-inicio; dump 1-inicio
for f in 1.0 1.3; do
  adb shell settings put system font_scale $f
  adb shell am force-stop $P; adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null; sleep 20
  foto "2-inicio-letra-$f"; dump "2-inicio-letra-$f"
  adb shell am start -a android.intent.action.VIEW -d "appdeliverycliente://encomenda/nova" $P >/dev/null; sleep 8
  foto "3-encomenda-$f"; dump "3-encomenda-$f"
  adb shell am start -a android.intent.action.VIEW -d "appdeliverycliente://retrospectiva" $P >/dev/null; sleep 8
  foto "4-retro-$f"
  for i in 1 2 3 4 5 6 7 8; do adb shell input tap 900 1200; sleep 2; done
  foto "5-retro-fim-$f"; dump "5-retro-fim-$f"
done
adb logcat -d | grep -E " E ReactNativeJS" | head -20
echo fim
