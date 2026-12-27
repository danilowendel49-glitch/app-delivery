"use client";

import { Loading } from "@/components/ui";
import { secondFactorErrorMessage } from "@app/shared";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { getSupabase } from "@/lib/supabase";
import { askConfirm } from "@/lib/ask";

/**
 * Dois fatores das contas da cidade e da rede.
 * Além do código que chega no celular (SMS), a pessoa confirma um código de 6 números de um aplicativo
 * autenticador (Google Authenticator, Microsoft Authenticator, Authy). O banco só libera os dados da
 * cidade e da rede depois dessa confirmação: estas telas só conduzem a pessoa.
 */
export type TwoFactorLock = { locked: boolean; seconds_left: number; attempts_left: number };
export type SecurityState = { team: boolean; required: boolean; has_factor: boolean; verified: boolean; lock?: TwoFactorLock };

async function readSecurity(): Promise<SecurityState | null> {
  const { data, error } = await getSupabase().rpc("my_security");
  return error ? null : (data as unknown as SecurityState);
}

/** Texto do bloqueio de 3 erros (o banco conta os erros e segura o acesso por 15 minutos). */
export function lockMessage(lock: TwoFactorLock | undefined): string | null {
  if (!lock) return null;
  if (lock.locked) {
    const min = Math.max(1, Math.ceil(lock.seconds_left / 60));
    return `Muitas tentativas erradas. Espere ${min} ${min === 1 ? "minuto" : "minutos"} e tente de novo.`;
  }
  if (lock.attempts_left < 3) {
    return `Código errado. ${lock.attempts_left === 1 ? "Resta 1 tentativa" : `Restam ${lock.attempts_left} tentativas`} antes de bloquear por 15 minutos.`;
  }
  return null;
}

export function useSecurity() {
  const [state, setState] = useState<SecurityState | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    getSupabase().rpc("my_security").then(({ data, error }) => {
      if (error) setFailed(true); else setState(data as unknown as SecurityState);
    });
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { state, failed, reload };
}

async function verifiedFactorId(): Promise<string | null> {
  const { data } = await getSupabase().auth.mfa.listFactors();
  return data?.totp?.[0]?.id ?? null;
}

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input className="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" aria-label="Código de 6 números do aplicativo"
      value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} autoFocus />
  );
}

/** Pede o código do aplicativo autenticador para quem já cadastrou. */
export function TwoFactorChallenge({ onDone, lock }: { onDone: () => void; lock?: TwoFactorLock }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(lock?.locked ? lockMessage(lock) : null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const before = await readSecurity();
    if (before?.lock?.locked) { setBusy(false); setCode(""); return setError(lockMessage(before.lock)); }
    const factorId = await verifiedFactorId();
    if (!factorId) { setBusy(false); return setError("Não achamos o seu segundo fator. Saia e entre de novo."); }
    const { error: err } = await getSupabase().auth.mfa.challengeAndVerify({ factorId, code });
    // Quem decide é o banco: com 3 erros em 15 minutos ele não libera os dados, mesmo com o código certo.
    const after = await readSecurity();
    setBusy(false);
    if (err || (after && !after.verified)) {
      setCode("");
      return setError(lockMessage(after?.lock) ?? secondFactorErrorMessage(err?.message));
    }
    onDone();
  };

  return (
    <form className="card form" onSubmit={submit}>
      <h2>Confirme que é você</h2>
      <p>Abra o aplicativo autenticador no seu celular e digite o código de 6 números que aparece para este painel.</p>
      <CodeInput value={code} onChange={setCode} />
      <button className="button" disabled={busy || code.length < 6}>{busy ? "Conferindo…" : "Confirmar"}</button>
      {error ? <p className="error">{error}</p> : null}
      <p className="muted small-up">Perdeu o celular? Peça para a conta da rede zerar o seu segundo fator.</p>
    </form>
  );
}

/** Cadastro do segundo fator: mostra o QR code, a pessoa lê com o aplicativo e confirma o primeiro código. */
/** O Supabase devolve o desenho do QR como texto solto; sem codificar, o "#" das cores quebra a imagem. */
export function qrImageSrc(qr: string): string {
  const prefix = "data:image/svg+xml;utf-8,";
  const svg = qr.startsWith(prefix) ? qr.slice(prefix.length) : qr;
  if (!svg.trimStart().startsWith("<")) return qr;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function TwoFactorEnroll({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const mfa = getSupabase().auth.mfa;
      // cadastro que ficou pela metade é apagado para começar um novo
      const { data: list } = await mfa.listFactors();
      for (const f of list?.all ?? []) if (f.status === "unverified") await mfa.unenroll({ factorId: f.id });
      // O Supabase só monta o QR code para conta com e-mail; quem entra só pelo telefone recebe um endereço interno.
      await getSupabase().rpc("two_factor_prepare");
      const { data, error: err } = await mfa.enroll({ factorType: "totp", friendlyName: `Painel ${new Date().toISOString().slice(0, 16)}` });
      if (!active) return;
      if (err || !data) return setError("Não deu para começar o cadastro agora. Tente de novo em instantes.");
      setFactor({ id: data.id, qr: qrImageSrc(data.totp.qr_code), secret: data.totp.secret });
    })();
    return () => { active = false; };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!factor) return;
    setBusy(true);
    setError(null);
    const { error: err } = await getSupabase().auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (err) {
      const after = await readSecurity();
      setBusy(false);
      setCode("");
      return setError(lockMessage(after?.lock) ?? secondFactorErrorMessage(err.message));
    }
    setBusy(false);
    onDone();
  };

  return (
    <form className="card form" onSubmit={submit}>
      <h2>Cadastrar o segundo fator</h2>
      <ol className="tf-steps">
        <li>Instale no celular um aplicativo autenticador: Google Authenticator, Microsoft Authenticator ou Authy. É grátis.</li>
        <li>No aplicativo, toque em adicionar conta e aponte a câmera para o quadrado abaixo.</li>
        <li>Digite aqui o código de 6 números que o aplicativo mostrar.</li>
      </ol>
      {factor ? (
        <>
          <img className="qr" src={factor.qr} alt="QR code para o aplicativo autenticador" width={200} height={200} />
          <p className="muted small-up">Não consegue ler o quadrado? Digite esta chave no aplicativo: <code>{factor.secret}</code></p>
          <CodeInput value={code} onChange={setCode} />
          <button className="button" disabled={busy || code.length < 6}>{busy ? "Conferindo…" : "Ativar"}</button>
        </>
      ) : error ? null : <p className="muted">Preparando…</p>}
      {error ? <p className="error">{error}</p> : null}
      {onCancel ? <button type="button" className="linkbtn" onClick={onCancel}>Agora não</button> : null}
    </form>
  );
}

/** Porta dos painéis da cidade e da rede: só mostra o painel depois do segundo fator, quando ele é devido. */
export function TwoFactorGate({ area, onSignOut, children }: { area: string; onSignOut: () => void; children: ReactNode }) {
  const { state, failed } = useSecurity();
  // Se a consulta falhar, o painel abre: quem protege os dados é o banco, não esta tela.
  if (failed) return <>{children}</>;
  if (!state) return <main className="page"><Loading kind="page" /></main>;
  const needsCode = state.has_factor && !state.verified;
  const needsEnroll = state.team && state.required && !state.has_factor;
  if (!needsCode && !needsEnroll) return <>{children}</>;
  // Depois de confirmar, a página recarrega para todas as telas buscarem os dados já com a sessão nova.
  const done = () => window.location.reload();
  return (
    <main className="page narrow">
      <h1 className="brand">{area}</h1>
      {needsCode ? <TwoFactorChallenge onDone={done} lock={state.lock} /> : (
        <>
          <p>A rede exige o segundo fator para as contas da cidade e da rede. Leva 2 minutos e só precisa ser feito uma vez.</p>
          <TwoFactorEnroll onDone={done} />
        </>
      )}
      <button type="button" className="linkbtn" onClick={onSignOut}>Sair</button>
    </main>
  );
}

/** Cartão "Segundo fator" da própria conta: ativar ou remover. */
export function TwoFactorCard() {
  const { state, reload } = useSecurity();
  const [enrolling, setEnrolling] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!state) return null;

  const remove = async () => {
    if (!(await askConfirm("A conta volta a entrar só com o código do telefone.", { title: "Remover o segundo fator?", ok: "Remover", danger: true }))) return;
    const mfa = getSupabase().auth.mfa;
    const { data } = await mfa.listFactors();
    for (const f of data?.all ?? []) {
      const { error } = await mfa.unenroll({ factorId: f.id });
      if (error) return setMsg({ ok: false, text: "Não deu para remover agora. Saia, entre de novo e tente outra vez." });
    }
    await getSupabase().auth.refreshSession();
    setMsg({ ok: true, text: "Segundo fator removido." });
    reload();
  };

  if (enrolling) {
    return <TwoFactorEnroll onCancel={() => setEnrolling(false)} onDone={() => window.location.reload()} />;
  }
  return (
    <section className="card stack">
      <h2>Segundo fator da sua conta</h2>
      {state.has_factor ? (
        <>
          <p><span className="ok-text">Ativo.</span> Ao entrar no painel, além do código do SMS, você confirma o código do aplicativo autenticador.</p>
          {state.required
            ? <p className="muted small-up">A rede exige o segundo fator, por isso ele não pode ser removido por aqui.</p>
            : <div><button className="btn sm" onClick={remove}>Remover</button></div>}
        </>
      ) : (
        <>
          <p>Ainda não ativado. Com ele, mesmo que alguém pegue o seu chip ou o seu código de SMS, não entra no painel sem o seu celular.</p>
          <div><button className="btn primary sm" onClick={() => setEnrolling(true)}>Ativar agora</button></div>
        </>
      )}
      {msg ? <p className={msg.ok ? "ok-msg" : "error"}>{msg.text}</p> : null}
    </section>
  );
}
