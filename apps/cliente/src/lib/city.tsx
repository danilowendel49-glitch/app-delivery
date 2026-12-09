import * as Location from "expo-location";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useSession } from "./session";
import { supabase } from "./supabase";

export type City = { id: string; name: string; state: string };
type CityState = {
  city: City | null;
  /** loading: descobrindo; ready: cidade definida; choose: o cliente precisa escolher */
  status: "loading" | "ready" | "choose";
  chooseCity: (city: City) => Promise<void>;
  detectByGps: () => Promise<"ok" | "denied" | "outside" | "error">;
};

const CityContext = createContext<CityState | null>(null);

/** Descobre pelo GPS em qual cidade atendida o cliente está. */
async function cityFromGps(): Promise<City | "denied" | "outside" | "error"> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== "granted") return "denied";
    const pos =
      (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 })) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    const { data, error } = await supabase.rpc("detect_city", { lat: pos.coords.latitude, lng: pos.coords.longitude });
    if (error) return "error";
    return data?.[0] ?? "outside";
  } catch {
    return "error";
  }
}

export function CityProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const [city, setCity] = useState<City | null>(null);
  const [status, setStatus] = useState<CityState["status"]>("loading");

  const chooseCity = useCallback(async (c: City) => {
    const { error } = await supabase.rpc("set_my_city", { city: c.id });
    if (error) throw error;
    setCity(c);
    setStatus("ready");
  }, []);

  const detectByGps = useCallback(async () => {
    const found = await cityFromGps();
    if (typeof found === "string") return found;
    await chooseCity(found);
    return "ok" as const;
  }, [chooseCity]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    (async () => {
      const { data } = await supabase.from("profiles").select("cities(id, name, state)").eq("id", session.user.id).single();
      const saved = data?.cities ?? null;
      if (!active) return;
      if (saved) {
        setCity(saved);
        setStatus("ready");
      }
      // Confere o GPS ao abrir o app: se o cliente viajou, troca a cidade sozinho.
      const found = await cityFromGps();
      if (!active) return;
      if (typeof found !== "string") {
        if (found.id !== saved?.id) await chooseCity(found).catch(() => undefined);
      } else if (!saved) {
        setStatus("choose");
      }
    })();
    return () => {
      active = false;
    };
  }, [session, chooseCity]);

  return <CityContext.Provider value={{ city, status, chooseCity, detectByGps }}>{children}</CityContext.Provider>;
}

export function useCity() {
  const ctx = useContext(CityContext);
  if (!ctx) throw new Error("useCity fora do CityProvider");
  return ctx;
}
