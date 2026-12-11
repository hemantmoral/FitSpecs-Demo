import type { Metadata } from "next";
import InformationPage from "@/components/InformationPage";
import { createGmailComposeUrl } from "@/lib/gmail";

export const metadata: Metadata = {
  title: "Terms | FitSpecs",
  description: "Terms for using the FitSpecs website and compatibility information.",
};

export default function TermsPage() {
  return (
    <InformationPage
      title="Terms of use"
      intro="Last updated December 11, 2026. By using FitSpecs, you agree to use the site responsibly and verify important compatibility decisions."
    >
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Informational service</h2>
        <p className="text-sm leading-6 text-text-secondary">
          FitSpecs presents laptop and component information to support research.
          It is not a manufacturer warranty, a repair instruction, or a
          guarantee that a part will work in a particular device.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Verify before buying or repairing</h2>
        <p className="text-sm leading-6 text-text-secondary">
          Records can be incomplete, outdated, or affected by device revisions
          and regional configurations. Check the exact model and part number
          against the cited manufacturer documentation and consult a qualified
          technician where appropriate. You are responsible for confirming a
          part is suitable before purchase or installation.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Acceptable use</h2>
        <p className="text-sm leading-6 text-text-secondary">
          Do not misuse the site, interfere with its operation, attempt
          unauthorized access, or submit content you do not have permission to
          share. If you use photo identification or a workspace, provide
          accurate information and keep your sign-in details secure.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Availability and third-party material</h2>
        <p className="text-sm leading-6 text-text-secondary">
          Features and records may change or be unavailable. Manufacturer names,
          trademarks, and linked documents belong to their respective owners.
          FitSpecs is independent and does not imply manufacturer endorsement.
          To the extent permitted by law, the site is provided without
          warranties regarding completeness, accuracy, availability, or fitness
          for a particular purpose.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Corrections and questions</h2>
        <p className="text-sm leading-6 text-text-secondary">
          To report an inaccurate record or ask about these terms, use the{" "}
          <a
            className="font-semibold text-brand-primary underline"
            href="/data-correction/"
          >
            data correction page
          </a>{" "}
          or email{" "}
          <a
            className="font-semibold text-brand-primary underline"
            href={createGmailComposeUrl({ subject: "FitSpecs terms question" })}
            target="_blank"
            rel="noopener noreferrer"
          >
            moral.hemant06@gmail.com
          </a>
          .
        </p>
      </section>
    </InformationPage>
  );
}
