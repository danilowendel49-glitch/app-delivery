import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useSession } from "./session";
import { setGuestCity, supabase } from "./supabase";

const STORAGE_KEY = "cidade:v1";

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
  const { session, loading } = useSession();
  const [city, setCity] = useState<City | null>(null);
  const [status, setStatus] = useState<CityState["status"]>("loading");
  const uid = session?.user.id ?? null;
  // Para quem a cidade foi descoberta. Quem acabou de entrar não pode cair em "escolha a cidade"
  // por causa da resposta antiga de visitante: espera ler o perfil primeiro.
  const [resolvedFor, setResolvedFor] = useState<string | null | undefined>(undefined);

  // Guarda a cidade no aparelho (vale para quem ainda não entrou) e, com login, no perfil.
  const chooseCity = useCallback(async (c: City) => {
    if (uid) {
      const { error } = await supabase.rpc("set_my_city", { city: c.id });
      if (error) throw error;
    }
    setGuestCity(c.id);
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(c));
    setCity(c);
    setStatus("ready");
    setResolvedFor(uid);
  }, [uid]);

  const detectByGps = useCallback(async () => {
    const found = await cityFromGps();
    if (typeof found === "string") return found;
    await chooseCity(found);
    return "ok" as const;
  }, [chooseCity]);

  useEffect(() => {
    if (loading) return;
    let active = true;
    (async () => {
      const raw = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
      const local = raw ? (JSON.parse(raw) as City) : null;
      let saved: City | null = local;
      if (uid) {
        const { data } = await supabase.from("profiles").select("cities!profiles_city_id_fkey(id, name, state)").eq("id", uid).single();
        saved = data?.cities ?? null;
        // Entrou agora: a cidade que o visitante escolheu passa para o perfil
        if (!saved && local) {
          const { error } = await supabase.rpc("set_my_city", { city: local.id });
          if (!error) saved = local;
        }
      }
      if (!active) return;
      if (saved) {
        setGuestCity(saved.id);
        setCity(saved);
        setStatus("ready");
        setResolvedFor(uid);
      }
      // Confere o GPS ao abrir o app: se o cliente viajou, troca a cidade sozinho.
      const found = await cityFromGps();
      if (!active) return;
      if (typeof found !== "string") {
        if (found.id !== saved?.id) await chooseCity(found).catch(() => undefined);
      } else if (!saved) {
        setStatus("choose");
        setResolvedFor(uid);
      }
    })();
    return () => {
      active = false;
    };
  }, [uid, loading, chooseCity]);

  const shownStatus: CityState["status"] = resolvedFor === uid ? status : city ? "ready" : "loading";
  return <CityContext.Provider value={{ city, status: shownStatus, chooseCity, detectByGps }}>{children}</CityContext.Provider>;
}

export function useCity() {
  const ctx = useContext(CityContext);
  if (!ctx) throw new Error("useCity fora do CityProvider");
  return ctx;
}
