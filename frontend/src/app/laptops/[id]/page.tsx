import WorkspaceLaptopActions from "@/components/WorkspaceLaptopActions";
import Link from "next/link";
import { sampleLaptopRecords } from "@/lib/sample-laptops";

export function generateStaticParams() {
  return sampleLaptopRecords.map(({ laptop }) => ({ id: String(laptop.id) }));
}

export default async function LaptopPage({ params }: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = sampleLaptopRecords.find((record) => String(record.laptop.id) === id);

  if (!data) {
    return (
      <main className="mx-auto max-w-[1180px] px-5 py-24 dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
        <h1 className="text-3xl font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Laptop not found</h1>
        <Link className="mt-4 inline-block text-sm font-bold text-[#1769d2] dark:text-[#5aa0f7]" href="/">Return to search</Link>
      </main>
    );
  }

  const laptop = data.laptop;
  return (
    <main className="min-h-screen bg-[#f7f9fc] text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
      <header className="border-b border-[#e8edf4] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
        <nav className="mx-auto flex h-20 max-w-[1180px] items-center justify-between px-5 lg:px-8">
          <Link href="/" className="text-xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs</Link>
          <Link href="/#search" className="text-sm font-bold text-[#1769d2] dark:text-[#5aa0f7]">Search another laptop</Link>
        </nav>
      </header>

      <div className="mx-auto max-w-[1180px] px-5 py-12 lg:px-8">
        <div className="mb-8">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">{laptop.brand} / {laptop.family_name}</p>
          <h1 className="mt-2 text-4xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">{laptop.model_name}</h1>
          <p className="mt-3 text-sm text-[#728096] dark:text-[#8d9ab5]">{laptop.configuration_label ?? "Unspecified configuration"}</p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
          <section className="rounded-2xl border border-[#e5eaf1] bg-white p-6 dark:border-[#1a3254] dark:bg-[#112440]">
            <h2 className="text-xl font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Compatibility</h2>
            {data.compatibility.length === 0 ? (
              <div className="mt-5 rounded-xl border border-[#dfe7f2] bg-[#f8faff] p-5 dark:border-[#1a3254] dark:bg-[#0f2038]">
                <span className="inline-flex rounded-full bg-[#eef1f5] px-2.5 py-1 text-xs font-bold text-[#68758a] dark:bg-[#1a3254] dark:text-[#8d9ab5]">UNKNOWN</span>
                <p className="mt-3 text-sm leading-6 text-[#66758b] dark:text-[#a8b4c7]">
                  No component recommendation has been published for this model. Exact configuration evidence is required before a compatibility status can be assigned.
                </p>
              </div>
            ) : (
              data.compatibility.map((rule) => (
                <article key={rule.id} className="mt-4 border-t border-[#edf1f5] pt-4 dark:border-[#1e3a5c]">
                  <span className="inline-flex rounded-full bg-[#eef1f5] px-2.5 py-1 text-xs font-bold text-[#68758a] dark:bg-[#1a3254] dark:text-[#8d9ab5]">{rule.status}</span>
                  <h3 className="mt-3 font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{rule.component_category}</h3>
                  <p className="mt-2 text-sm leading-6 text-[#66758b] dark:text-[#a8b4c7]">{rule.explanation}</p>
                  {rule.conditions && <p className="mt-2 text-sm text-[#66758b] dark:text-[#a8b4c7]"><strong>Conditions:</strong> {rule.conditions}</p>}
                  <blockquote className="mt-4 border-l-2 border-[#b9d1ef] pl-3 text-sm italic leading-6 text-[#728096] dark:border-[#2a4a6e] dark:text-[#8d9ab5]">{rule.supporting_excerpt}</blockquote>
                  <a className="mt-3 inline-block text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]" href={rule.sources?.source_url} target="_blank" rel="noreferrer">
                    {rule.document_name} · page {rule.page_number}
                  </a>
                </article>
              ))
            )}
          </section>

          <aside className="space-y-5">
            <WorkspaceLaptopActions modelVariantId={laptop.id} />
            <section className="rounded-2xl border border-[#e5eaf1] bg-white p-6 dark:border-[#1a3254] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Model identification</h2>
              <dl className="mt-5 space-y-4 text-sm">
                <div><dt className="text-xs font-bold uppercase tracking-[0.08em] text-[#98a2b1] dark:text-[#728096]">Brand</dt><dd className="mt-1 font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">{laptop.brand}</dd></div>
                <div><dt className="text-xs font-bold uppercase tracking-[0.08em] text-[#98a2b1] dark:text-[#728096]">Machine type</dt><dd className="mt-1 font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">{laptop.machine_type ?? "Not specified"}</dd></div>
                <div><dt className="text-xs font-bold uppercase tracking-[0.08em] text-[#98a2b1] dark:text-[#728096]">Product number</dt><dd className="mt-1 font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">{laptop.product_number ?? "Not specified"}</dd></div>
                <div><dt className="text-xs font-bold uppercase tracking-[0.08em] text-[#98a2b1] dark:text-[#728096]">Region</dt><dd className="mt-1 font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">{laptop.region ?? "Not specified"}</dd></div>
                <div><dt className="text-xs font-bold uppercase tracking-[0.08em] text-[#98a2b1] dark:text-[#728096]">Release year</dt><dd className="mt-1 font-semibold text-[#0b1f3a] dark:text-[#f0f4fa]">{laptop.release_year ?? "Not specified"}</dd></div>
              </dl>
            </section>
            <section className="rounded-2xl border border-[#e5eaf1] bg-white p-6 dark:border-[#1a3254] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Original sources</h2>
              <div className="mt-4 space-y-3">
                {data.sources.map((source) => (
                  <a key={source.id} href={source.source_url} target="_blank" rel="noreferrer" className="block rounded-lg border border-[#edf1f5] p-3 text-sm transition hover:border-[#bdd4f3] dark:border-[#1e3a5c] dark:hover:border-[#2a4a6e]">
                    <span className="block font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{source.title}</span>
                    <span className="mt-1 block text-xs text-[#8792a4] dark:text-[#728096]">{source.publisher} · {source.document_type}</span>
                  </a>
                ))}
              </div>
            </section>
          </aside>
        </div>

        <section className="mt-5 rounded-2xl border border-[#e5eaf1] bg-white p-6 dark:border-[#1a3254] dark:bg-[#112440]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Reviewed repair reports</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-[#66758b] dark:text-[#a8b4c7]">
                Counts below reflect reviewed technician submissions for exact part numbers and this laptop configuration. They are limited observations, not proof of universal compatibility.
              </p>
            </div>
            <Link
              href={`/repair-reports?brand=${encodeURIComponent(laptop.brand)}&family=${encodeURIComponent(laptop.family_name)}&model=${encodeURIComponent(laptop.model_name)}&machine_type=${encodeURIComponent(laptop.machine_type ?? "")}&product_number=${encodeURIComponent(laptop.product_number ?? "")}`}
              className="rounded-lg border border-[#dfe6ef] px-3 py-2 text-sm font-bold text-[#1769d2] dark:border-[#1a3254] dark:text-[#5aa0f7]"
            >
              Submit an outcome
            </Link>
          </div>
          {!data.repair_evidence?.length ? (
            <p className="mt-4 rounded-xl bg-[#f7f9fc] p-4 text-sm text-[#728096] dark:bg-[#0b1f3a] dark:text-[#8d9ab5]">No reviewed repair outcome reports are available for this exact configuration yet.</p>
          ) : (
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {data.repair_evidence.map((item) => (
                <article key={`${item.component_category}-${item.original_part_number}-${item.replacement_part_number}`} className="rounded-xl border border-[#edf1f5] p-4 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                  <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#1769d2] dark:text-[#5aa0f7]">{item.component_category}</p>
                  <h3 className="mt-2 text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Original: {item.original_part_number} · Replacement: {item.replacement_part_number}</h3>
                  <p className="mt-2 text-sm text-[#66758b] dark:text-[#a8b4c7]">{item.report_count} reviewed report{item.report_count === 1 ? "" : "s"} · {item.successful_reports} successful installation{item.successful_reports === 1 ? "" : "s"}</p>
                  <ul className="mt-3 space-y-1 text-xs text-[#728096] dark:text-[#8d9ab5]">
                    {Object.entries(item.outcomes).map(([outcome, count]) => (
                      <li key={outcome}>{outcome.replaceAll("_", " ")}: {count}</li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs leading-5 text-[#8792a4] dark:text-[#728096]">{item.evidence_limitations}</p>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="mt-5 rounded-2xl border border-[#e5eaf1] bg-white p-6 dark:border-[#1a3254] dark:bg-[#112440]">
          <h2 className="text-xl font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Documented specifications</h2>
          {data.hardware_specs.length === 0 && data.hardware_slots.length === 0 ? (
            <p className="mt-4 text-sm text-[#728096] dark:text-[#8d9ab5]">No reviewed hardware specifications are available for this configuration.</p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.hardware_specs.map((spec) => (
                <article key={spec.id} className="rounded-xl border border-[#edf1f5] p-4 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                  <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#1769d2] dark:text-[#5aa0f7]">{spec.component_category}</p>
                  <h3 className="mt-2 text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{spec.field_name}</h3>
                  <p className="mt-1 text-sm text-[#66758b] dark:text-[#a8b4c7]">{spec.field_value ?? "Not specified"} {spec.unit ?? ""}</p>
                  <p className="mt-2 text-xs text-[#8792a4] dark:text-[#728096]">{spec.scope === "PLATFORM" ? "Platform-level" : "Factory configuration"}</p>
                  {(spec.sources?.source_url || spec.source_url) && (
                    <a href={spec.sources?.source_url ?? spec.source_url ?? undefined} target="_blank" rel="noreferrer" className="mt-3 block text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]">
                      {spec.sources?.title ?? spec.source_title} · page {spec.page_number}
                    </a>
                  )}
                  {spec.supporting_excerpt && <blockquote className="mt-2 border-l-2 border-[#b9d1ef] pl-2 text-xs leading-5 text-[#728096] dark:border-[#2a4a6e] dark:text-[#8d9ab5]">{spec.supporting_excerpt}</blockquote>}
                </article>
              ))}
              {data.hardware_slots.map((slot) => (
                <article key={`slot-${slot.id}`} className="rounded-xl border border-[#edf1f5] p-4 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                  <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#1769d2] dark:text-[#5aa0f7]">{slot.component_category}</p>
                  <h3 className="mt-2 text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{slot.slot_type ?? "Hardware slot"}</h3>
                  <p className="mt-1 text-sm text-[#66758b] dark:text-[#a8b4c7]">{slot.interface ?? "Interface not specified"}</p>
                  {slot.capacity_limit && <p className="mt-2 text-xs text-[#8792a4] dark:text-[#728096]">Capacity: {slot.capacity_limit}</p>}
                </article>
              ))}
            </div>
          )}
        </section>

        {laptop.configuration_notes && (
          <div className="mt-5 rounded-2xl border border-[#dce8f7] bg-[#f8fbff] p-5 text-sm leading-6 text-[#66758b] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#a8b4c7]">
            <strong className="text-[#0b1f3a] dark:text-[#f0f4fa]">Configuration note:</strong> {laptop.configuration_notes}
          </div>
        )}
      </div>
    </main>
  );
}
