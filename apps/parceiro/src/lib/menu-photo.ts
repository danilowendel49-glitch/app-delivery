// Foto pelo celular (produto, logo e capa): tira com a câmera ou escolhe da galeria,
// diminui no próprio aparelho e envia para a pasta da loja. Foto grande demais travaria o app do cliente no 4G fraco.
import { shrinkSize } from "@app/shared";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { supabase } from "./supabase";

export type PickedPhoto = { uri: string; width: number; height: number };

/** Abre a câmera ou a galeria. Devolve null se a pessoa desistiu; lança erro com texto para a tela. */
export async function pickPhoto(fromCamera: boolean, aspect: [number, number] = [1, 1]): Promise<PickedPhoto | null> {
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, exif: false, allowsEditing: true, aspect };
  if (fromCamera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error("Permita o uso da câmera para tirar a foto (nas configurações do celular).");
  }
  const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  const a = res.canceled ? null : res.assets[0];
  return a ? { uri: a.uri, width: a.width, height: a.height } : null;
}

/** Diminui (se precisar), salva em JPEG e envia. Devolve o endereço público da foto. */
export async function uploadStorePhoto(storeId: string, photo: PickedPhoto, maxSide: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(photo.uri);
  const size = shrinkSize(photo.width, photo.height, maxSide);
  if (size) ctx.resize(size);
  const image = await ctx.renderAsync();
  const out = await image.saveAsync({ compress: 0.78, format: SaveFormat.JPEG });
  const body = await (await fetch(out.uri)).arrayBuffer();
  const path = `${storeId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
  const storage = supabase.storage.from("menu-photos");
  const { error } = await storage.upload(path, body, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (error) throw new Error("Não conseguimos enviar a foto. Confira a internet e tente de novo.");
  return storage.getPublicUrl(path).data.publicUrl;
}
