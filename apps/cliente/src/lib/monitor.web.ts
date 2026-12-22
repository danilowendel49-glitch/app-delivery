// Versão web do registro de erros: o pacote do Sentry só é baixado quando a chave existe
// (import dinâmico), para a versão web continuar leve no 4G fraco.
import { monitoringEnvironment, scrubMonitoringEvent } from "@app/shared";
import type { ComponentType } from "react";

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

if (dsn) {
  import("@sentry/browser")
    .then((Sentry) => {
      Sentry.init({
        dsn,
        environment: monitoringEnvironment(process.env.EXPO_PUBLIC_DEMO === "1"),
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
        tracesSampleRate: 0,
        beforeSend: (event) => scrubMonitoringEvent(event),
        beforeBreadcrumb: (crumb) => (crumb.category === "console" || crumb.category === "ui.input" ? null : crumb),
      });
    })
    .catch(() => {
      // sem internet ou bloqueado: o app segue normal
    });
}

/** Na web os erros são pegos pelo navegador; a tela raiz fica igual. */
export function withMonitoring<P extends Record<string, unknown>>(Root: ComponentType<P>): ComponentType<P> {
  return Root;
}
