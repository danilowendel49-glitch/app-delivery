import type { Metadata } from "next";

export const metadata: Metadata = { title: "Peças dos painéis", robots: { index: false, follow: false } };

export default function PiecesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
