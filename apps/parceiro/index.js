// Entrada do app empresarial. No celular, lê a aparência escolhida (escuro, claro ou igual ao celular) e o tamanho da letra
// antes de carregar as telas, porque as cores são escolhidas uma vez, quando o app abre.
// `@expo/metro-runtime` precisa ser o primeiro import (recarga rápida na web).
import "@expo/metro-runtime";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createElement, useEffect, useState } from "react";
import { Platform } from "react-native";
import { renderRootComponent } from "expo-router/build/renderRootComponent";
import { APPEARANCE_KEY, TEXT_SIZE_KEY, setPreloadedMode, setPreloadedTextSize } from "./src/lib/appearance";

function Boot() {
  const [App, setApp] = useState(null);
  useEffect(() => {
    let alive = true;
    const read = Platform.OS === "web" ? Promise.resolve([]) : AsyncStorage.multiGet([APPEARANCE_KEY, TEXT_SIZE_KEY]).catch(() => []);
    read.then((pairs) => {
      const got = Object.fromEntries(pairs);
      setPreloadedMode(got[APPEARANCE_KEY] ?? null);
      setPreloadedTextSize(got[TEXT_SIZE_KEY] ?? null);
      // As telas só são carregadas depois da leitura, já com as cores certas.
      const { App: RouterApp } = require("expo-router/build/qualified-entry");
      if (alive) setApp(() => RouterApp);
    });
    return () => { alive = false; };
  }, []);
  return App ? createElement(App) : null;
}

renderRootComponent(Boot);
