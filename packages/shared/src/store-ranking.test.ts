import { describe, expect, it } from "vitest";
import { sortStoresForApp, storeOrderMode, storeScore, type OrderableStore } from "./store-ranking";

const names = (l: OrderableStore[]) => l.map((s) => s.name);

describe("ordem das lojas no app", () => {
  const lojas: OrderableStore[] = [
    { name: "Longe Boa", open: true, rating: 4.9, prep_minutes: 30, distanceM: 6000, position: 3 },
    { name: "Perto Média", open: true, rating: 4.2, prep_minutes: 30, distanceM: 400, position: 2 },
    { name: "Destaque", open: true, rating: 3.5, prep_minutes: 50, distanceM: 5000, featured: true, position: 1 },
    { name: "Fechada Perto", open: false, rating: 5, prep_minutes: 10, distanceM: 100, featured: true, position: 4 },
  ];

  it("modo desconhecido vira o misturado", () => {
    expect(storeOrderMode(undefined)).toBe("misturada");
    expect(storeOrderMode("perto")).toBe("perto");
    expect(storeOrderMode("qualquer")).toBe("misturada");
  });

  it("misturada: destaque no alto, depois a nota; fechada sempre no fim", () => {
    expect(names(sortStoresForApp(lojas, "misturada"))).toEqual(["Destaque", "Perto Média", "Longe Boa", "Fechada Perto"]);
  });

  it("perto: só a distância", () => {
    expect(names(sortStoresForApp(lojas, "perto"))).toEqual(["Perto Média", "Destaque", "Longe Boa", "Fechada Perto"]);
  });

  it("manual: a posição da cidade", () => {
    expect(names(sortStoresForApp(lojas, "manual"))).toEqual(["Destaque", "Perto Média", "Longe Boa", "Fechada Perto"]);
  });

  it("o cliente pode reordenar por avaliação e por rapidez", () => {
    expect(names(sortStoresForApp(lojas, "manual", "avaliacao"))).toEqual(["Longe Boa", "Perto Média", "Destaque", "Fechada Perto"]);
    expect(names(sortStoresForApp(lojas, "misturada", "rapidas"))[0]).toBe("Perto Média");
  });

  it("sem endereço do cliente, a distância não pesa e a avaliação decide", () => {
    const sem = lojas.map((s) => ({ ...s, distanceM: null, featured: false }));
    expect(names(sortStoresForApp(sem, "misturada")).slice(0, 2)).toEqual(["Longe Boa", "Perto Média"]);
    // e no modo "perto" cai na ordem da cidade
    expect(names(sortStoresForApp(sem, "perto"))).toEqual(["Destaque", "Perto Média", "Longe Boa", "Fechada Perto"]);
  });

  it("loja nova sem avaliação não vai para o fim", () => {
    const nova = storeScore({ name: "Nova", open: true, rating: null, prep_minutes: 30 });
    const ruim = storeScore({ name: "Ruim", open: true, rating: 3, prep_minutes: 30 });
    expect(nova).toBeGreaterThan(ruim);
  });

  it("não altera a lista original", () => {
    const copia = [...lojas];
    sortStoresForApp(lojas, "perto");
    expect(lojas).toEqual(copia);
  });
});
