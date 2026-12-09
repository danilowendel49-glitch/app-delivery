// Medição no app web (Google Analytics e Pixel da Meta). Só liga se os ids estiverem no .env;
// no celular não faz nada (lá a medição vem das lojas de apps).
import { Platform } from "react-native";

const GA = process.env.EXPO_PUBLIC_GA_ID ?? "";
const PIXEL = process.env.EXPO_PUBLIC_META_PIXEL_ID ?? "";

type W = Window & { dataLayer?: unknown[]; gtag?: (...a: unknown[]) => void; fbq?: ((...a: unknown[]) => void) & { queue?: unknown[] } };
let started = false;

function addScript(src: string) {
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

/** Chamada uma vez ao abrir o app. */
export function startAnalytics() {
  if (started || Platform.OS !== "web" || typeof document === "undefined") return;
  started = true;
  const w = window as W;
  if (GA) {
    addScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA)}`);
    w.dataLayer = w.dataLayer ?? [];
    w.gtag = function gtag() { w.dataLayer!.push(arguments); };
    w.gtag("js", new Date());
    w.gtag("config", GA);
  }
  if (PIXEL) {
    const fbq = ((...a: unknown[]) => { fbq.queue!.push(a); }) as NonNullable<W["fbq"]>;
    fbq.queue = [];
    w.fbq = fbq;
    addScript("https://connect.facebook.net/en_US/fbevents.js");
    fbq("init", PIXEL);
    fbq("track", "PageView");
  }
}

/** Eventos: "purchase" ao fazer o pedido. Valor em reais. */
export function track(event: "purchase", params: { value: number; currency: "BRL"; transaction_id: string }) {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  const w = window as W;
  w.gtag?.("event", event, params);
  w.fbq?.("track", "Purchase", { value: params.value, currency: params.currency });
}
