import type { Metadata } from "next";
import Link from "next/link";
import LegalShell from "@/components/legal-shell";

export const metadata: Metadata = {
  title: "Suporte — PING CHAT",
  description: "Entre em contato com a equipe do Ping Chat para obter ajuda com sua conta e suas automações.",
};

export default function SupportPage() {
  return (
    <LegalShell title="Suporte do PING CHAT" description="Ajuda com o aplicativo, sua conta e suas automações." updatedAt="30 de novembro de 2026">
      <section>
        <h2 className="text-xl font-bold text-foreground">Fale com a equipe</h2>
        <p className="mt-3">
          Escreva para <a className="underline" href="mailto:contato@pingchatbr.app">contato@pingchatbr.app</a>.
          Informe o e-mail cadastrado, a etapa em que precisou de ajuda e, se estiver no aplicativo, a versão e o sistema do dispositivo.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-bold text-foreground">Dados e conta</h2>
        <p className="mt-3">
          Consulte a <Link className="underline" href="/privacy">política de privacidade</Link> e o
          procedimento de <Link className="underline" href="/data-deletion">exclusão de dados e conta</Link>.
        </p>
      </section>
    </LegalShell>
  );
}
