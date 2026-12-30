import { fullPhotoUrl } from "@app/shared";
import { Image as ExpoImage, type ImageProps } from "expo-image";
import { Platform } from "react-native";

const SITE = process.env.EXPO_PUBLIC_SITE_URL || "https://app-delivery-demo.vercel.app";

/** Foto do app: igual à do expo-image, mas no app instalado completa o endereço das fotos que ficam no site. */
export function Image({ source, ...rest }: Omit<ImageProps, "source"> & { source?: string | { uri: string } | null }) {
  const uri = typeof source === "string" ? source : source?.uri;
  return <ExpoImage {...rest} source={uri && Platform.OS !== "web" ? fullPhotoUrl(uri, SITE) : uri} />;
}
