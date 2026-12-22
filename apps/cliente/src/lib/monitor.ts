// Registro de erros do app (Sentry). Só liga quando EXPO_PUBLIC_SENTRY_DSN existe; sem a chave, nada é enviado.
// Nenhum dado pessoal vai junto: sem usuário, sem cabeçalhos, e telefone/e-mail/CPF/código saem do texto.
import { monitoringEnvironment, scrubMonitoringEvent } from "@app/shared";
import * as Sentry from "@sentry/react-native";
import type { ComponentType } from "react";

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

if (dsn) {
  try {
    Sentry.init({
      dsn,
      environment: monitoringEnvironment(process.env.EXPO_PUBLIC_DEMO === "1"),
      sendDefaultPii: false,
      tracesSampleRate: 0,
      enableAutoSessionTracking: false,
      attachScreenshot: false,
      beforeSend: (event) => scrubMonitoringEvent(event),
      beforeBreadcrumb: (crumb) => (crumb.category === "console" || crumb.category === "touch" ? null : crumb),
    });
  } catch {
    // monitorar nunca pode quebrar o app
  }
}

/** Envolve a tela raiz para pegar erros de tela; sem a chave, devolve a mesma tela. */
export function withMonitoring<P extends Record<string, unknown>>(Root: ComponentType<P>): ComponentType<P> {
  return dsn ? (Sentry.wrap(Root) as ComponentType<P>) : Root;
}
