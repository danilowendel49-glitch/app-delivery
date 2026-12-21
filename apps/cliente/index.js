// Entrada do app. No celular, lê a aparência escolhida (claro, escuro ou igual ao celular)
// antes de carregar as telas, porque as cores são escolhidas uma vez, quando o app abre.
// `@expo/metro-runtime` precisa ser o primeiro import (recarga rápida na web).
import "@expo/metro-runtime";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createElement, useEffect, useState } from "react";
import { Platform } from "react-native";
import { renderRootComponent } from "expo-router/build/renderRootComponent";
import { APPEARANCE_KEY, setPreloadedMode } from "./src/lib/appearance";

function Boot() {
  const [App, setApp] = useState(null);
  useEffect(() => {
    let alive = true;
    const read = Platform.OS === "web" ? Promise.resolve(null) : AsyncStorage.getItem(APPEARANCE_KEY).catch(() => null);
    read.then((mode) => {
      setPreloadedMode(mode);
      // As telas só são carregadas depois da leitura, já com as cores certas.
      const { App: RouterApp } = require("expo-router/build/qualified-entry");
      if (alive) setApp(() => RouterApp);
    });
    return () => { alive = false; };
  }, []);
  return App ? createElement(App) : null;
}

renderRootComponent(Boot);
