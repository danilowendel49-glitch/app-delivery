"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const PHONE_W = 390;
const PHONE_H = 844;
const BEZEL = 10;

const PHONES = [
  { src: "/app", title: "App do cliente" },
  { src: "/parceiro", title: "App empresarial (entregador ou loja)" },
] as const;

const PANELS = [
  { id: "loja", src: "/loja", title: "Painel da loja" },
  { id: "cidade", src: "/cidade", title: "Painel da cidade" },
  { id: "rede", src: "/rede", title: "Painel da rede" },
  { id: "nenhum", src: null, title: "Só os celulares" },
] as const;

type PanelId = (typeof PANELS)[number]["id"];

function useFitScale() {
  const [scale, setScale] = useState(0.8);
  useEffect(() => {
    const fit = () => setScale(Math.min(1, Math.max(0.5, (window.innerHeight - 118) / (PHONE_H + BEZEL * 2))));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return scale;
}

function Phone({ src, title, scale, version }: { src: string; title: string; scale: number; version: number }) {
  const w = (PHONE_W + BEZEL * 2) * scale;
  const h = (PHONE_H + BEZEL * 2) * scale;
  return (
    <section className="device">
      <header className="device-head">
        <strong>{title}</strong>
        <a href={src} target="_blank" rel="noreferrer">Abrir sozinho ↗</a>
      </header>
      <div className="phone" style={{ width: w, height: h }}>
        <div className="phone-inner" style={{ width: PHONE_W + BEZEL * 2, height: PHONE_H + BEZEL * 2, transform: `scale(${scale})` }}>
          <iframe key={version} src={src} title={title} width={PHONE_W} height={PHONE_H} allow="geolocation; clipboard-write" />
        </div>
      </div>
    </section>
  );
}

export function Devices() {
  const scale = useFitScale();
  const [panel, setPanel] = useState<PanelId>("loja");
  const [version, setVersion] = useState(0);
  const current = PANELS.find((p) => p.id === panel)!;
  const height = (PHONE_H + BEZEL * 2) * scale;

  return (
    <main className="devices-page">
      <div className="devices-bar">
        <Link href="/" className="muted">← Demonstração</Link>
        <h1>Ver tudo junto</h1>
        <div className="devices-tabs" role="group" aria-label="Painel ao lado">
          {PANELS.map((p) => (
            <button key={p.id} type="button" className={p.id === panel ? "active" : ""} onClick={() => setPanel(p.id)}>{p.title}</button>
          ))}
        </div>
        <button type="button" className="button ghost small" onClick={() => setVersion((v) => v + 1)}>↻ Recarregar tudo</button>
      </div>
      <p className="devices-tip">
        Cada tela é um app separado, com o próprio login: faça o pedido no cliente e veja chegar na loja e no entregador ao mesmo tempo.
      </p>
      <div className="devices-row">
        {PHONES.map((p) => <Phone key={p.src} {...p} scale={scale} version={version} />)}
        {current.src && (
          <section className="device panel-device">
            <header className="device-head">
              <strong>{current.title}</strong>
              <a href={current.src} target="_blank" rel="noreferrer">Abrir sozinho ↗</a>
            </header>
            <div className="panel-frame" style={{ height }}>
              <iframe key={`${current.id}-${version}`} src={current.src} title={current.title} allow="geolocation; clipboard-write" />
            </div>
          </section>
        )}
      </div>
      <p className="devices-narrow">Esta tela é para computador. No celular, volte e instale cada app pelo botão &quot;Instalar&quot;.</p>
    </main>
  );
}
