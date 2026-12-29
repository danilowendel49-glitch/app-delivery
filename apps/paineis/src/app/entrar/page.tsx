"use client";

import { BRAND_NAME, DEMO_PASSWORD, demoAccountsFor, formatPhoneBR, loginBlockedMessage, normalizePhoneBR, parseLoginGuard, wrongCodeMessage, type DemoAccount } from "@app/shared";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { currentArea, getSupabase, isPanelArea, supabaseConfigured, endCityVisit } from "@/lib/supabase";

const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

/**
 * Depois de entrar, abre o painel recarregando a página: o painel que pediu o login pode ter ficado
 * guardado na memória do navegador ainda "sem login" e mandaria a pessoa de volta para cá.
 */
const noSubscribe = () => () => {};

function enter(path: string) {
  window.location.replace(path);
}

export default function Entrar() {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cada painel tem o próprio login: /entrar?area=loja guarda a sessão só do painel da loja.
  const area = useSyncExternalStore(noSubscribe, currentArea, () => null);

  // Quem veio entrar como cidade usa o login da cidade, mesmo que a rede tenha visitado uma cidade nesta aba
  useEffect(() => { if (area === "cidade") endCityVisit(); }, [area]);

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const normalized = normalizePhoneBR(phoneInput);
    if (!normalized) return setError("Confira o número com DDD. Ex.: (62) 99999-1234");
    setBusy(true);
    const guard = parseLoginGuard((await getSupabase().rpc("login_status", { phone: normalized })).data);
    if (guard.locked) { setBusy(false); return setError(loginBlockedMessage(guard)); }
    const { error: err } = await getSupabase().auth.signInWithOtp({ phone: normalized });
    setBusy(false);
    if (err) return setError("Não conseguimos enviar o código agora. Tente de novo em instantes.");
    setPhone(normalized);
    setStep("code");
  }

  async function confirmCode(e: FormEvent) {
    e.preventDefault();
    if (!phone) return;
    setError(null);
    setBusy(true);
    const { error: err } = await getSupabase().auth.verifyOtp({ phone, token: code.trim(), type: "sms" });
    if (err) {
      // Só código recusado conta como erro (queda de internet não). No terceiro, o banco bloqueia por 15 minutos.
      const refused = typeof err.status === "number" && err.status >= 400 && err.status < 500 && err.status !== 429;
      const guard = refused ? parseLoginGuard((await getSupabase().rpc("login_failed", { phone })).data) : null;
      setBusy(false);
      if (guard?.locked) setCode("");
      return setError(guard ? wrongCodeMessage(guard) : "Sem conexão. Confira a internet e tente de novo.");
    }
    void getSupabase().rpc("login_ok");
    setBusy(false);
    enter(area ? `/${area}` : "/");
  }

  async function demoLogin(account: DemoAccount) {
    setError(null);
    setBusy(true);
    const target = account.home?.split("/")[1];
    const { error: err } = await getSupabase(isPanelArea(target) ? target : area).auth.signInWithPassword({ email: account.email, password: DEMO_PASSWORD });
    setBusy(false);
    if (err) return setError("Não deu para entrar na demonstração. Confira se o banco de demonstração foi carregado.");
    enter(account.home ?? "/");
  }

  return (
    <main className="page narrow">
      <h1 className="brand">{BRAND_NAME}</h1>
      {!supabaseConfigured && <p className="error">Falta configurar o servidor no arquivo .env (veja o README).</p>}
      {step === "phone" ? (
        <form className="card form" onSubmit={sendCode}>
          <h2>Entre com seu celular</h2>
          <p>Vamos mandar um código de 6 números. Não precisa de senha.</p>
          <input inputMode="tel" autoComplete="tel" placeholder="(62) 99999-1234" value={phoneInput}
                 onChange={(e) => setPhoneInput(e.target.value)} aria-label="Celular" />
          <button className="button" disabled={busy}>{busy ? "Enviando…" : "Receber código"}</button>
        </form>
      ) : (
        <form className="card form" onSubmit={confirmCode}>
          <h2>Digite o código</h2>
          <p>Enviamos para {phone ? formatPhoneBR(phone) : ""}.</p>
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code}
                 onChange={(e) => setCode(e.target.value)} aria-label="Código" className="code" />
          <button className="button" disabled={busy || code.trim().length < 6}>{busy ? "Entrando…" : "Entrar"}</button>
          <button type="button" className="linkbtn" onClick={() => { setStep("phone"); setCode(""); }}>Trocar número</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
      {DEMO && (
        <section className="card form demo-logins">
          <h2>Demonstração</h2>
          <p>Entre com um toque, sem código. Os dados são de teste.</p>
          {demoAccountsFor("paineis").filter((a) => !area || a.home === `/${area}`).map((a) => (
            <button key={a.email} type="button" className="button ghost" disabled={busy} onClick={() => demoLogin(a)}>
              <strong>{a.label}</strong> <span>{a.hint}</span>
            </button>
          ))}
        </section>
      )}
    </main>
  );
}
