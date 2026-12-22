// Registro de erros dos painéis no navegador (Sentry). Só liga quando NEXT_PUBLIC_SENTRY_DSN existe;
// o pacote só é baixado nesse caso (import dinâmico), para o painel no celular da loja continuar leve.
// Nenhum dado pessoal vai junto (scrubMonitoringEvent).
import { monitoringEnvironment, scrubMonitoringEvent } from "@app/shared";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  import("@sentry/nextjs")
    .then((Sentry) => {
      Sentry.init({
        dsn,
        environment: monitoringEnvironment(process.env.NEXT_PUBLIC_DEMO === "1"),
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
        tracesSampleRate: 0,
        beforeSend: (event) => scrubMonitoringEvent(event),
        beforeBreadcrumb: (crumb) => (crumb.category === "console" || crumb.category === "ui.input" ? null : crumb),
      });
    })
    .catch(() => {
      // monitorar nunca pode quebrar o painel
    });
}
