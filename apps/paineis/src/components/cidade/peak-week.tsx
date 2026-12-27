"use client";

// Semana do pico em quadro (Torre de controle, 26/12): 7 dias x 24 horas. As horas já marcadas como pico
// aparecem pintadas. Arrastar numa linha escolhe o dia e as horas e preenche o "Novo horário de pico" logo
// abaixo; quem cria é o mesmo botão de sempre, nada muda nas regras.
import { useState } from "react";

type Window = { id: string; weekday: number; start_time: string; end_time: string };
const SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const pad = (n: number) => String(n).padStart(2, "0");

export function PeakWeek({ windows, nowId, onPick }: {
  windows: Window[]; nowId: string | null; onPick: (day: number, start: string, end: string) => void;
}) {
  const [drag, setDrag] = useState<{ day: number; from: number; to: number } | null>(null);
  const covered = (day: number, h: number) => windows.find((w) => w.weekday === day && toMin(w.start_time) < (h + 1) * 60 && toMin(w.end_time) > h * 60);
  const inDrag = (day: number, h: number) => !!drag && drag.day === day && h >= Math.min(drag.from, drag.to) && h <= Math.max(drag.from, drag.to);
  const finish = () => {
    if (!drag) return;
    const a = Math.min(drag.from, drag.to), b = Math.max(drag.from, drag.to) + 1;
    onPick(drag.day, `${pad(a)}:00`, b >= 24 ? "23:59" : `${pad(b)}:00`);
    setDrag(null);
  };
  const total = windows.reduce((s, w) => s + Math.max(0, toMin(w.end_time) - toMin(w.start_time)), 0);
  return (
    <section className="card stack pw" aria-label="Semana do pico">
      <div className="row">
        <div>
          <h2>Semana do pico</h2>
          <p className="muted">{windows.length ? `${Math.round(total / 60)} horas de pico por semana.` : "Nenhum horário de pico ainda."} Arraste numa linha para escolher o dia e as horas de um novo pico.</p>
        </div>
        <div className="pw-legend" aria-hidden="true"><span><i className="on" />Pico</span><span><i className="now" />Valendo agora</span><span><i className="pick" />Escolhido</span></div>
      </div>
      <div className="pw-grid" role="grid" onMouseLeave={() => setDrag(null)} onMouseUp={finish}>
        <span />
        {HOURS.map((h) => <span key={h} className="pw-h" aria-hidden="true">{h % 3 === 0 ? `${pad(h)}h` : ""}</span>)}
        {SHORT.map((d, day) => (
          <div key={d} role="row" className="pw-row">
            <span className="pw-day">{d}</span>
            {HOURS.map((h) => {
              const w = covered(day, h);
              const cls = inDrag(day, h) ? "pick" : w ? (w.id === nowId ? "now" : "on") : "";
              return (
                <button key={h} type="button" role="gridcell" className={`pw-cell ${cls}`}
                  aria-label={`${d} ${pad(h)}h${w ? ", já é pico" : ""}`}
                  onMouseDown={(e) => { e.preventDefault(); setDrag({ day, from: h, to: h }); }}
                  onMouseEnter={() => setDrag((cur) => (cur && cur.day === day ? { ...cur, to: h } : cur))}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(day, `${pad(h)}:00`, h === 23 ? "23:59" : `${pad(h + 1)}:00`); } }} />
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
