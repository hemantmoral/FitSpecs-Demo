import type { Metadata } from "next";
import InformationPage from "@/components/InformationPage";
import { createGmailComposeUrl } from "@/lib/gmail";

export const metadata: Metadata = {
  title: "Privacy | FitSpecs",
  description: "How FitSpecs handles information when you use the site.",
};

export default function PrivacyPage() {
  return (
    <InformationPage
      title="Privacy"
      intro="Last updated December 11, 2026. This page describes the FitSpecs demo and its optional workspace features."
    >
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Browsing the public demo</h2>
        <p className="text-sm leading-6 text-text-secondary">
          You can browse the public demo without creating an account. The basic
          laptop filter runs in your browser against the demo catalogue. Your
          selected light or dark theme is saved in browser local storage.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Optional workspace features</h2>
        <p className="text-sm leading-6 text-text-secondary">
          If workspace access is enabled and you choose to use it, account
          registration may send your email address and display name to the
          configured authentication provider. Workspace requests can also send
          saved search terms and research details—such as model, part number,
          manufacturer, component category, and result counts—to the hosted
          FitSpecs service. Workspace access tokens are held in session storage
          for the current browser session.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Component photos</h2>
        <p className="text-sm leading-6 text-text-secondary">
          Photo identification is optional and requires the hosted service.
          When you request it, the selected image and details you provide are
          sent to that service for processing. The app states that uploaded
          images are processed for the request and are not retained in FitSpecs
          storage. Please avoid uploading images containing sensitive or
          unrelated personal information.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Service providers and external links</h2>
        <p className="text-sm leading-6 text-text-secondary">
          Workspace authentication and live features may rely on Supabase and
          the configured FitSpecs API. Their systems process information needed
          for those features under their own service terms and privacy
          practices. Social links open third-party sites; their providers
          control what they collect after you leave FitSpecs. Hosting providers
          may also create operational request logs.
        </p>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-bold">Questions or requests</h2>
        <p className="text-sm leading-6 text-text-secondary">
          For privacy questions or requests concerning workspace information,
          email{" "}
          <a
            className="font-semibold text-brand-primary underline"
            href={createGmailComposeUrl({ subject: "FitSpecs privacy question" })}
            target="_blank"
            rel="noopener noreferrer"
          >
            moral.hemant06@gmail.com
          </a>
          . Please do not include passwords or access tokens in your message.
        </p>
      </section>
    </InformationPage>
  );
}
