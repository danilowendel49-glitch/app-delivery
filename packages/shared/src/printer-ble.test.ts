import { describe, expect, it } from "vitest";
import { buildReceipt } from "./escpos";
import { bytesToBase64, chunkBytes, looksLikePrinter, pickPrinterCharacteristic } from "./printer-ble";

describe("impressora por Bluetooth", () => {
  it("escolhe o serviço conhecido de impressora e prefere escrita sem resposta", () => {
    const t = pickPrinterCharacteristic([
      { serviceUUID: "0000180a-0000-1000-8000-00805f9b34fb", uuid: "x", isWritableWithoutResponse: true, isWritableWithResponse: false },
      { serviceUUID: "000018F0-0000-1000-8000-00805F9B34FB", uuid: "with", isWritableWithoutResponse: false, isWritableWithResponse: true },
      { serviceUUID: "000018f0-0000-1000-8000-00805f9b34fb", uuid: "fast", isWritableWithoutResponse: true, isWritableWithResponse: true },
    ]);
    expect(t).toEqual({ serviceUUID: "000018f0-0000-1000-8000-00805f9b34fb", characteristicUUID: "fast", withResponse: false });
  });
  it("sem serviço conhecido usa a primeira que aceita escrita; sem nenhuma, não imprime", () => {
    expect(pickPrinterCharacteristic([
      { serviceUUID: "a", uuid: "read", isWritableWithoutResponse: false, isWritableWithResponse: false },
      { serviceUUID: "b", uuid: "w", isWritableWithoutResponse: false, isWritableWithResponse: true },
    ])).toEqual({ serviceUUID: "b", characteristicUUID: "w", withResponse: true });
    expect(pickPrinterCharacteristic([{ serviceUUID: "a", uuid: "r", isWritableWithoutResponse: false, isWritableWithResponse: false }])).toBeNull();
  });
  it("divide a comanda em pedaços sem perder nenhum byte", () => {
    const bytes = buildReceipt({
      number: 1023, storeName: "Burger da Praça", createdAt: "2026-12-21T16:05:00Z", type: "entrega", paymentMethod: "pix_online",
      subtotalCents: 3600, deliveryFeeCents: 600, discountCents: 0, totalCents: 4200, changeForCents: null, notes: "Sem cebola",
      customerName: "Ana S.", customerPhone: null, address: { street: "Rua 8", number: "38", neighborhood: "Centro" },
      items: [{ quantity: 3, name: "Item simples", totalCents: 3600, options: [] }],
    });
    const parts = chunkBytes(bytes, 20);
    expect(parts.every((p) => p.length <= 20)).toBe(true);
    expect(parts.reduce((a, p) => a + p.length, 0)).toBe(bytes.length);
    expect(Array.from(parts.flatMap((p) => Array.from(p)))).toEqual(Array.from(bytes));
    expect(() => chunkBytes(bytes, 0)).toThrow();
  });
  it("base64 igual ao padrão", () => {
    const enc = new TextEncoder();
    for (const s of ["", "a", "ab", "abc", "Pedido #1023 ç ã"]) {
      expect(bytesToBase64(enc.encode(s))).toBe(btoa(String.fromCharCode(...enc.encode(s))));
    }
    expect(bytesToBase64(new Uint8Array([0x1b, 0x40, 0xff]))).toBe("G0D/");
  });
  it("reconhece nomes comuns de impressora", () => {
    expect(["MPT-II", "PT-210_A1B2", "Printer001", "Impressora Knup", "XP-P323B"].every(looksLikePrinter)).toBe(true);
    expect(["Fone JBL", "Galaxy Watch", null].some(looksLikePrinter)).toBe(false);
  });
});
