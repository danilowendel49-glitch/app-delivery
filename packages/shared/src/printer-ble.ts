// Impressora térmica por Bluetooth (BLE) no celular: escolher por onde mandar e dividir os bytes da comanda.
// As impressoras portáteis de 58 mm mais vendidas no Brasil aceitam BLE. Cada fabricante usa um "serviço"
// diferente; os conhecidos vêm primeiro e, se nenhum bater, usa a primeira característica que aceita escrita.

/** Serviços BLE de impressoras térmicas comuns (minúsculas, formato completo). */
export const KNOWN_PRINTER_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb", // a maioria das 58 mm genéricas (característica 2af1)
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2", // várias marcas chinesas (Goojprt, Xprinter BLE)
  "49535343-fe7d-4ae5-8fa9-9fafd205e455", // chip ISSC/Microchip (Knup, Leopardo e outras)
  "0000ff00-0000-1000-8000-00805f9b34fb", // outras genéricas
];

export type BleCharacteristicInfo = { serviceUUID: string; uuid: string; isWritableWithoutResponse: boolean; isWritableWithResponse: boolean };
export type PrinterTarget = { serviceUUID: string; characteristicUUID: string; withResponse: boolean };

/** Por onde mandar a comanda: serviço conhecido primeiro; prefere escrita sem resposta (mais rápida). */
export function pickPrinterCharacteristic(chars: BleCharacteristicInfo[]): PrinterTarget | null {
  const writable = chars.filter((c) => c.isWritableWithoutResponse || c.isWritableWithResponse);
  if (writable.length === 0) return null;
  const rank = (c: BleCharacteristicInfo) => {
    const i = KNOWN_PRINTER_SERVICES.indexOf(c.serviceUUID.toLowerCase());
    return (i === -1 ? KNOWN_PRINTER_SERVICES.length : i) * 2 + (c.isWritableWithoutResponse ? 0 : 1);
  };
  const best = [...writable].sort((a, b) => rank(a) - rank(b))[0]!;
  return { serviceUUID: best.serviceUUID, characteristicUUID: best.uuid, withResponse: !best.isWritableWithoutResponse };
}

/** Divide os bytes em pedaços que cabem num envio BLE (20 bytes é o mínimo que toda impressora aceita). */
export function chunkBytes(bytes: Uint8Array, size = 20): Uint8Array[] {
  if (!Number.isInteger(size) || size < 1) throw new Error("Tamanho de pedaço inválido");
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.subarray(i, i + size));
  return out;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Base64 sem depender do Buffer do Node (o celular não tem). */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (b === undefined ? "=" : B64[(n >> 6) & 63]!) + (c === undefined ? "=" : B64[n & 63]!);
  }
  return out;
}

/** Nome que aparece na lista de aparelhos: impressoras primeiro, sem nome por último. */
export function looksLikePrinter(name: string | null | undefined): boolean {
  return /print|impres|pos|pt-?\d|mpt|xp-|goojprt|bluetooth printer|rpp|mtp|inner|knup|leopardo|bematech|elgin|tanca|epson/i.test(name ?? "");
}
