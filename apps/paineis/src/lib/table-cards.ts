"use client";

import { useEffect } from "react";

/**
 * No celular, a tabela que não cabe na largura vira uma lista de cartões:
 * cada linha é um cartão e cada célula mostra o nome da coluna ao lado do valor.
 * Só muda quem passaria da borda; tabela que cabe continua tabela.
 */
const PHONE = "(max-width: 600px)";

function label(table: HTMLTableElement) {
  const heads = [...table.querySelectorAll<HTMLTableCellElement>("thead tr:last-child th")];
  const names: string[] = [];
  for (const th of heads) for (let i = 0; i < (th.colSpan || 1); i++) names.push(th.textContent?.trim() ?? "");
  for (const tr of table.querySelectorAll<HTMLTableRowElement>("tbody tr")) {
    let col = 0;
    for (const td of tr.cells) {
      const name = td.colSpan > 1 ? "" : (names[col] ?? "");
      if (td.dataset.label !== name) td.dataset.label = name;
      col += td.colSpan || 1;
    }
  }
}

function check(root: ParentNode) {
  const phone = window.matchMedia(PHONE).matches;
  for (const t of root.querySelectorAll<HTMLTableElement>("table.table:not(.stores-cards):not(.keep-table)")) {
    if (!phone) { t.classList.remove("as-cards"); continue; }
    const box = t.parentElement;
    if (!box) continue;
    t.classList.remove("as-cards");
    const wide = t.scrollWidth > box.clientWidth + 2;
    if (wide) { label(t); t.classList.add("as-cards"); }
  }
}

export function useTableCards(key: string) {
  useEffect(() => {
    const main = document.querySelector("main") ?? document.body;
    let frame = 0;
    const run = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => check(main)); };
    run();
    const mo = new MutationObserver(run);
    mo.observe(main, { childList: true, subtree: true });
    const mq = window.matchMedia(PHONE);
    mq.addEventListener("change", run);
    window.addEventListener("resize", run);
    return () => { cancelAnimationFrame(frame); mo.disconnect(); mq.removeEventListener("change", run); window.removeEventListener("resize", run); };
  }, [key]);
}
