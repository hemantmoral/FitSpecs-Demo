"use client";

import { useState } from "react";
import Link from "next/link";
import SpecularButton from "@/components/SpecularButton";
import { readApiError, saveResearchHistory, workspaceFetch } from "@/lib/workspace";

export default function WorkspaceLaptopActions({
  modelVariantId,
  componentCategory,
}: {
  modelVariantId: number;
  componentCategory?: string;
}) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const saveLaptop = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await workspaceFetch("/api/workspace/saved-laptops", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model_variant_id: modelVariantId }),
      });
      if (response.status === 409) {
        setMessage("This laptop configuration is already saved.");
        return;
      }
      if (!response.ok) throw new Error(await readApiError(response, "Could not save this laptop."));
      setMessage("Laptop configuration saved to your workspace.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this laptop.");
    } finally {
      setBusy(false);
    }
  };

  const saveReport = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await saveResearchHistory({
        event_type: "COMPATIBILITY_REPORT",
        model_variant_id: modelVariantId,
        component_category: componentCategory ?? new URLSearchParams(window.location.search).get("component"),
      });
      setMessage("Compatibility research saved to your workspace.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this research.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[#e5eaf1] bg-white p-5 dark:border-[#1e3a5c] dark:bg-[#112440]">
      <h2 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Repair-shop workspace</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        <SpecularButton size="sm" radius={8} onClick={saveLaptop} disabled={busy} className="h-9 rounded-lg px-3 text-xs font-bold disabled:opacity-50">
          Save laptop
        </SpecularButton>
        <button onClick={saveReport} disabled={busy} className="h-9 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa] disabled:opacity-50">
          Save compatibility research
        </button>
      </div>
      {error && <p role="alert" className="mt-3 text-xs text-[#b44b4b]">{error} <Link href="/workspace" className="font-bold underline text-[#1769d2] dark:text-[#5aa0f7]">Open workspace</Link></p>}
      {message && <p role="status" className="mt-3 text-xs text-[#66758b] dark:text-[#a8b4c7]">{message}</p>}
      <Link href="/workspace" className="mt-3 inline-block text-xs font-bold text-[#1769d2] dark:text-[#5aa0f7]">Workspace dashboard</Link>
    </section>
  );
}
