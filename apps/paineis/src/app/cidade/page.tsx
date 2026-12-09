import Link from "next/link";

export default function Page() {
  return (
    <main className="page">
      <Link href="/" className="muted">← Voltar</Link>
      <h1 className="brand">Painel da cidade</h1>
      <p className="muted">Central de pedidos, repasses de segunda e aprovações (etapa 8).</p>
    </main>
  );
}
