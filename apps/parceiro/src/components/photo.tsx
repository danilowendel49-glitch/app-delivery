import { fullPhotoUrl } from "@app/shared";
import { Image as NativeImage, Platform, type ImageProps } from "react-native";

const SITE = process.env.EXPO_PUBLIC_SITE_URL || "https://app-delivery-demo.vercel.app";

/** Foto do app: no app instalado completa o endereço das fotos que ficam no site (ex.: as da demonstração). */
export function Image({ source, ...rest }: Omit<ImageProps, "source"> & { source: { uri: string } }) {
  return <NativeImage {...rest} source={Platform.OS === "web" ? source : { uri: fullPhotoUrl(source.uri, SITE) }} />;
}
