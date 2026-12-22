// Registro de erros do servidor dos painéis (Sentry). Só liga com SENTRY_DSN (ou NEXT_PUBLIC_SENTRY_DSN).
import { monitoringEnvironment, scrubMonitoringEvent } from "@app/shared";
import * as Sentry from "@sentry/nextjs";

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;

export async function register() {
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: monitoringEnvironment(process.env.NEXT_PUBLIC_DEMO === "1"),
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    tracesSampleRate: 0,
    beforeSend: (event) => scrubMonitoringEvent(event),
  });
}

export const onRequestError: typeof Sentry.captureRequestError = (...args) => {
  if (dsn) Sentry.captureRequestError(...args);
};
