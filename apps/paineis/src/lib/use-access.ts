"use client";

import type { Role } from "@app/shared";
import type { Session } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { getSupabase } from "./supabase";

export type Access = {
  loading: boolean;
  session: Session | null;
  name: string | null;
  roles: { role: Role; city_id: string | null; store_id: string | null; permissions: string[] }[];
};

/** Quem está logado e quais papéis tem. */
export function useAccess(): Access {
  const [state, setState] = useState<Access>({ loading: true, session: null, name: null, roles: [] });

  useEffect(() => {
    const supabase = getSupabase();
    let active = true;
    async function load(session: Session | null) {
      if (!session) return active && setState({ loading: false, session: null, name: null, roles: [] });
      const [{ data: profile }, { data: roles }] = await Promise.all([
        supabase.from("profiles").select("full_name").eq("id", session.user.id).single(),
        supabase.from("user_roles").select("role, city_id, store_id, permissions").eq("profile_id", session.user.id),
      ]);
      if (active) setState({ loading: false, session, name: profile?.full_name ?? null, roles: roles ?? [] });
    }
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, session) => void load(session));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  return state;
}
