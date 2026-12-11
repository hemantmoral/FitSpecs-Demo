import type { Metadata } from "next";
import InformationPage from "@/components/InformationPage";

export const metadata: Metadata = {
  title: "About FitSpecs",
  description: "Learn what FitSpecs does and how to use its compatibility information.",
};

export default function AboutPage() {
  return (
    <InformationPage
      title="Know what fits."
      intro="FitSpecs helps you check laptop hardware compatibility using model-specific information and source-backed evidence."
    >
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Make component research clearer</h2>
        <p className="text-sm leading-6 text-text-secondary">
          Laptop upgrades can depend on the exact model, machine type, revision,
          and component part number. FitSpecs brings those details together so
          you can see what a compatibility result is based on.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Use the exact details</h2>
        <p className="text-sm leading-6 text-text-secondary">
          Start with the full laptop model and configuration, then compare the
          candidate part against the cited manufacturer documentation. A
          similar-looking model or matching connector is not proof of fit.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Independent project</h2>
        <p className="text-sm leading-6 text-text-secondary">
          FitSpecs is an independent project and is not affiliated with laptop
          or component manufacturers. Compatibility records may be incomplete
          or change as new documentation becomes available. If you spot an
          issue, please send the source and details from the{" "}
          <a className="font-semibold text-brand-primary underline" href="/data-correction/">
            data correction page
          </a>
          .
        </p>
      </section>
    </InformationPage>
  );
}
