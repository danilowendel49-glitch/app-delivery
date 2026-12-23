// Usa o app.json e acrescenta o que depende do ambiente:
// - na demonstração online, publica o app dentro de uma subpasta (ex.: /app ou /parceiro) do mesmo
//   endereço dos painéis, como página única;
// - no app instalado (EAS), o id do projeto Expo e o arquivo do Firebase que liga os avisos no Android.
//   Os dois vêm do ambiente do EAS: EAS_PROJECT_ID e GOOGLE_SERVICES_JSON (arquivo secreto).
//   Sem eles o app monta igual, só não registra o celular para receber avisos.
// - o mapa do endereço: no Android usa o Google Maps com a chave EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY (cofre do EAS);
//   no iPhone usa o mapa da Apple, que não precisa de chave.
/* global __dirname */
const fs = require("fs");
const path = require("path");

module.exports = ({ config }) => {
  const out = { ...config };
  const projectId = process.env.EAS_PROJECT_ID || config.extra?.eas?.projectId;
  if (projectId) out.extra = { ...config.extra, eas: { ...config.extra?.eas, projectId } };
  const local = path.join(__dirname, "google-services.json");
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (fs.existsSync(local) ? "./google-services.json" : undefined);
  if (googleServicesFile) out.android = { ...config.android, googleServicesFile };
  const androidMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY;
  out.plugins = [...(config.plugins ?? []), ["react-native-maps", androidMapsKey ? { androidGoogleMapsApiKey: androidMapsKey } : {}]];
  const baseUrl = process.env.EXPO_BASE_URL;
  if (baseUrl) {
    out.web = { ...config.web, output: "single" };
    out.experiments = { ...config.experiments, baseUrl };
  }
  return out;
};
