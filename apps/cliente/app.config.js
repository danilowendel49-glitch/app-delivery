// Usa o app.json e, só na demonstração online, publica o app dentro de uma subpasta
// (ex.: /app ou /parceiro) do mesmo endereço dos painéis, como página única.
module.exports = ({ config }) => {
  const baseUrl = process.env.EXPO_BASE_URL;
  if (!baseUrl) return config;
  return {
    ...config,
    web: { ...config.web, output: "single" },
    experiments: { ...config.experiments, baseUrl },
  };
};
