// Sem isto o app empresarial fecha sozinho ao abrir no Android.
// A montagem de entrega (R8) tira do app o que parece não ser usado. O WorkManager 2.9.1, que vem com o
// react-native-maps, cria o banco dele "pelo nome" quando o app liga, e a regra que ele traz não protege
// o construtor dessas classes. O app do cliente não tem o problema porque o expo-widgets puxa uma versão mais nova.
const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const MARK = "# app-delivery: keep-workmanager";
const RULES = `
${MARK}
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class * extends androidx.work.InputMerger { <init>(); }
`;

module.exports = (config) =>
  withDangerousMod(config, ["android", (cfg) => {
    const file = path.join(cfg.modRequest.platformProjectRoot, "app", "proguard-rules.pro");
    const now = fs.readFileSync(file, "utf8");
    if (!now.includes(MARK)) fs.writeFileSync(file, now + RULES);
    return cfg;
  }]);
