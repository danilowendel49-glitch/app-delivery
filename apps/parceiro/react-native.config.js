// O Bluetooth antigo (impressoras térmicas que não têm BLE) só existe no Android:
// no iPhone a Apple só libera para acessórios certificados, então o módulo não entra no app do iPhone.
module.exports = {
  dependencies: {
    "react-native-bluetooth-classic": { platforms: { ios: null } },
  },
};
