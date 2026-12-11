import Link from "next/link";
import FitSpecsLogo from "@/components/FitSpecsLogo";
import FooterContact from "@/components/FooterContact";

const footerLinks = [
  { href: "/about/", label: "About" },
  { href: "/privacy/", label: "Privacy" },
  { href: "/terms/", label: "Terms" },
  { href: "/data-correction/", label: "Data correction" },
];

export default function SiteFooter() {
  return (
    <footer
      id="about"
      className="border-t border-border-secondary bg-bg-secondary"
    >
      <div className="mx-auto max-w-[1180px] px-5 py-10 lg:px-8">
        <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <Link href="/" aria-label="FitSpecs home" className="flex items-center">
            <FitSpecsLogo size="compact" />
          </Link>
          <nav
            aria-label="Footer"
            className="flex flex-wrap items-center justify-end gap-x-6 gap-y-4 text-sm font-semibold text-text-secondary"
          >
            {footerLinks.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className="transition-colors hover:text-brand-primary"
              >
                {label}
              </Link>
            ))}
            <FooterContact />
          </nav>
        </div>
        <div className="mt-8 border-t border-border-secondary pt-6 text-xs text-text-muted">
          © 2026 FitSpecs. Know what fits.
        </div>
      </div>
    </footer>
  );
}
