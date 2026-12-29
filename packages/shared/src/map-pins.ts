/**
 * Lojas muito perto uma da outra no mapa: afasta os quadradinhos na tela e escolhe onde cabe o nome.
 * As contas são em pixels da tela; o endereço guardado da loja não muda.
 */
export type ScreenPoint = { x: number; y: number };

/** Devolve a posição de cada ponto (mesma ordem), com pelo menos `min` pixels entre eles. O primeiro fica no lugar certo. */
export function spreadPins(points: readonly ScreenPoint[], min: number): ScreenPoint[] {
  const placed: ScreenPoint[] = [];
  const free = (c: ScreenPoint) => placed.every((q) => Math.hypot(q.x - c.x, q.y - c.y) >= min - 0.01);
  for (const p of points) {
    let spot: ScreenPoint = { x: p.x, y: p.y };
    // procura em voltas cada vez maiores: o ponto sai do lugar o mínimo necessário
    for (let r = min / 4; !free(spot); r += min / 4) {
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        const c = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
        if (free(c)) { spot = c; break; }
      }
    }
    placed.push(spot);
  }
  return placed;
}

export type LabelSide = "right" | "left" | "below" | "above";
type Box = { x1: number; y1: number; x2: number; y2: number };
const hit = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/**
 * Lado do nome de cada loja, sem encostar em outro nome, em outro ponto nem na borda. `null`: não coube em lado nenhum.
 * `pins` são as lojas (quadrado de 30 px) e `dots` os outros pontos que o nome não pode cobrir.
 */
export function placePinLabels(pins: readonly (ScreenPoint & { width: number })[], dots: readonly ScreenPoint[], size: { w: number; h: number }): (LabelSide | null)[] {
  const box = (p: ScreenPoint & { width: number }, s: LabelSide): Box =>
    s === "right" ? { x1: p.x + 20, y1: p.y - 9, x2: p.x + 22 + p.width, y2: p.y + 9 }
      : s === "left" ? { x1: p.x - 22 - p.width, y1: p.y - 9, x2: p.x - 20, y2: p.y + 9 }
        : { x1: p.x - p.width / 2, x2: p.x + p.width / 2, y1: s === "below" ? p.y + 18 : p.y - 36, y2: s === "below" ? p.y + 36 : p.y - 18 };
  const solid: Box[] = [
    ...pins.map((p) => ({ x1: p.x - 17, y1: p.y - 17, x2: p.x + 17, y2: p.y + 17 })),
    ...dots.map((d) => ({ x1: d.x - 9, y1: d.y - 9, x2: d.x + 9, y2: d.y + 9 })),
  ];
  const attempt = (start: number) => {
    const sides: (LabelSide | null)[] = pins.map(() => null);
    const taken: Box[] = [];
    for (let k = 0; k < pins.length; k++) {
      const i = (start + k) % pins.length;
      const side = (["right", "left", "below", "above"] as const).find((s) => {
        const b = box(pins[i]!, s);
        return b.x1 >= 8 && b.x2 <= size.w - 8 && b.y1 >= 4 && b.y2 <= size.h - 4 && ![...solid, ...taken].some((o) => hit(b, o));
      });
      if (side) { sides[i] = side; taken.push(box(pins[i]!, side)); }
    }
    return sides;
  };
  // começa por uma loja diferente de cada vez e fica com a tentativa que mostra mais nomes
  let best = attempt(0);
  const count = (l: (LabelSide | null)[]) => l.filter(Boolean).length;
  for (let s = 1; s < Math.min(pins.length, 20) && count(best) < pins.length; s++) {
    const next = attempt(s);
    if (count(next) > count(best)) best = next;
  }
  return best;
}
