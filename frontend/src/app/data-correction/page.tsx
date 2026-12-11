import type { Metadata } from "next";
import InformationPage from "@/components/InformationPage";

export const metadata: Metadata = {
  title: "Data correction | FitSpecs",
  description: "Send FitSpecs a source-backed correction for laptop compatibility data.",
};

const correctionEmail =
  "mailto:moral.hemant06@gmail.com?subject=FitSpecs%20data%20correction&body=Laptop%20model%20and%20configuration%3A%0AComponent%20and%20part%20number%3A%0ARecord%20or%20claim%20to%20correct%3A%0ASuggested%20correction%3A%0ASource%20URL%20and%20page%3A";

export default function DataCorrectionPage() {
  return (
    <InformationPage
      title="Data correction"
      intro="Help keep FitSpecs useful by sending the evidence behind a compatibility correction."
    >
      <section className="space-y-3">
        <h2 className="text-xl font-bold">What to include</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-text-secondary">
          <li>The exact laptop model, machine type, and configuration.</li>
          <li>The component name and part number, if available.</li>
          <li>The FitSpecs record or compatibility claim that needs review.</li>
          <li>
            A manufacturer source URL and page number supporting the correction.
          </li>
        </ul>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Send a correction</h2>
        <p className="text-sm leading-6 text-text-secondary">
          The button opens an email draft with a checklist. Please do not include
          passwords, access tokens, or unrelated personal information. Reports
          are reviewed against available sources; sending a report does not
          guarantee a particular outcome or response time.
        </p>
        <a
          href={correctionEmail}
          className="inline-flex h-11 items-center justify-center rounded-lg bg-brand-primary px-5 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover"
        >
          Email a correction
        </a>
      </section>
    </InformationPage>
  );
}
