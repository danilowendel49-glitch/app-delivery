import { BRAND_NAME, DEMO_ACCOUNTS, DEMO_PASSWORD } from "@app/shared";
import Link from "next/link";

const AREAS = [
  { href: "/loja", title: "Painel da loja", text: "Pedidos, cardápio e repasses da loja." },
  { href: "/cidade", title: "Painel da cidade", text: "Operação do franqueado: pedidos, lojas, entregadores." },
  { href: "/rede", title: "Painel da rede", text: "Todas as cidades, franquias e royalties." },
] as const;

const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

/** Na demonstração, as três pontas ficam no mesmo endereço: /app, /parceiro e os painéis. Cada uma instala como app. */
const DEMO_AREAS = [
  { href: "/app", icon: "cliente", title: "App do cliente", text: "Escolher a loja, montar a sacola, pagar e acompanhar o pedido.", app: "cliente", external: true },
  { href: "/parceiro", icon: "entregador", title: "App empresarial", text: "Entregador: ficar online, aceitar corridas e entregar com código. Loja: pedidos, cardápio e promoções no celular.", app: "parceiro", external: true },
  { href: "/entrar?area=loja", icon: "loja", title: "Painel da loja", text: "Receber pedidos com alerta, cardápio, horários e repasses.", app: "/loja", external: false },
  { href: "/entrar?area=cidade", icon: "cidade", title: "Painel da cidade", text: "Central de pedidos, lojas, entregadores, cupons e avisos.", app: "/cidade", external: false },
  { href: "/entrar?area=rede", icon: "rede", title: "Painel da rede", text: "Todas as cidades, franquias e royalties.", app: "/rede", external: false },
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
      <div className="card demo-big">
        <div>
          <h2>Ver tudo junto no computador</h2>
          <p>Cliente e entregador em formato de celular, lado a lado, com o painel da loja (ou da cidade) ao lado, tudo ao vivo.</p>
        </div>
        <Link href="/aparelhos" className="button">Abrir &quot;Ver tudo junto&quot; →</Link>
      </div>
      <div className="cards">
        {DEMO_AREAS.map((a) => {
          const people = DEMO_ACCOUNTS.filter((d) => (a.external ? d.app === a.app : d.home === a.app));
          const body = (
            <>
              <div className="install-row">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/icones/${a.icon}-192.png`} alt="" />
                <h2>{a.title}</h2>
              </div>
              <p>{a.text}</p>
              <div className="who">
                {people.map((p) => (
                  <div key={p.email}>{p.label}: <code>{p.email}</code></div>
                ))}
              </div>
              <span className="open">Abrir e instalar →</span>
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
        <h2>Usar como aplicativo (ícone na tela, sem a barra do navegador)</h2>
        <p>Cada parte vira um app separado, com ícone e login próprios. Abra a parte e toque no botão escuro &quot;Instalar&quot; que aparece no canto.</p>
        <div className="demo-steps">
          <div>
            <b>Celular Android (Chrome)</b>
            <ol>
              <li>Abra a parte pelo link acima.</li>
              <li>Toque em <b>Instalar</b> no aviso do canto (ou no menu ⋮ &gt; <b>Instalar app</b>).</li>
              <li>O ícone aparece na tela inicial, junto com os outros apps.</li>
            </ol>
          </div>
          <div>
            <b>iPhone (Safari)</b>
            <ol>
              <li>Abra a parte pelo link acima no Safari.</li>
              <li>Toque em <b>Compartilhar</b> (o quadrado com a seta).</li>
              <li>Toque em <b>Adicionar à Tela de Início</b>.</li>
            </ol>
          </div>
          <div>
            <b>Computador (Chrome ou Edge)</b>
            <ol>
              <li>Abra a parte e clique em <b>Instalar</b> no aviso do canto (ou no ícone de instalar na barra de endereço).</li>
              <li>O cliente e o entregador abrem numa janela do tamanho de um celular.</li>
              <li>Fica um ícone no menu Iniciar e dá para fixar na barra de tarefas.</li>
            </ol>
          </div>
        </div>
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
