// Impressora térmica por Bluetooth (BLE) no app da loja.
// Precisa do app instalado no celular (não roda no navegador nem no Expo Go): sem o módulo, a tela avisa.
import { bytesToBase64, chunkBytes, pickPrinterCharacteristic, looksLikePrinter, type CodePage, type PrinterTarget, type StationMode } from "@app/shared";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { PermissionsAndroid, Platform } from "react-native";
import type { BleManager as BleManagerType, Device } from "react-native-ble-plx";

const KEY = "loja-impressora";
export type PrinterKind = "ble" | "classico";
export type SavedPrinter = {
  id: string; name: string; width: 32 | 48; codePage: CodePage;
  /** ble = Bluetooth novo (Android e iPhone); classico = Bluetooth antigo, pareado no Android */
  kind?: PrinterKind;
  /** Imprime sozinho cada pedido aceito neste celular (como o app de impressora do computador) */
  autoPrint: boolean;
  /** Qual das impressoras cadastradas no painel (Caixa, Cozinha...) este celular é. Sem isso, imprime a comanda completa. */
  station?: { id: string; name: string; mode: StationMode } | null;
} & Partial<PrinterTarget>;
export type FoundPrinter = { id: string; name: string; printer: boolean; kind: PrinterKind };

let manager: BleManagerType | null | undefined;
/** O módulo nativo só existe no app instalado. No navegador/Expo Go devolve null. */
function ble(): BleManagerType | null {
  if (manager !== undefined) return manager;
  if (Platform.OS === "web") return (manager = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { BleManager } = require("react-native-ble-plx") as typeof import("react-native-ble-plx");
    manager = new BleManager();
  } catch {
    manager = null;
  }
  return manager;
}

type ClassicModule = typeof import("react-native-bluetooth-classic").default;
let classicModule: ClassicModule | null | undefined;
/** Bluetooth antigo: só no Android, no app instalado. */
function classic(): ClassicModule | null {
  if (classicModule !== undefined) return classicModule;
  if (Platform.OS !== "android") return (classicModule = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    classicModule = (require("react-native-bluetooth-classic") as typeof import("react-native-bluetooth-classic")).default ?? null;
  } catch {
    classicModule = null;
  }
  return classicModule;
}

export const bluetoothAvailable = () => ble() !== null || classic() !== null;
export const classicAvailable = () => classic() !== null;

/** Impressoras do Bluetooth antigo já pareadas nas configurações do Android. */
export async function pairedPrinters(): Promise<FoundPrinter[]> {
  const c = classic();
  if (!c) return [];
  await askPermission();
  if (!(await c.isBluetoothEnabled())) throw new Error("O Bluetooth do celular está desligado. Ligue e tente de novo.");
  const list = await c.getBondedDevices();
  return list.map((d) => ({ id: d.address, name: d.name || d.address, printer: looksLikePrinter(d.name), kind: "classico" as const }))
    .sort((a, b) => Number(b.printer) - Number(a.printer) || a.name.localeCompare(b.name));
}

async function printClassic(p: SavedPrinter, bytes: Uint8Array): Promise<void> {
  const c = classic();
  if (!c) throw new Error("O Bluetooth antigo só funciona no app instalado no Android.");
  await askPermission();
  if (!(await c.isBluetoothEnabled())) throw new Error("O Bluetooth do celular está desligado. Ligue e tente de novo.");
  try {
    if (!(await c.isDeviceConnected(p.id).catch(() => false))) await c.connectToDevice(p.id, { delimiter: "" });
    for (const part of chunkBytes(bytes, 512)) {
      await c.writeToDevice(p.id, bytesToBase64(part), "base64");
    }
  } catch {
    throw new Error("Não consegui falar com a impressora. Confira se ela está ligada, perto do celular e pareada nas configurações do Bluetooth.");
  } finally {
    // espera a impressora receber tudo antes de soltar a conexão
    await new Promise((r) => setTimeout(r, 400));
    await c.disconnectFromDevice(p.id).catch(() => false);
  }
}

async function askPermission(): Promise<void> {
  if (Platform.OS !== "android") return;
  const perms = Number(Platform.Version) >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const res = await PermissionsAndroid.requestMultiple(perms);
  if (Object.values(res).some((r) => r !== PermissionsAndroid.RESULTS.GRANTED)) {
    throw new Error("Sem permissão de Bluetooth. Libere em Configurações > Apps > [MARCA] Empresarial > Permissões.");
  }
}

async function ensureOn(m: BleManagerType) {
  const state = await m.state();
  if (state === "PoweredOff") throw new Error("O Bluetooth do celular está desligado. Ligue e tente de novo.");
  if (state === "Unauthorized") throw new Error("O app não tem permissão de Bluetooth. Libere nas configurações do celular.");
  if (state === "Unsupported") throw new Error("Este celular não tem Bluetooth compatível.");
}

/** Procura aparelhos por alguns segundos. Impressoras aparecem primeiro. */
export async function scanPrinters(onFound: (list: FoundPrinter[]) => void, seconds = 8): Promise<FoundPrinter[]> {
  const m = ble();
  if (!m) throw new Error("A impressão por Bluetooth funciona no app instalado no celular.");
  await askPermission();
  await ensureOn(m);
  const seen = new Map<string, FoundPrinter>();
  const sorted = () => [...seen.values()].sort((a, b) => Number(b.printer) - Number(a.printer) || a.name.localeCompare(b.name));
  await new Promise<void>((resolve, reject) => {
    const stop = setTimeout(() => { void m.stopDeviceScan(); resolve(); }, seconds * 1000);
    void m.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
      if (error) { clearTimeout(stop); void m.stopDeviceScan(); reject(new Error("Não consegui procurar aparelhos. Confira se o Bluetooth está ligado.")); return; }
      if (!device) return;
      const name = device.name ?? device.localName ?? "";
      if (!name) return; // sem nome não dá para a loja saber o que é
      seen.set(device.id, { id: device.id, name, printer: looksLikePrinter(name), kind: "ble" });
      onFound(sorted());
    });
  });
  return sorted();
}

async function connect(m: BleManagerType, p: SavedPrinter): Promise<{ device: Device; target: PrinterTarget; mtu: number }> {
  let device = await m.connectToDevice(p.id, { timeout: 10_000 });
  device = await device.discoverAllServicesAndCharacteristics();
  if (Platform.OS === "android") device = await device.requestMTU(185).catch(() => device);
  let target: PrinterTarget | null = p.serviceUUID && p.characteristicUUID ? { serviceUUID: p.serviceUUID, characteristicUUID: p.characteristicUUID, withResponse: !!p.withResponse } : null;
  if (!target) {
    const chars = (await Promise.all((await device.services()).map((s) => s.characteristics()))).flat();
    target = pickPrinterCharacteristic(chars.map((c) => ({ serviceUUID: c.serviceUUID, uuid: c.uuid, isWritableWithoutResponse: c.isWritableWithoutResponse, isWritableWithResponse: c.isWritableWithResponse })));
  }
  if (!target) throw new Error("Este aparelho não aceita impressão. Escolha a impressora na lista.");
  return { device, target, mtu: device.mtu ?? 23 };
}

/** Manda a comanda. Conecta, envia em pedaços e desconecta (a impressora fica livre para o computador também). */
export async function printBytes(p: SavedPrinter, bytes: Uint8Array): Promise<Partial<PrinterTarget>> {
  if (p.kind === "classico") { await printClassic(p, bytes); return {}; }
  const m = ble();
  if (!m) throw new Error("A impressão por Bluetooth funciona no app instalado no celular.");
  await askPermission();
  await ensureOn(m);
  let device: Device | null = null;
  try {
    const c = await connect(m, p);
    device = c.device;
    // 3 bytes do pacote BLE ficam de fora; algumas impressoras travam com pedaços grandes, então no máximo 180
    const size = Math.max(20, Math.min(180, c.mtu - 3));
    for (const part of chunkBytes(bytes, size)) {
      const b64 = bytesToBase64(part);
      if (c.target.withResponse) await device.writeCharacteristicWithResponseForService(c.target.serviceUUID, c.target.characteristicUUID, b64);
      else {
        await device.writeCharacteristicWithoutResponseForService(c.target.serviceUUID, c.target.characteristicUUID, b64);
        await new Promise((r) => setTimeout(r, 15)); // dá tempo da impressora esvaziar o buffer
      }
    }
    return c.target;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(/timed out|timeout|not connected|disconnected|Connection/i.test(msg)
      ? "Não consegui falar com a impressora. Confira se ela está ligada, perto do celular e com papel."
      : msg);
  } finally {
    if (device) await m.cancelDeviceConnection(device.id).catch(() => {});
  }
}

export async function loadSavedPrinter(): Promise<SavedPrinter | null> {
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  return raw ? (JSON.parse(raw) as SavedPrinter) : null;
}

/** Impressora escolhida neste celular (fica salva no aparelho). */
export function useSavedPrinter() {
  const [printer, setPrinter] = useState<SavedPrinter | null | undefined>(undefined);
  // Lê de novo ao voltar para a tela (a impressora pode ter sido trocada em outra tela)
  useFocusEffect(useCallback(() => {
    let active = true;
    void loadSavedPrinter().then((p) => { if (active) setPrinter(p); });
    return () => { active = false; };
  }, []));
  const save = useCallback(async (p: SavedPrinter | null) => {
    if (p) await AsyncStorage.setItem(KEY, JSON.stringify(p)); else await AsyncStorage.removeItem(KEY);
    setPrinter(p);
  }, []);
  return { printer, save };
}
