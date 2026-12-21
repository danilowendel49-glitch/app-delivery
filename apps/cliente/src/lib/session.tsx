import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "./supabase";

/** Primeiro acesso: falta o nome ou o aceite dos termos (versão atual). */
export type SignupState = { needs_name: boolean; needs_terms: boolean; full_name: string | null; terms_version: string };

type SessionState = {
  session: Session | null;
  loading: boolean;
  /** null enquanto carrega ou sem login */
  signup: SignupState | null;
  /** true quando o cliente entrou mas ainda não informou o nome ou não aceitou os termos */
  needsSignup: boolean;
  refreshSignup: () => Promise<void>;
};

const SessionContext = createContext<SessionState>({
  session: null, loading: true, signup: null, needsSignup: false, refreshSignup: async () => undefined,
});

async function loadSignup(): Promise<SignupState | null> {
  const { data, error } = await supabase.rpc("my_signup_state");
  // Sem conexão: não trava o app; confere de novo na próxima vez que abrir
  return (data as unknown as SignupState | null) ?? (error ? { needs_name: false, needs_terms: false, full_name: null, terms_version: "" } : null);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ session: Session | null; loading: boolean }>({ session: null, loading: true });
  // Guarda de quem é o estado, para não usar o do login anterior
  const [stored, setStored] = useState<{ uid: string; state: SignupState } | null>(null);
  const uid = state.session?.user.id ?? null;
  const signup = stored && stored.uid === uid ? stored.state : null;

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setState({ session: data.session, loading: false }));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setState({ session, loading: false }));
    return () => data.subscription.unsubscribe();
  }, []);

  const refreshSignup = useCallback(async () => {
    if (!uid) return;
    const value = await loadSignup();
    if (value) setStored({ uid, state: value });
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    void loadSignup().then((value) => { if (active && value) setStored({ uid, state: value }); });
    return () => { active = false; };
  }, [uid]);

  // Com login, espera saber se é o primeiro acesso antes de liberar as telas
  const loading = state.loading || (uid !== null && signup === null);
  const needsSignup = !!signup && (signup.needs_name || signup.needs_terms);

  return (
    <SessionContext.Provider value={{ session: state.session, loading, signup, needsSignup, refreshSignup }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  return useContext(SessionContext);
}
