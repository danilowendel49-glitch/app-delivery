import { BRAND_NAME, DEMO_ACCOUNTS, DEMO_PASSWORD } from "@app/shared";
import Link from "next/link";

const AREAS = [
  { href: "/loja", title: "Painel da loja", text: "Pedidos, cardápio e repasses da loja." },
  { href: "/cidade", title: "Painel da cidade", text: "Operação do franqueado: pedidos, lojas, entregadores." },
  { href: "/rede", title: "Painel da rede", text: "Todas as cidades, franquias e royalties." },
] as const;

const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

/** Na demonstração, as três pontas ficam no mesmo endereço: /app, /parceiro e os painéis. */
const DEMO_AREAS = [
  { href: "/app", title: "App do cliente", text: "Escolher a loja, montar a sacola, pagar e acompanhar o pedido.", app: "cliente", external: true },
  { href: "/parceiro", title: "App do entregador", text: "Ficar online, aceitar corridas, coletar e entregar com código.", app: "parceiro", external: true },
  { href: "/entrar", title: "Painel da loja", text: "Receber pedidos com alerta, cardápio, horários e repasses.", app: "/loja", external: false },
  { href: "/entrar", title: "Painel da cidade", text: "Central de pedidos, lojas, entregadores, cupons e avisos.", app: "/cidade", external: false },
  { href: "/entrar", title: "Painel da rede", text: "Todas as cidades, franquias e royalties.", app: "/rede", external: false },
] as const;

export default function Home() {
  if (!DEMO) {
    return (
      <main className="page">
        <h1 className="brand">{BRAND_NAME}</h1>
        <p className="muted">Escolha a área.</p>
        <div className="cards">
          {AREAS.map((a) => (
            <Link key={a.href} href={a.href} className="card">
              <h2>{a.title}</h2>
              <p>{a.text}</p>
            </Link>
          ))}
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <h1 className="brand">{BRAND_NAME} · demonstração</h1>
      <p className="demo-hero">Abra cada parte e entre com um toque no botão &quot;Demonstração&quot; da tela de entrar.</p>
      <p className="muted">Tudo aqui é de teste: lojas, clientes, pedidos e pagamentos (Pix e cartão ficam simulados).</p>
      <div className="cards">
        {DEMO_AREAS.map((a) => {
          const people = DEMO_ACCOUNTS.filter((d) => (a.external ? d.app === a.app : d.home === a.app));
          const body = (
            <>
              <h2>{a.title}</h2>
              <p>{a.text}</p>
              <div className="who">
                {people.map((p) => (
                  <div key={p.email}>{p.label}: <code>{p.email}</code></div>
                ))}
              </div>
              <span className="open">Abrir →</span>
            </>
          );
          return a.external ? (
            <a key={a.title} href={a.href} className="card demo-card">{body}</a>
          ) : (
            <Link key={a.title} href={a.href} className="card demo-card">{body}</Link>
          );
        })}
      </div>
      <div className="card demo-note">
        <h2>Um roteiro rápido</h2>
        <ol>
          <li>Abra o <b>painel da loja</b> numa aba e o <b>app do cliente</b> em outra (ou no celular).</li>
          <li>No app do cliente, faça um pedido no Burger da Praça. O painel da loja toca o alerta.</li>
          <li>Aceite e marque como pronto. Abra o <b>app do entregador</b>, fique online e aceite a corrida.</li>
          <li>No <b>painel da cidade</b>, acompanhe o pedido na central, os cupons e o cashback.</li>
        </ol>
        <p>Senha de todas as contas, se pedir: <code>{DEMO_PASSWORD}</code>. Os dados voltam ao normal quando a demonstração é recarregada.</p>
      </div>
    </main>
  );
}
