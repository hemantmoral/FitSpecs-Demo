import type { ReactNode } from "react";
import { PageHeader } from "@/components/PageHeader";
import SiteFooter from "@/components/SiteFooter";

interface InformationPageProps {
  title: string;
  intro: string;
  children: ReactNode;
}

export default function InformationPage({
  title,
  intro,
  children,
}: InformationPageProps) {
  return (
    <>
      <PageHeader backHref="/" backLabel="Home" />
      <main className="mx-auto w-full max-w-[980px] flex-1 px-5 py-12 text-text-primary">
        <div className="max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-primary">
            FitSpecs
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-[-0.04em] sm:text-4xl">
            {title}
          </h1>
          <p className="mt-4 text-base leading-7 text-text-secondary">{intro}</p>
          <div className="mt-10 space-y-8">{children}</div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
