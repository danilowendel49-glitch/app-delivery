"use client";

import { getSupabase } from "@/lib/supabase";

/** Diminui a foto no navegador (até 1200 px, JPEG) para o app carregar rápido no 4G. */
export async function shrink(file: File, maxSide = 1200): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Não foi possível ler a foto"))), "image/jpeg", 0.82),
  );
}

/** Envia a foto para a pasta da loja e devolve o endereço público. */
export async function uploadMenuPhoto(storeId: string, file: File, maxSide = 1200): Promise<string> {
  const blob = await shrink(file, maxSide);
  const path = `${storeId}/${crypto.randomUUID()}.jpg`;
  const storage = getSupabase().storage.from("menu-photos");
  const { error } = await storage.upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (error) throw error;
  return storage.getPublicUrl(path).data.publicUrl;
}
