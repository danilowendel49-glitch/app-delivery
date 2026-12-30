import { listenLive, liveTopic } from "@app/shared";
// Estado do entregador: online/offline, GPS, oferta aberta e pedidos em andamento.
// Recebe as ofertas ao vivo (Realtime) e também confere a cada 10 s, para internet fraca.
import type { Database } from "@app/shared";
import * as Location from "expo-location";
import { startBackgroundPings, stopBackgroundPings } from "./background-location";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, Vibration } from "react-native";
import { DEMO, readPosition } from "./demo";
import { friendly } from "./errors";
import { useSession } from "./session";
import { supabase } from "./supabase";

export type Offer = Database["public"]["Tables"]["dispatch_offers"]["Row"];
export type OfferDetails = {
  order_number: number; store_name: string; store_address: string | null; neighborhood: string | null;
  pickup_km: number | null; delivery_km: number | null; total_km: number; minutes: number; ready_in_minutes: number;
  /** A loja já marcou pronto (ofertas antigas não trazem: aí vale o tempo). */
  is_ready?: boolean;
  /** Pedido no caminho: pronto, esperando, e encaixa na rota de quem já está com entrega (desvio em metros). */
  on_route?: { detour_m: number; waiting_min: number };
  paid_online: boolean; payment_method: string; collect_cents: number; items: number;
};
/** Oferta de encomenda (ou corrida): coleta e entrega são endereços de pessoas, não lojas. */
export type RideOfferDetails = {
  kind: "encomenda" | "moto"; mode: "enviar" | "buscar" | "corrida"; ride_number: number;
  pickup_neighborhood: string | null; dropoff_neighborhood: string | null;
  pickup_km: number | null; delivery_km: number; total_km: number; minutes: number;
  size: "P" | "M" | "G" | null; description: string | null;
  payment_method: "dinheiro" | "pix_direto"; collect_cents: number; collect_at: "coleta" | "entrega";
  quiet?: boolean; first_ride?: boolean;
  price_cents: number; commission_cents: number;
  prior_fee_cents?: number;
  stop_count?: number; round_trip?: boolean; stop_neighborhoods?: (string | null)[];
};
export type ActiveRide = { id: string; number: number; kind: "encomenda" | "moto"; mode: string; status: string; pickup: string | null; dropoff: string | null; partner_cents: number };
export type ActiveOrder = { id: string; number: number; status: string; store_name: string; neighborhood: string | null };
export type Home = {
  online: boolean; status: string; review_note: string | null; vehicle: string; level: string; rating: number | null; accept_rate: number | null; city: string;
  earned_today_cents: number; deliveries_today: number; online_minutes_today: number;
  active_orders: ActiveOrder[]; rain_bonus_cents: number; busy_neighborhood: string | null;
  /** Distância até a loja mais perto (null sem GPS) e raio em que o despacho procura entregador */
  nearest_store_km: number | null; radius_km: number;
  city_center: { lat: number; lng: number } | null;
  /** Pedidos da cidade esperando entregador agora */
  waiting_orders: number;
  /** Modo de trabalho agora e o que foi feito hoje fora dos pedidos de loja */
  work_mode?: "entregas" | "moto"; rides_today?: number; parcels_today?: number;
  /** Passageiros da cidade esperando mototaxista agora */
  waiting_rides?: number;
};

/** Longe demais das lojas: o despacho não vai mandar pedido (mostra o aviso na tela). */
export function isFarFromStores(home: Pick<Home, "nearest_store_km" | "radius_km">) {
  return home.nearest_store_km != null && home.nearest_store_km > home.radius_km;
}

type PartnerCtx = {
  /** undefined = carregando; null = este telefone não é parceiro */
  home: Home | null | undefined;
  /** Encomendas em andamento (as entregas de loja vêm em home.active_orders) */
  rides: ActiveRide[];
  name: string | null;
  offers: Offer[];
  error: string | null;
  busy: boolean;
  refresh: () => Promise<void>;
  setOnline: (online: boolean) => Promise<void>;
  /** Devolve a tela para abrir depois de aceitar (rota do pedido ou da encomenda) */
  accept: (offerId: string) => Promise<string | null>;
  decline: (offerId: string) => Promise<void>;
  clearError: () => void;
};

const Ctx = createContext<PartnerCtx | null>(null);

const GPS_WAIT_MS = 15000;

/**
 * Posição do celular. Precisão alta porque a média ("Balanced") não liga o GPS: usa só Wi-Fi e antena, e em
 * celular sem a "precisão do local" do Google não vem posição nenhuma. Espera 15 s e, se não vier
 * (dentro de casa demora), usa a última posição conhecida, de até 10 min.
 */
async function gps() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fresh = Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), GPS_WAIT_MS); });
  const now = await Promise.race([fresh, late]);
  clearTimeout(timer);
  const pos = now ?? (Platform.OS === "web" ? null : await Location.getLastKnownPositionAsync({ maxAge: 10 * 60000 }).catch(() => null));
  if (!pos) throw new Error("Não achamos sua localização. Ligue o GPS do celular, chegue perto de uma janela e tente de novo.");
  return { lat: pos.coords.latitude, lng: pos.coords.longitude };
}

async function currentPosition(home: Home | null | undefined) {
  return readPosition(home?.city_center, async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) throw new Error("Permita a localização para receber pedidos perto de você");
    return gps();
  });
}

/** Recria o estado a cada login (outro telefone não herda nada do anterior). */
export function PartnerProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const uid = session?.user.id ?? null;
  return <PartnerState key={uid ?? "anon"} uid={uid}>{children}</PartnerState>;
}

function PartnerState({ uid, children }: { uid: string | null; children: ReactNode }) {
  const [home, setHome] = useState<Home | null | undefined>(undefined);
  const [name, setName] = useState<string | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [rides, setRides] = useState<ActiveRide[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lastGroup = useRef<string | null>(null);
  // Quem entra só como loja não é entregador: depois da primeira resposta, não pergunta de novo a cada 10 s
  const notPartner = useRef(false);

  // Confere uma vez se a conta tem cadastro de entregador, para a conta de loja não pedir o início do entregador (dava erro 400)
  const partnerCheck = useRef<{ uid: string; found: PromiseLike<boolean> } | null>(null);

  const refresh = useCallback(async () => {
    if (!uid || notPartner.current) return;
    if (partnerCheck.current?.uid !== uid) {
      partnerCheck.current = { uid, found: supabase.from("partners").select("id").eq("id", uid).maybeSingle().then((r) => !!r.data || !!r.error) };
    }
    if (!(await partnerCheck.current.found)) { notPartner.current = true; setHome(null); return; }
    const { data, error: err } = await supabase.rpc("partner_home");
    if (err) {
      if (/não é parceiro/.test(err.message)) { notPartner.current = true; setHome(null); }
      return;
    }
    setHome(data as unknown as Home);
    const r = await supabase.rpc("partner_active_rides");
    if (!r.error) setRides((r.data ?? []) as unknown as ActiveRide[]);
  }, [uid]);

  const loadOffers = useCallback(async () => {
    if (!uid || notPartner.current) return;
    const { data } = await supabase.from("dispatch_offers").select("*")
      .eq("partner_id", uid).is("responded_at", null).order("sent_at");
    const open = (data ?? []).filter((o) => new Date(o.expires_at).getTime() > Date.now() - 2000);
    const group = open[0]?.group_id ?? null;
    const list = open.filter((o) => o.group_id === group);
    if (group && group !== lastGroup.current && Platform.OS !== "web") Vibration.vibrate([0, 400, 200, 400]);
    lastGroup.current = group;
    setOffers(list);
  }, [uid]);

  // Primeira carga e nome
  useEffect(() => {
    if (!uid) return;
    const first = setTimeout(() => { void refresh(); void loadOffers(); }, 0);
    void supabase.from("profiles").select("full_name").eq("id", uid).single().then(({ data }) => setName(data?.full_name ?? null));
    return () => clearTimeout(first);
  }, [uid, refresh, loadOffers]);

  // Ofertas ao vivo (aviso do banco) + conferência a cada 10 s
  useEffect(() => {
    if (!uid) return;
    const stop = listenLive(supabase, liveTopic.offers(uid), () => {
      void loadOffers();
      void refresh();
    });
    const timer = setInterval(() => { void loadOffers(); void refresh(); }, 10000);
    return () => { clearInterval(timer); stop(); };
  }, [uid, loadOffers, refresh]);

  // GPS a cada 20 s enquanto online (o servidor tira do ar quem some por 5 min e devolve no próximo sinal).
  // No app instalado, quem manda é o serviço em segundo plano: continua com a tela bloqueada ou com
  // outro app aberto. Se o celular não deixar (ou no navegador), vale o envio só com a tela aberta.
  const online = home?.online ?? false;
  const homeRef = useRef(home);
  useEffect(() => { homeRef.current = home; }, [home]);
  useEffect(() => {
    if (!uid || !online) return;
    let stop = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    const ping = async () => {
      try {
        const { lat, lng } = await readPosition(homeRef.current?.city_center, gps);
        if (!stop) await supabase.rpc("partner_ping", { lat, lng });
      } catch { /* sem sinal: tenta na próxima */ }
    };
    void (async () => {
      // Demonstração com o celular fora da cidade: o serviço em segundo plano mandaria o GPS de verdade
      const away = DEMO && await readPosition(homeRef.current?.city_center, gps).then((p) => p.fake, () => false);
      if (stop) return;
      const background = !away && await startBackgroundPings();
      if (stop) return;
      if (!background) timer = setInterval(ping, 20000);
    })();
    return () => { stop = true; if (timer) clearInterval(timer); void stopBackgroundPings(); };
  }, [uid, online]);

  const setOnline = useCallback(async (next: boolean) => {
    setError(null);
    setBusy(true);
    try {
      const pos = next ? await currentPosition(homeRef.current) : { lat: null, lng: null };
      const { error: err } = await supabase.rpc("partner_set_online", next
        ? { online: true, lat: pos.lat as number, lng: pos.lng as number }
        : { online: false });
      if (err) throw new Error(friendly(err));
      await refresh();
      await loadOffers();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [refresh, loadOffers]);

  const accept = useCallback(async (offerId: string) => {
    setError(null);
    const offer = offers.find((o) => o.id === offerId);
    const ride = offer?.ride_id != null;
    const moto = (offer?.details as { kind?: string } | undefined)?.kind === "moto";
    const { data, error: err } = ride
      ? await supabase.rpc("partner_accept_ride", { offer_id: offerId })
      : await supabase.rpc("partner_accept_offer", { offer_id: offerId });
    await loadOffers();
    await refresh();
    if (err) { setError(friendly(err)); return null; }
    return ride ? `/${moto ? "corrida" : "encomenda"}/${data as string}` : `/rota/${data as string}`;
  }, [offers, loadOffers, refresh]);

  const decline = useCallback(async (offerId: string) => {
    await supabase.rpc("partner_decline_offer", { offer_id: offerId });
    await loadOffers();
    await refresh();
  }, [loadOffers, refresh]);

  // Pedido explícito da tela (ex.: terminou o cadastro de entregador): pergunta de novo
  const refreshNow = useCallback(async () => { notPartner.current = false; partnerCheck.current = null; await refresh(); await loadOffers(); }, [refresh, loadOffers]);

  const value = useMemo<PartnerCtx>(() => ({
    home, rides, name, offers, error, busy, refresh: refreshNow, setOnline, accept, decline, clearError: () => setError(null),
  }), [home, rides, name, offers, error, busy, refreshNow, setOnline, accept, decline]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePartner() {
  const v = useContext(Ctx);
  if (!v) throw new Error("usePartner fora do PartnerProvider");
  return v;
}

export const firstName = (name: string | null) => (name ?? "").replace(/\s*\(teste\)\s*/i, " ").trim().split(" ")[0] ?? "";
