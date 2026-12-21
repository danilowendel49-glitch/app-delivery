import { Redirect } from "expo-router";
import type { ReactNode } from "react";
import { useSession } from "../lib/session";
import { Loading } from "./ui";

/** Telas que só fazem sentido com login (pagamento, acompanhar pedido, conversa). Sem login, vai para o login e volta. */
export function RequireLogin({ next, children }: { next: string; children: ReactNode }) {
  const { session, loading, needsSignup } = useSession();
  if (loading) return <Loading />;
  if (!session || needsSignup) return <Redirect href={{ pathname: "/entrar", params: { next } }} />;
  return <>{children}</>;
}
