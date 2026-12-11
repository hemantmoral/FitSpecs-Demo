"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileText,
  Laptop,
  Loader2,
  LogIn,
  Upload,
  XCircle,
} from "lucide-react";
import { supabaseBrowserClient } from "@/lib/supabase";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

type Stats = Record<string, number>;
type Review = {
  id: number;
  field_name: string;
  extracted_value: string | null;
  quoted_excerpt: string | null;
  source_title: string;
  model_name: string | null;
  component_name?: string | null;
  components?: { name: string; category: string } | null;
  confidence: number | null;
};
type ComponentRecord = {
  id: number;
  category: string;
  name: string;
  manufacturer: string | null;
  part_numbers: { id?: number; part_number: string; identifier_type: string }[];
  interface: string | null;
  dimensions: string | null;
  connector_type: string | null;
  connector_pin_count: number | null;
  voltage: string | null;
  capacity: string | null;
  revision: string | null;
  physical_specifications: Record<string, string>;
  published: boolean | number;
};
type LaptopRecord = {
  id: number;
  brand: string;
  family_name: string;
  model_name: string;
  machine_type: string | null;
  product_number: string | null;
  region: string | null;
  release_year: number | null;
  configuration_label: string;
  configuration_notes: string | null;
  published: boolean | number;
};
type HardwareSpec = {
  id: number;
  model_variant_id: number;
  component_category: string;
  field_name: string;
  field_value: string | null;
  unit: string | null;
  scope: "PLATFORM" | "FACTORY_CONFIGURATION";
  notes: string | null;
  source_id: number | null;
  page_number: number | null;
  supporting_excerpt: string | null;
  verification_status: string;
  published: boolean | number;
};
type SourceRecord = {
  id: number;
  publisher: string;
  title: string;
  source_url: string;
  document_type: string | null;
  published: boolean | number;
};
type CompatibilityRecord = {
  id: number;
  model_variant_id: number;
  component_category: string;
  status: string;
  explanation: string;
  document_name: string;
  page_number: number;
  published: boolean | number;
};
type RepairReport = {
  id: number;
  brand: string;
  family: string;
  exact_model: string;
  machine_type: string | null;
  product_number: string | null;
  original_part_number: string;
  replacement_part_number: string;
  component_category: string;
  installation_outcome: string;
  physically_fitted: boolean | null;
  functioned_correctly: boolean | null;
  modifications_required: string | null;
  notes: string | null;
  review_status: string;
  review_notes: string | null;
  submitted_at: string;
  photos: { id: number; content_type: string; byte_size: number }[];
  repair_report_photos?: { id: number; content_type: string; byte_size: number }[];
};
type ReportAuditEntry = {
  id: number;
  actor?: string;
  actor_id?: string | null;
  action: string;
  note: string | null;
  before_record: Record<string, unknown> | null;
  after_record: Record<string, unknown> | null;
  created_at: string;
};
type RepairReportForm = {
  brand: string;
  family: string;
  exact_model: string;
  machine_type: string;
  product_number: string;
  original_part_number: string;
  replacement_part_number: string;
  component_category: string;
  installation_outcome: string;
  physically_fitted: string;
  functioned_correctly: string;
  modifications_required: string;
  notes: string;
};

const emptyRepairReportForm: RepairReportForm = {
  brand: "",
  family: "",
  exact_model: "",
  machine_type: "",
  product_number: "",
  original_part_number: "",
  replacement_part_number: "",
  component_category: "",
  installation_outcome: "NOT_YET_TESTED",
  physically_fitted: "",
  functioned_correctly: "",
  modifications_required: "",
  notes: "",
};

export default function AdminPage() {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [stats, setStats] = useState<Stats>({});
  const [reviews, setReviews] = useState<Review[]>([]);
  const [laptops, setLaptops] = useState<LaptopRecord[]>([]);
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [compatibility, setCompatibility] = useState<CompatibilityRecord[]>([]);
  const [specs, setSpecs] = useState<HardwareSpec[]>([]);
  const [components, setComponents] = useState<ComponentRecord[]>([]);
  const [repairReports, setRepairReports] = useState<RepairReport[]>([]);
  const [repairReportStatus, setRepairReportStatus] = useState("PENDING_REVIEW");
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [editingLaptopId, setEditingLaptopId] = useState<number | null>(null);
  const [editingSpecId, setEditingSpecId] = useState<number | null>(null);
  const [editingComponentId, setEditingComponentId] = useState<number | null>(null);
  const [selectedComponentId, setSelectedComponentId] = useState("");
  const [editingRepairReportId, setEditingRepairReportId] = useState<number | null>(null);
  const [repairReportForm, setRepairReportForm] = useState<RepairReportForm>(emptyRepairReportForm);
  const [repairReviewNotes, setRepairReviewNotes] = useState("");
  const [selectedAuditReportId, setSelectedAuditReportId] = useState<number | null>(null);
  const [reportAudit, setReportAudit] = useState<ReportAuditEntry[]>([]);
  const [repairPhotoUrl, setRepairPhotoUrl] = useState<string | null>(null);
  const [laptopForm, setLaptopForm] = useState({
    brand: "Lenovo",
    family: "ThinkPad T Series",
    model_name: "",
    machine_type: "",
    product_number: "",
    region: "",
    release_year: "",
    configuration_label: "Unspecified configuration",
    configuration_notes: "",
  });
  const [specForm, setSpecForm] = useState({
    component_category: "",
    field_name: "",
    field_value: "",
    unit: "",
    scope: "PLATFORM" as "PLATFORM" | "FACTORY_CONFIGURATION",
    notes: "",
    source_id: "",
    page_number: "",
    supporting_excerpt: "",
  });
  const [componentForm, setComponentForm] = useState({
    category: "",
    name: "",
    manufacturer: "",
    part_numbers: "",
    interface: "",
    dimensions: "",
    connector_type: "",
    connector_pin_count: "",
    voltage: "",
    capacity: "",
    revision: "",
    physical_specifications: "{}",
  });
  const [componentEvidenceForm, setComponentEvidenceForm] = useState({
    source_id: "",
    field_name: "",
    extracted_value: "",
    page_number: "",
    quoted_excerpt: "",
    evidence_type: "MANUFACTURER_DOCUMENTATION",
  });
  const [sourceForm, setSourceForm] = useState({
    publisher: "Lenovo",
    title: "",
    source_url: "",
    document_type: "Manufacturer documentation",
  });
  const [evidenceForm, setEvidenceForm] = useState({
    source_id: "",
    field_name: "",
    component_category: "",
    extracted_value: "",
    page_number: "",
    quoted_excerpt: "",
  });
  const [compatibilityForm, setCompatibilityForm] = useState({
    source_id: "",
    component_id: "",
    component_category: "",
    status: "UNKNOWN" as "VERIFIED" | "CONDITIONAL" | "UNSUPPORTED" | "UNKNOWN",
    conditions: "",
    explanation: "",
    document_name: "",
    page_number: "",
    supporting_excerpt: "",
    evidence_claim_id: "",
  });
  const [latestEvidenceId, setLatestEvidenceId] = useState<number | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const headers = useCallback((token = accessToken) => ({
    Authorization: token
      ? `Bearer ${token}`
      : `Basic ${btoa(`${username}:${password}`)}`,
  }), [accessToken, password, username]);

  const load = async (token = accessToken, reportStatus = repairReportStatus) => {
    if (!API_URL) {
      setMessage("Admin access requires the hosted FitSpecs service.");
      return;
    }
    setLoading(true);
    try {
      const [statsResponse, reviewsResponse, laptopsResponse, sourcesResponse, compatibilityResponse, componentsResponse, repairReportsResponse] = await Promise.all([
        fetch(`${API_URL}/api/admin/stats`, { headers: headers(token), cache: "no-store" }),
        fetch(`${API_URL}/api/admin/reviews`, { headers: headers(token), cache: "no-store" }),
        fetch(`${API_URL}/api/admin/laptops`, { headers: headers(token), cache: "no-store" }),
        fetch(`${API_URL}/api/admin/sources`, { headers: headers(token), cache: "no-store" }),
        fetch(`${API_URL}/api/admin/compatibility`, { headers: headers(token), cache: "no-store" }),
        fetch(`${API_URL}/api/admin/components`, { headers: headers(token), cache: "no-store" }),
        fetch(`${API_URL}/api/admin/repair-reports${reportStatus ? `?status=${reportStatus}` : ""}`, { headers: headers(token), cache: "no-store" }),
      ]);
      if (!statsResponse.ok || !reviewsResponse.ok || !laptopsResponse.ok || !sourcesResponse.ok || !compatibilityResponse.ok || !componentsResponse.ok || !repairReportsResponse.ok) {
        setAuthorized(false);
        setMessage(
          [statsResponse, reviewsResponse, laptopsResponse, sourcesResponse, compatibilityResponse, componentsResponse, repairReportsResponse].some((response) => response.status === 403)
            ? "This account does not have an administrator or reviewer role."
            : "Could not authenticate or load FitSpecs admin data.",
        );
        return;
      }
      setAuthorized(true);
      setStats(await statsResponse.json());
      setReviews(await reviewsResponse.json());
      const laptopRows: LaptopRecord[] = await laptopsResponse.json();
      setLaptops(laptopRows);
      setSources(await sourcesResponse.json());
      setCompatibility(await compatibilityResponse.json());
      const componentRows: ComponentRecord[] = await componentsResponse.json();
      setComponents(componentRows);
      const reportRows: RepairReport[] = await repairReportsResponse.json();
      setRepairReports(reportRows.map((report) => ({
        ...report,
        photos: report.photos ?? report.repair_report_photos ?? [],
      })));
      setSelectedComponentId((current) => current || String(componentRows[0]?.id ?? ""));
      setSelectedVariantId((current) => current || String(laptopRows[0]?.id ?? ""));
    } catch {
      setMessage("Could not reach the FitSpecs API.");
    } finally {
      setLoading(false);
    }
  };

  const loadSpecs = useCallback(async (variantId: string, token = accessToken) => {
    if (!variantId) {
      setSpecs([]);
      return;
    }
    try {
      const response = await fetch(
        `${API_URL}/api/admin/laptops/${variantId}/specifications`,
        { headers: headers(token), cache: "no-store" },
      );
      if (!response.ok) throw new Error("Could not load specifications");
      setSpecs(await response.json());
    } catch {
      setMessage("Could not load this configuration's specifications.");
    }
  }, [accessToken, headers]);

  useEffect(() => {
    if (!authorized) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadSpecs(selectedVariantId);
    });
    return () => {
      active = false;
    };
  }, [authorized, loadSpecs, selectedVariantId]);

  const submitLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage("");
    if (supabaseBrowserClient) {
      const { data, error } = await supabaseBrowserClient.auth.signInWithPassword({
        email: username,
        password,
      });
      if (error || !data.session) {
        setMessage(error?.message ?? "Supabase sign-in did not return a session.");
        return;
      }
      setAccessToken(data.session.access_token);
      await load(data.session.access_token);
      return;
    }
    await load("");
  };

  const decide = async (id: number, decision: "approve" | "reject" | "conflict") => {
    const response = await fetch(`${API_URL}/api/admin/reviews/${id}/${decision}`, {
      method: "POST",
      headers: { ...headers(), "Content-Type": "application/json" },
      body: JSON.stringify({
        reviewer: username,
        decision: decision === "approve"
          ? "APPROVED"
          : decision === "reject"
            ? "REJECTED"
            : "CONFLICT",
        notes: decision === "conflict"
          ? "Conflicting evidence flagged in admin dashboard"
          : "Reviewed in admin dashboard",
      }),
    });
    if (!response.ok) {
      setMessage("Could not save this review decision.");
      return;
    }
    await load();
  };

  const uploadPdf = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/admin/documents?model_variant_id=1`, {
        method: "POST",
        headers: headers(),
        body: form,
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "PDF upload failed.");
      }
      setMessage("PDF uploaded and queued for review.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "PDF upload failed.");
    } finally {
      setLoading(false);
    }
  };

  const exportRecords = async (format: "csv" | "json") => {
    let response: Response;
    try {
      response = await fetch(`${API_URL}/api/admin/export/${format}`, { headers: headers() });
    } catch {
      setMessage("Export failed because the API is unavailable.");
      return;
    }
    if (!response.ok) {
      setMessage("Export failed.");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `fitspecs-export.${format}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const beginRepairReportEdit = (report: RepairReport) => {
    setEditingRepairReportId(report.id);
    setRepairReportForm({
      brand: report.brand,
      family: report.family,
      exact_model: report.exact_model,
      machine_type: report.machine_type ?? "",
      product_number: report.product_number ?? "",
      original_part_number: report.original_part_number,
      replacement_part_number: report.replacement_part_number,
      component_category: report.component_category,
      installation_outcome: report.installation_outcome,
      physically_fitted: report.physically_fitted == null ? "" : String(report.physically_fitted),
      functioned_correctly: report.functioned_correctly == null ? "" : String(report.functioned_correctly),
      modifications_required: report.modifications_required ?? "",
      notes: report.notes ?? "",
    });
  };

  const saveRepairReportEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (editingRepairReportId == null) return;
    setFormBusy(true);
    try {
      const response = await fetch(`${API_URL}/api/admin/repair-reports/${editingRepairReportId}`, {
        method: "PUT",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({
          ...repairReportForm,
          machine_type: repairReportForm.machine_type || null,
          product_number: repairReportForm.product_number || null,
          physically_fitted: repairReportForm.physically_fitted === "" ? null : repairReportForm.physically_fitted === "true",
          functioned_correctly: repairReportForm.functioned_correctly === "" ? null : repairReportForm.functioned_correctly === "true",
          modifications_required: repairReportForm.modifications_required || null,
          notes: repairReportForm.notes || null,
        }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not edit repair report.");
      }
      setEditingRepairReportId(null);
      setRepairReportForm(emptyRepairReportForm);
      setMessage("Report updated and returned to pending review; the change was recorded in its audit history.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not edit repair report.");
    } finally {
      setFormBusy(false);
    }
  };

  const decideRepairReport = async (
    reportId: number,
    decision: "APPROVED" | "REJECTED" | "NEEDS_EVIDENCE",
  ) => {
    try {
      const response = await fetch(`${API_URL}/api/admin/repair-reports/${reportId}/review`, {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({ decision, notes: repairReviewNotes || null }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not save report review.");
      }
      setMessage(`Repair report ${decision.toLowerCase().replace(/_/g, " ")}.`);
      await load();
      if (selectedAuditReportId === reportId) await loadReportAudit(reportId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save report review.");
    }
  };

  const loadReportAudit = async (reportId: number) => {
    try {
      const response = await fetch(`${API_URL}/api/admin/repair-reports/${reportId}/audit`, {
        headers: headers(),
        cache: "no-store",
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not load report audit history.");
      }
      setSelectedAuditReportId(reportId);
      setReportAudit(await response.json());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load report audit history.");
    }
  };

  const openRepairPhoto = async (reportId: number, photoId: number) => {
    try {
      const response = await fetch(
        `${API_URL}/api/admin/repair-reports/${reportId}/photos/${photoId}`,
        { headers: headers(), cache: "no-store" },
      );
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not retrieve installation photo.");
      }
      const url = URL.createObjectURL(await response.blob());
      setRepairPhotoUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous);
        return url;
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not retrieve installation photo.");
    }
  };

  const signOut = async () => {
    if (supabaseBrowserClient) await supabaseBrowserClient.auth.signOut();
    setAccessToken("");
    setPassword("");
    setAuthorized(false);
    setMessage("");
  };

  const saveLaptop = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormBusy(true);
    setMessage("");
    const body = {
      ...laptopForm,
      release_year: laptopForm.release_year ? Number(laptopForm.release_year) : null,
      machine_type: laptopForm.machine_type || null,
      product_number: laptopForm.product_number || null,
      region: laptopForm.region || null,
      configuration_notes: laptopForm.configuration_notes || null,
      published: false,
    };
    try {
      const response = await fetch(
        editingLaptopId
          ? `${API_URL}/api/admin/laptops/${editingLaptopId}`
          : `${API_URL}/api/admin/laptops`,
        {
          method: editingLaptopId ? "PUT" : "POST",
          headers: { ...headers(), "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not save laptop record");
      }
      const result = await response.json();
      setSelectedVariantId(String(result.id));
      setEditingLaptopId(null);
      setLaptopForm((current) => ({ ...current, model_name: "", machine_type: "", product_number: "", region: "", release_year: "", configuration_notes: "" }));
      setMessage("Laptop configuration saved as unpublished.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save laptop record.");
    } finally {
      setFormBusy(false);
    }
  };

  const beginLaptopEdit = (laptop: LaptopRecord) => {
    setEditingLaptopId(laptop.id);
    setLaptopForm({
      brand: laptop.brand,
      family: laptop.family_name,
      model_name: laptop.model_name,
      machine_type: laptop.machine_type ?? "",
      product_number: laptop.product_number ?? "",
      region: laptop.region ?? "",
      release_year: laptop.release_year ? String(laptop.release_year) : "",
      configuration_label: laptop.configuration_label ?? "Unspecified configuration",
      configuration_notes: laptop.configuration_notes ?? "",
    });
  };

  const deleteLaptop = async (id: number) => {
    if (!window.confirm("Delete this configuration and its attached specifications?")) return;
    try {
      const response = await fetch(`${API_URL}/api/admin/laptops/${id}`, {
        method: "DELETE",
        headers: headers(),
      });
      if (!response.ok) throw new Error("Could not delete laptop configuration.");
      if (selectedVariantId === String(id)) setSelectedVariantId("");
      setMessage("Laptop configuration deleted.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete laptop configuration.");
    }
  };

  const publishLaptop = async (id: number) => {
    try {
      const response = await fetch(`${API_URL}/api/admin/laptops/${id}/publish`, {
        method: "POST",
        headers: headers(),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not publish laptop configuration");
      }
      setMessage("Laptop configuration published.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not publish laptop configuration.");
    }
  };

  const saveSpec = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedVariantId) {
      setMessage("Select a laptop configuration first.");
      return;
    }
    setFormBusy(true);
    setMessage("");
    const body = {
      ...specForm,
      model_variant_id: Number(selectedVariantId),
      field_value: specForm.field_value || null,
      unit: specForm.unit || null,
      notes: specForm.notes || null,
      source_id: specForm.source_id ? Number(specForm.source_id) : null,
      page_number: specForm.page_number ? Number(specForm.page_number) : null,
      supporting_excerpt: specForm.supporting_excerpt || null,
    };
    try {
      const response = await fetch(
        editingSpecId
          ? `${API_URL}/api/admin/specifications/${editingSpecId}`
          : `${API_URL}/api/admin/specifications`,
        {
          method: editingSpecId ? "PUT" : "POST",
          headers: { ...headers(), "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not save specification");
      }
      setEditingSpecId(null);
      setSpecForm({
        component_category: "",
        field_name: "",
        field_value: "",
        unit: "",
        scope: "PLATFORM",
        notes: "",
        source_id: "",
        page_number: "",
        supporting_excerpt: "",
      });
      setMessage("Specification saved as unreviewed and unpublished.");
      await loadSpecs(selectedVariantId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save specification.");
    } finally {
      setFormBusy(false);
    }
  };

  const beginSpecEdit = (spec: HardwareSpec) => {
    setEditingSpecId(spec.id);
    setSpecForm({
      component_category: spec.component_category,
      field_name: spec.field_name,
      field_value: spec.field_value ?? "",
      unit: spec.unit ?? "",
      scope: spec.scope,
      notes: spec.notes ?? "",
      source_id: spec.source_id ? String(spec.source_id) : "",
      page_number: spec.page_number ? String(spec.page_number) : "",
      supporting_excerpt: spec.supporting_excerpt ?? "",
    });
  };

  const deleteSpec = async (id: number) => {
    if (!window.confirm("Delete this specification?")) return;
    try {
      const response = await fetch(`${API_URL}/api/admin/specifications/${id}`, {
        method: "DELETE",
        headers: headers(),
      });
      if (!response.ok) throw new Error("Could not delete specification.");
      await loadSpecs(selectedVariantId);
      setMessage("Specification deleted.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete specification.");
    }
  };

  const publishSpec = async (id: number) => {
    try {
      const response = await fetch(`${API_URL}/api/admin/specifications/${id}/publish`, {
        method: "POST",
        headers: headers(),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not publish specification");
      }
      setMessage("Reviewed specification is now public.");
      await loadSpecs(selectedVariantId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not publish specification.");
    }
  };

  const addSource = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const response = await fetch(`${API_URL}/api/admin/sources`, {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify(sourceForm),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not add source");
      }
      setSourceForm((current) => ({ ...current, title: "", source_url: "" }));
      setMessage("Source saved. Publish its metadata after checking the document.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add source.");
    }
  };

  const publishSource = async (id: number) => {
    try {
      const response = await fetch(`${API_URL}/api/admin/sources/${id}/publish`, {
        method: "POST",
        headers: headers(),
      });
      if (!response.ok) throw new Error("Could not publish this source.");
      setMessage("Source metadata is now visible on laptop pages.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not publish source.");
    }
  };

  const addEvidence = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedVariantId) {
      setMessage("Select a laptop configuration before adding evidence.");
      return;
    }
    try {
      const response = await fetch(`${API_URL}/api/admin/evidence`, {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({
          source_id: Number(evidenceForm.source_id),
          model_variant_id: Number(selectedVariantId),
          field_name: evidenceForm.field_name,
          component_category: evidenceForm.component_category || null,
          extracted_value: evidenceForm.extracted_value || null,
          page_number: Number(evidenceForm.page_number),
          quoted_excerpt: evidenceForm.quoted_excerpt,
          extraction_origin: "MANUAL",
        }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not add evidence");
      }
      const result = await response.json();
      setLatestEvidenceId(result.id);
      setCompatibilityForm((current) => ({
        ...current,
        evidence_claim_id: String(result.id),
        source_id: evidenceForm.source_id,
        component_category: evidenceForm.component_category,
        document_name: sources.find((source) => source.id === Number(evidenceForm.source_id))?.title ?? "",
        page_number: evidenceForm.page_number,
        supporting_excerpt: evidenceForm.quoted_excerpt,
      }));
      setMessage(`Evidence claim #${result.id} added to the human review queue.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add evidence claim.");
    }
  };

  const addCompatibilityClaim = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedVariantId) {
      setMessage("Select a laptop configuration before adding compatibility.");
      return;
    }
    try {
      const response = await fetch(`${API_URL}/api/admin/compatibility`, {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({
          ...compatibilityForm,
          model_variant_id: Number(selectedVariantId),
          component_id: compatibilityForm.component_id
            ? Number(compatibilityForm.component_id)
            : null,
          source_id: Number(compatibilityForm.source_id),
          page_number: Number(compatibilityForm.page_number),
          evidence_claim_id: compatibilityForm.evidence_claim_id
            ? Number(compatibilityForm.evidence_claim_id)
            : null,
        }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not add compatibility claim");
      }
      setMessage("Compatibility claim saved unpublished. Publish only after its evidence is approved.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add compatibility claim.");
    }
  };

  const publishCompatibility = async (id: number) => {
    try {
      const response = await fetch(`${API_URL}/api/admin/compatibility/${id}/publish`, {
        method: "POST",
        headers: headers(),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not publish compatibility claim");
      }
      setMessage("Compatibility claim is now public with its reviewed citation.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not publish compatibility claim.");
    }
  };

  const saveComponent = async (event: React.FormEvent) => {
    event.preventDefault();
    let physicalSpecifications: Record<string, string>;
    try {
      const parsed: unknown = JSON.parse(componentForm.physical_specifications || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Physical specifications must be a JSON object.");
      }
      physicalSpecifications = Object.fromEntries(
        Object.entries(parsed).map(([key, value]) => {
          if (typeof value !== "string") {
            throw new Error("Physical specification values must be strings.");
          }
          return [key, value];
        }),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invalid physical specifications JSON.");
      return;
    }
    setFormBusy(true);
    const body = {
      category: componentForm.category,
      name: componentForm.name,
      manufacturer: componentForm.manufacturer || null,
      part_numbers: componentForm.part_numbers
        .split(/\r?\n/)
        .map((part_number) => part_number.trim())
        .filter(Boolean)
        .map((part_number) => ({ part_number, identifier_type: "MPN" })),
      interface: componentForm.interface || null,
      dimensions: componentForm.dimensions || null,
      connector_type: componentForm.connector_type || null,
      connector_pin_count: componentForm.connector_pin_count
        ? Number(componentForm.connector_pin_count)
        : null,
      voltage: componentForm.voltage || null,
      capacity: componentForm.capacity || null,
      revision: componentForm.revision || null,
      physical_specifications: physicalSpecifications,
    };
    try {
      const response = await fetch(
        editingComponentId
          ? `${API_URL}/api/admin/components/${editingComponentId}`
          : `${API_URL}/api/admin/components`,
        {
          method: editingComponentId ? "PUT" : "POST",
          headers: { ...headers(), "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not save component.");
      }
      const saved = await response.json();
      setSelectedComponentId(String(saved.id));
      setEditingComponentId(null);
      setComponentForm({
        category: "",
        name: "",
        manufacturer: "",
        part_numbers: "",
        interface: "",
        dimensions: "",
        connector_type: "",
        connector_pin_count: "",
        voltage: "",
        capacity: "",
        revision: "",
        physical_specifications: "{}",
      });
      setMessage("Component saved as an unpublished draft. Add and approve source-backed evidence before publishing.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save component.");
    } finally {
      setFormBusy(false);
    }
  };

  const beginComponentEdit = (component: ComponentRecord) => {
    setEditingComponentId(component.id);
    setSelectedComponentId(String(component.id));
    setComponentForm({
      category: component.category,
      name: component.name,
      manufacturer: component.manufacturer ?? "",
      part_numbers: component.part_numbers.map((part) => part.part_number).join("\n"),
      interface: component.interface ?? "",
      dimensions: component.dimensions ?? "",
      connector_type: component.connector_type ?? "",
      connector_pin_count: component.connector_pin_count == null ? "" : String(component.connector_pin_count),
      voltage: component.voltage ?? "",
      capacity: component.capacity ?? "",
      revision: component.revision ?? "",
      physical_specifications: JSON.stringify(component.physical_specifications ?? {}, null, 2),
    });
  };

  const deleteComponent = async (id: number) => {
    if (!window.confirm("Delete this component? Referenced compatibility or comparison records prevent deletion.")) return;
    try {
      const response = await fetch(`${API_URL}/api/admin/components/${id}`, {
        method: "DELETE",
        headers: headers(),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not delete component.");
      }
      if (selectedComponentId === String(id)) setSelectedComponentId("");
      setMessage("Component deleted.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete component.");
    }
  };

  const publishComponent = async (id: number) => {
    try {
      const response = await fetch(`${API_URL}/api/admin/components/${id}/publish`, {
        method: "POST",
        headers: headers(),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not publish component.");
      }
      setMessage("Component published with approved evidence.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not publish component.");
    }
  };

  const addComponentEvidence = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedComponentId) {
      setMessage("Select a component before adding evidence.");
      return;
    }
    const component = components.find((item) => item.id === Number(selectedComponentId));
    if (!component) {
      setMessage("Selected component was not found. Reload and try again.");
      return;
    }
    setFormBusy(true);
    try {
      const response = await fetch(`${API_URL}/api/admin/evidence`, {
        method: "POST",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({
          source_id: Number(componentEvidenceForm.source_id),
          component_id: Number(selectedComponentId),
          component_category: component.category,
          field_name: componentEvidenceForm.field_name,
          extracted_value: componentEvidenceForm.extracted_value || null,
          page_number: Number(componentEvidenceForm.page_number),
          quoted_excerpt: componentEvidenceForm.quoted_excerpt,
          evidence_type: componentEvidenceForm.evidence_type,
          extraction_origin: "MANUAL",
        }),
      });
      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail ?? "Could not add component evidence.");
      }
      const result = await response.json();
      setLatestEvidenceId(result.id);
      setComponentEvidenceForm((current) => ({
        ...current,
        field_name: "",
        extracted_value: "",
        page_number: "",
        quoted_excerpt: "",
      }));
      setMessage(`Component evidence #${result.id} added to the pending review queue.`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add component evidence.");
    } finally {
      setFormBusy(false);
    }
  };

  if (!authorized) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f3f6fa] px-5 text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
        <form onSubmit={submitLogin} className="w-full max-w-md rounded-3xl border border-[#e3e8ef] bg-white p-8 shadow-[0_20px_60px_rgba(20,45,80,0.08)] dark:border-[#1e3a5c] dark:bg-[#112440] dark:shadow-[0_20px_60px_rgba(0,0,0,0.30)]">
          <div className="grid h-12 w-12 place-items-center rounded-xl bg-[#1769d2] text-white">
            <Database size={22} />
          </div>
          <h1 className="mt-6 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs Admin</h1>
          <p className="mt-2 text-sm text-[#728096] dark:text-[#a8b4c7]">Sign in to review evidence and manage records.</p>
          <label className="mt-8 block text-sm font-bold">
            {supabaseBrowserClient ? "Email" : "Username"}
            <input value={username} onChange={(event) => setUsername(event.target.value)} className="mt-2 h-12 w-full rounded-xl border border-[#dde5ef] px-4 outline-none focus:border-[#1769d2] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
          </label>
          <label className="mt-5 block text-sm font-bold">
            Password
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 h-12 w-full rounded-xl border border-[#dde5ef] px-4 outline-none focus:border-[#1769d2] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
          </label>
          {message && <p className="mt-4 text-sm text-[#b44b4b]">{message}</p>}
          <button type="submit" className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1769d2] font-bold text-white">
            <LogIn size={17} /> Sign in
          </button>
        </form>
      </main>
    );
  }

  const cards = [
    ["Laptop models", stats.laptop_models ?? 0, Laptop],
    ["Source documents", stats.source_documents ?? 0, FileText],
    ["Verified records", stats.verified_records ?? 0, CheckCircle2],
    ["Pending reviews", stats.pending_reviews ?? 0, AlertTriangle],
    ["Pending repair reports", stats.pending_repair_reports ?? 0, AlertTriangle],
  ];

  return (
    <main className="min-h-screen bg-[#f3f6fa] text-[#0b1f3a] dark:bg-[#0b1f3a] dark:text-[#f0f4fa]">
      <header className="border-b border-[#e3e8ef] bg-white dark:border-[#1e3a5c] dark:bg-[#112440]">
        <nav className="mx-auto flex h-16 max-w-[1180px] items-center justify-between px-5 lg:px-8">
          <Link href="/" className="text-lg font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">FitSpecs <span className="font-normal text-[#8792a4] dark:text-[#728096]">Admin</span></Link>
          <button onClick={signOut} className="text-sm font-bold text-[#66758b] dark:text-[#a8b4c7]">Sign out</button>
        </nav>
      </header>

      <div className="mx-auto max-w-[1180px] px-5 py-10 lg:px-8">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#1769d2] dark:text-[#5aa0f7]">Dashboard</p>
            <h1 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-[#0b1f3a] dark:text-[#f0f4fa]">Data operations</h1>
          </div>
          {loading && <Loader2 className="animate-spin text-[#1769d2]" size={20} />}
        </div>

        <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-5">
          {cards.map(([label, value, Icon]) => {
            const CardIcon = Icon as typeof Laptop;
            return (
              <article key={label as string} className="rounded-2xl border border-[#e3e8ef] bg-white p-5 dark:border-[#1e3a5c] dark:bg-[#112440]">
                <CardIcon size={20} className="text-[#1769d2]" />
                <p className="mt-5 text-3xl font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{value as number}</p>
                <p className="mt-1 text-sm text-[#728096] dark:text-[#8d9ab5]">{label as string}</p>
              </article>
            );
          })}
        </div>

        <section className="mt-6 rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
          <div>
            <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Component catalog and evidence</h2>
            <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Draft components stay private until every listed part number and populated technical field has matching approved evidence from a published source. Editing a component returns its approved claims to review.</p>
          </div>
          <div className="mt-5 divide-y divide-[#edf1f5] rounded-xl border border-[#edf1f5] dark:divide-[#1e3a5c] dark:border-[#1e3a5c]">
            {components.length === 0 && <p className="p-4 text-sm text-[#728096] dark:text-[#8d9ab5]">No components have been entered.</p>}
            {components.map((component) => (
              <div key={component.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <button className="text-left" onClick={() => setSelectedComponentId(String(component.id))}>
                  <span className="block text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{component.name} · {component.category}</span>
                  <span className="mt-1 block text-xs text-[#8792a4] dark:text-[#728096]">
                    {component.manufacturer ?? "Manufacturer not documented"} · {component.part_numbers.map((part) => part.part_number).join(", ")} · {component.published ? "Public" : "Draft"}
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  {!component.published && <button onClick={() => publishComponent(component.id)} className="h-8 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Publish after review</button>}
                  <button onClick={() => beginComponentEdit(component)} className="h-8 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Edit</button>
                  <button onClick={() => deleteComponent(component.id)} className="h-8 rounded-lg border border-[#f1dada] px-3 text-xs font-bold text-[#ad4f4f]">Delete</button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={saveComponent} className="mt-6 border-t border-[#edf1f5] pt-6 dark:border-[#1e3a5c]">
            <h3 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{editingComponentId ? "Edit component" : "Add component"}</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {([
                ["category", "Component category"],
                ["name", "Component name"],
                ["manufacturer", "Manufacturer"],
                ["interface", "Interface"],
                ["dimensions", "Dimensions"],
                ["connector_type", "Connector type"],
                ["connector_pin_count", "Connector pin count"],
                ["voltage", "Voltage"],
                ["capacity", "Capacity"],
                ["revision", "Revision"],
              ] as const).map(([field, label]) => (
                <label key={field} className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                  {label}
                  <input
                    value={componentForm[field]}
                    onChange={(event) => setComponentForm((current) => ({ ...current, [field]: event.target.value }))}
                    className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                    type={field === "connector_pin_count" ? "number" : "text"}
                    min={field === "connector_pin_count" ? 0 : undefined}
                    required={field === "category" || field === "name"}
                  />
                </label>
              ))}
              <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5] sm:col-span-2 lg:col-span-3">
                Part numbers (one per line)
                <textarea
                  value={componentForm.part_numbers}
                  onChange={(event) => setComponentForm((current) => ({ ...current, part_numbers: event.target.value }))}
                  className="mt-1.5 min-h-20 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                  required
                />
              </label>
              <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5] sm:col-span-2 lg:col-span-3">
                Additional physical specifications (JSON object)
                <textarea
                  value={componentForm.physical_specifications}
                  onChange={(event) => setComponentForm((current) => ({ ...current, physical_specifications: event.target.value }))}
                  className="mt-1.5 min-h-24 w-full rounded-lg border border-[#dfe6ef] p-3 font-mono text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                  aria-describedby="physical-specs-help"
                />
                <span id="physical-specs-help" className="mt-1 block font-normal text-[#8792a4] dark:text-[#728096]">Example: {"{ \"weight\": \"45 g\" }"}. Evidence field name: physical_specifications.weight</span>
              </label>
            </div>
            <div className="mt-4 flex gap-2">
              <button disabled={formBusy} className="h-10 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50">{editingComponentId ? "Save component" : "Add component draft"}</button>
              {editingComponentId && <button type="button" onClick={() => { setEditingComponentId(null); setComponentForm({ category: "", name: "", manufacturer: "", part_numbers: "", interface: "", dimensions: "", connector_type: "", connector_pin_count: "", voltage: "", capacity: "", revision: "", physical_specifications: "{}" }); }} className="h-10 rounded-lg border border-[#dfe6ef] px-4 text-sm font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Cancel</button>}
            </div>
          </form>

          <form onSubmit={addComponentEvidence} className="mt-6 border-t border-[#edf1f5] pt-6 dark:border-[#1e3a5c]">
            <h3 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Add component evidence</h3>
            <p className="mt-1 text-xs text-[#728096] dark:text-[#a8b4c7]">Evidence is pending review. Use field names such as part_number, interface, manufacturer, or physical_specifications.weight.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <select value={selectedComponentId} onChange={(event) => setSelectedComponentId(event.target.value)} required className="h-10 rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                <option value="">Select component</option>
                {components.map((component) => <option key={component.id} value={component.id}>{component.name}</option>)}
              </select>
              <select value={componentEvidenceForm.source_id} onChange={(event) => setComponentEvidenceForm((current) => ({ ...current, source_id: event.target.value }))} required className="h-10 rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                <option value="">Select source document</option>
                {sources.map((source) => <option key={source.id} value={source.id}>{source.title}</option>)}
              </select>
              <select value={componentEvidenceForm.evidence_type} onChange={(event) => setComponentEvidenceForm((current) => ({ ...current, evidence_type: event.target.value }))} className="h-10 rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                <option value="MANUFACTURER_DOCUMENTATION">Manufacturer documentation</option>
                <option value="MANUFACTURER_PARTS_CATALOGUE">Manufacturer parts catalogue</option>
                <option value="VERIFIED_TECHNICIAN_INSTALLATION">Verified technician installation</option>
                <option value="MULTIPLE_INDEPENDENT_REPAIR_REPORTS">Multiple independent repair reports</option>
                <option value="SECONDARY_TECHNICAL_SOURCE">Secondary technical source</option>
              </select>
              <input value={componentEvidenceForm.field_name} onChange={(event) => setComponentEvidenceForm((current) => ({ ...current, field_name: event.target.value }))} placeholder="Evidence field" required className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <input value={componentEvidenceForm.extracted_value} onChange={(event) => setComponentEvidenceForm((current) => ({ ...current, extracted_value: event.target.value }))} placeholder="Value transcribed from source" required className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <input type="number" min="1" value={componentEvidenceForm.page_number} onChange={(event) => setComponentEvidenceForm((current) => ({ ...current, page_number: event.target.value }))} placeholder="Page number" required className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <textarea value={componentEvidenceForm.quoted_excerpt} onChange={(event) => setComponentEvidenceForm((current) => ({ ...current, quoted_excerpt: event.target.value }))} placeholder="Supporting excerpt" required className="min-h-20 rounded-lg border border-[#dfe6ef] p-3 text-sm sm:col-span-2 lg:col-span-3 dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            </div>
            <button disabled={formBusy || !components.length} className="mt-4 h-10 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50">Submit component evidence for review</button>
          </form>
        </section>

        <section className="mt-6 rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Laptop models and configurations</h2>
              <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Each configuration is stored separately and remains unpublished until reviewed.</p>
            </div>
            <select
              value={selectedVariantId}
              onChange={(event) => setSelectedVariantId(event.target.value)}
              className="h-10 min-w-64 rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
              aria-label="Select laptop configuration"
            >
              <option value="">Select a configuration</option>
              {laptops.map((laptop) => (
                <option key={laptop.id} value={laptop.id}>
                  {laptop.brand} {laptop.model_name} — {laptop.configuration_label}
                </option>
              ))}
            </select>
          </div>

          <div className="mt-5 divide-y divide-[#edf1f5] rounded-xl border border-[#edf1f5] dark:divide-[#1e3a5c] dark:border-[#1e3a5c]">
            {laptops.length === 0 && <p className="p-4 text-sm text-[#728096] dark:text-[#8d9ab5]">No laptop configurations yet.</p>}
            {laptops.map((laptop) => (
              <div key={laptop.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <button className="text-left" onClick={() => setSelectedVariantId(String(laptop.id))}>
                  <span className="block text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{laptop.brand} {laptop.model_name}</span>
                  <span className="mt-1 block text-xs text-[#8792a4] dark:text-[#728096]">
                    {laptop.family_name} · {laptop.machine_type ?? "Machine type not documented"} · {laptop.configuration_label}
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#f0f3f7] px-2.5 py-1 text-xs font-bold text-[#68758a] dark:bg-[#1a3254] dark:text-[#8d9ab5]">
                    {laptop.published ? "Public" : "Draft"}
                  </span>
                  {!laptop.published && <button onClick={() => publishLaptop(laptop.id)} className="h-8 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Publish</button>}
                  <button onClick={() => beginLaptopEdit(laptop)} className="h-8 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Edit</button>
                  <button onClick={() => deleteLaptop(laptop.id)} className="h-8 rounded-lg border border-[#f1dada] px-3 text-xs font-bold text-[#ad4f4f]">Delete</button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={saveLaptop} className="mt-6 border-t border-[#edf1f5] pt-6 dark:border-[#1e3a5c]">
            <h3 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{editingLaptopId ? "Edit configuration" : "Add laptop configuration"}</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {([
                ["brand", "Brand"],
                ["family", "Family"],
                ["model_name", "Model"],
                ["configuration_label", "Configuration label"],
                ["machine_type", "Machine type"],
                ["product_number", "Product number"],
                ["region", "Region"],
                ["release_year", "Release year"],
              ] as const).map(([field, label]) => (
                <label key={field} className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                  {label}
                  <input
                    value={laptopForm[field]}
                    onChange={(event) => setLaptopForm((current) => ({ ...current, [field]: event.target.value }))}
                    className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] outline-none focus:border-[#1769d2] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                    required={["brand", "family", "model_name", "configuration_label"].includes(field)}
                    type={field === "release_year" ? "number" : "text"}
                  />
                </label>
              ))}
              <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5] sm:col-span-2 lg:col-span-3">
                Configuration notes
                <textarea
                  value={laptopForm.configuration_notes}
                  onChange={(event) => setLaptopForm((current) => ({ ...current, configuration_notes: event.target.value }))}
                  className="mt-1.5 min-h-20 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal text-[#0b1f3a] outline-none focus:border-[#1769d2] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                />
              </label>
            </div>
            <div className="mt-4 flex gap-2">
              <button disabled={formBusy} className="h-10 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50">
                {editingLaptopId ? "Save changes" : "Add configuration"}
              </button>
              {editingLaptopId && <button type="button" onClick={() => { setEditingLaptopId(null); setLaptopForm((current) => ({ ...current, model_name: "" })); }} className="h-10 rounded-lg border border-[#dfe6ef] px-4 text-sm font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Cancel</button>}
            </div>
          </form>
        </section>

        <section className="mt-6 rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
          <div>
            <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Hardware specifications</h2>
            <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Unreviewed and AI-generated data remains unpublished.</p>
          </div>
          {!selectedVariantId ? (
            <p className="mt-4 text-sm text-[#728096] dark:text-[#8d9ab5]">Select a laptop configuration to manage its specifications.</p>
          ) : (
            <>
              <div className="mt-5 divide-y divide-[#edf1f5] rounded-xl border border-[#edf1f5] dark:divide-[#1e3a5c] dark:border-[#1e3a5c]">
                {specs.length === 0 && <p className="p-4 text-sm text-[#728096] dark:text-[#8d9ab5]">No specifications saved for this configuration.</p>}
                {specs.map((spec) => (
                  <div key={spec.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <p className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{spec.component_category}: {spec.field_name}</p>
                      <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">{spec.field_value ?? "Not specified"} {spec.unit ?? ""} · {spec.scope}</p>
                      <p className="mt-1 text-xs text-[#8792a4] dark:text-[#728096]">{spec.verification_status} · {spec.published ? "Public" : "Unpublished"}</p>
                    </div>
                    <div className="flex gap-2">
                      {!spec.published && <button onClick={() => publishSpec(spec.id)} className="h-8 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Publish after review</button>}
                      <button onClick={() => beginSpecEdit(spec)} className="h-8 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Edit</button>
                      <button onClick={() => deleteSpec(spec.id)} className="h-8 rounded-lg border border-[#f1dada] px-3 text-xs font-bold text-[#ad4f4f]">Delete</button>
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={saveSpec} className="mt-6 border-t border-[#edf1f5] pt-6 dark:border-[#1e3a5c]">
                <h3 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{editingSpecId ? "Edit specification" : "Add specification"}</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {([
                    ["component_category", "Component category"],
                    ["field_name", "Specification field"],
                    ["field_value", "Value"],
                    ["unit", "Unit"],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                      {label}
                      <input
                        value={specForm[field]}
                        onChange={(event) => setSpecForm((current) => ({ ...current, [field]: event.target.value }))}
                        className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] outline-none focus:border-[#1769d2] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                        required={field === "component_category" || field === "field_name"}
                      />
                    </label>
                  ))}
                  <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                    Specification scope
                    <select value={specForm.scope} onChange={(event) => setSpecForm((current) => ({ ...current, scope: event.target.value as "PLATFORM" | "FACTORY_CONFIGURATION" }))} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                      <option value="PLATFORM">Platform-level</option>
                      <option value="FACTORY_CONFIGURATION">Factory configuration</option>
                    </select>
                  </label>
                  <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                    Source document
                    <select value={specForm.source_id} onChange={(event) => setSpecForm((current) => ({ ...current, source_id: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                      <option value="">No source yet (draft only)</option>
                      {sources.map((source) => <option key={source.id} value={source.id}>{source.title}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                    Page number
                    <input type="number" min="1" value={specForm.page_number} onChange={(event) => setSpecForm((current) => ({ ...current, page_number: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                  </label>
                  <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5] sm:col-span-2 lg:col-span-3">
                    Supporting excerpt
                    <textarea value={specForm.supporting_excerpt} onChange={(event) => setSpecForm((current) => ({ ...current, supporting_excerpt: event.target.value }))} className="mt-1.5 min-h-20 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                  </label>
                  <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5] sm:col-span-2 lg:col-span-3">
                    Notes
                    <textarea value={specForm.notes} onChange={(event) => setSpecForm((current) => ({ ...current, notes: event.target.value }))} className="mt-1.5 min-h-16 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                  </label>
                </div>
                <div className="mt-4 flex gap-2">
                  <button disabled={formBusy} className="h-10 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50">{editingSpecId ? "Save changes" : "Add specification"}</button>
                  {editingSpecId && <button type="button" onClick={() => setEditingSpecId(null)} className="h-10 rounded-lg border border-[#dfe6ef] px-4 text-sm font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Cancel</button>}
                </div>
              </form>
            </>
          )}
        </section>

        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
            <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Source documents</h2>
            <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Add original manufacturer documentation; verify access and reuse terms separately.</p>
            <form onSubmit={addSource} className="mt-4 space-y-3">
              <input aria-label="Publisher" value={sourceForm.publisher} onChange={(event) => setSourceForm((current) => ({ ...current, publisher: event.target.value }))} placeholder="Publisher" required className="h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <input aria-label="Document title" value={sourceForm.title} onChange={(event) => setSourceForm((current) => ({ ...current, title: event.target.value }))} placeholder="Document name" required className="h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <input aria-label="Source URL" type="url" value={sourceForm.source_url} onChange={(event) => setSourceForm((current) => ({ ...current, source_url: event.target.value }))} placeholder="https://..." required className="h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <input aria-label="Document type" value={sourceForm.document_type} onChange={(event) => setSourceForm((current) => ({ ...current, document_type: event.target.value }))} placeholder="Document type" className="h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <button disabled={formBusy} className="h-10 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50">Add source</button>
            </form>
            <div className="mt-5 divide-y divide-[#edf1f5] rounded-xl border border-[#edf1f5] dark:divide-[#1e3a5c] dark:border-[#1e3a5c]">
              {sources.length === 0 && <p className="p-3 text-sm text-[#728096] dark:text-[#8d9ab5]">No source records.</p>}
              {sources.map((source) => (
                <div key={source.id} className="flex items-center justify-between gap-3 p-3">
                  <a href={source.source_url} target="_blank" rel="noreferrer" className="min-w-0">
                    <span className="block truncate text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{source.title}</span>
                    <span className="block text-xs text-[#8792a4] dark:text-[#728096]">{source.publisher} · {source.published ? "Public" : "Unpublished"}</span>
                  </a>
                  {!source.published && <button onClick={() => publishSource(source.id)} className="shrink-0 rounded-lg border border-[#dfe6ef] px-3 py-2 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Publish</button>}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
            <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Evidence claims</h2>
            <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Claims start pending, including manual and AI-extracted values.</p>
            <form onSubmit={addEvidence} className="mt-4 space-y-3">
              <select value={evidenceForm.source_id} onChange={(event) => setEvidenceForm((current) => ({ ...current, source_id: event.target.value }))} required className="h-10 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                <option value="">Select source document</option>
                {sources.map((source) => <option key={source.id} value={source.id}>{source.title}</option>)}
              </select>
              <div className="grid gap-3 sm:grid-cols-2">
                <input value={evidenceForm.component_category} onChange={(event) => setEvidenceForm((current) => ({ ...current, component_category: event.target.value }))} placeholder="Component category" className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                <input value={evidenceForm.field_name} onChange={(event) => setEvidenceForm((current) => ({ ...current, field_name: event.target.value }))} placeholder="Specification field" required className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                <input value={evidenceForm.extracted_value} onChange={(event) => setEvidenceForm((current) => ({ ...current, extracted_value: event.target.value }))} placeholder="Extracted value" className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                <input type="number" min="1" value={evidenceForm.page_number} onChange={(event) => setEvidenceForm((current) => ({ ...current, page_number: event.target.value }))} placeholder="Page number" required className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              </div>
              <textarea value={evidenceForm.quoted_excerpt} onChange={(event) => setEvidenceForm((current) => ({ ...current, quoted_excerpt: event.target.value }))} placeholder="Exact supporting excerpt" required className="min-h-24 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
              <button disabled={!selectedVariantId || formBusy} className="h-10 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50">Submit for review</button>
              {latestEvidenceId && <p className="text-xs text-[#66758b] dark:text-[#8d9ab5]">Latest evidence claim ID: {latestEvidenceId}. Approve it in the review queue before publishing a VERIFIED claim.</p>}
            </form>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
          <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Compatibility claims</h2>
          <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">Each claim requires a source, document, page, excerpt and explanation. VERIFIED needs matching human-approved evidence.</p>
          <form onSubmit={addCompatibilityClaim} className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <select value={compatibilityForm.source_id} onChange={(event) => setCompatibilityForm((current) => ({ ...current, source_id: event.target.value }))} required className="h-10 rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
              <option value="">Source document</option>
              {sources.map((source) => <option key={source.id} value={source.id}>{source.title}</option>)}
            </select>
            <select value={compatibilityForm.component_id} onChange={(event) => setCompatibilityForm((current) => ({ ...current, component_id: event.target.value }))} className="h-10 rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
              <option value="">No exact component linked</option>
              {components.map((component) => <option key={component.id} value={component.id}>{component.name}</option>)}
            </select>
            <input value={compatibilityForm.component_category} onChange={(event) => setCompatibilityForm((current) => ({ ...current, component_category: event.target.value }))} placeholder="Component category" required className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            <select value={compatibilityForm.status} onChange={(event) => setCompatibilityForm((current) => ({ ...current, status: event.target.value as typeof current.status }))} className="h-10 rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
              <option>UNKNOWN</option><option>CONDITIONAL</option><option>UNSUPPORTED</option><option>VERIFIED</option>
            </select>
            <input value={compatibilityForm.document_name} onChange={(event) => setCompatibilityForm((current) => ({ ...current, document_name: event.target.value }))} placeholder="Document name" required className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            <input type="number" min="1" value={compatibilityForm.page_number} onChange={(event) => setCompatibilityForm((current) => ({ ...current, page_number: event.target.value }))} placeholder="Page number" required className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            <input type="number" min="1" value={compatibilityForm.evidence_claim_id} onChange={(event) => setCompatibilityForm((current) => ({ ...current, evidence_claim_id: event.target.value }))} placeholder="Approved evidence claim ID" className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            <textarea value={compatibilityForm.explanation} onChange={(event) => setCompatibilityForm((current) => ({ ...current, explanation: event.target.value }))} placeholder="Technical explanation" required className="min-h-20 rounded-lg border border-[#dfe6ef] p-3 text-sm sm:col-span-2 lg:col-span-3 dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            <textarea value={compatibilityForm.conditions} onChange={(event) => setCompatibilityForm((current) => ({ ...current, conditions: event.target.value }))} placeholder="Conditions or limitations (if any)" className="min-h-16 rounded-lg border border-[#dfe6ef] p-3 text-sm sm:col-span-2 lg:col-span-3 dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            <textarea value={compatibilityForm.supporting_excerpt} onChange={(event) => setCompatibilityForm((current) => ({ ...current, supporting_excerpt: event.target.value }))} placeholder="Exact supporting excerpt from that page" required className="min-h-20 rounded-lg border border-[#dfe6ef] p-3 text-sm sm:col-span-2 lg:col-span-3 dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
            <button disabled={!selectedVariantId || formBusy} className="h-10 rounded-lg bg-[#1769d2] px-4 text-sm font-bold text-white disabled:opacity-50">Save unpublished claim</button>
          </form>
          <div className="mt-5 divide-y divide-[#edf1f5] rounded-xl border border-[#edf1f5] dark:divide-[#1e3a5c] dark:border-[#1e3a5c]">
            {compatibility.length === 0 && <p className="p-4 text-sm text-[#728096] dark:text-[#8d9ab5]">No compatibility claims saved.</p>}
            {compatibility.map((claim) => (
              <div key={claim.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{claim.component_category} · {claim.status}</p>
                  <p className="mt-1 text-xs text-[#8792a4] dark:text-[#728096]">{claim.document_name}, page {claim.page_number} · {claim.published ? "Public" : "Unpublished"}</p>
                </div>
                {!claim.published && <button onClick={() => publishCompatibility(claim.id)} className="h-8 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Publish after review</button>}
              </div>
            ))}
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Repair report review</h2>
              <p className="mt-1 max-w-3xl text-sm text-[#728096] dark:text-[#a8b4c7]">
                Only approved reports contribute to public evidence counts. Reports remain individual evidence, not proof of universal compatibility. Contributor identity is not shown here or publicly.
              </p>
            </div>
            <div className="flex gap-2">
              <select
                aria-label="Filter repair reports by review status"
                value={repairReportStatus}
                onChange={(event) => {
                  const status = event.target.value;
                  setRepairReportStatus(status);
                  void load(accessToken, status);
                }}
                className="h-10 rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
              >
                <option value="PENDING_REVIEW">Pending review</option>
                <option value="NEEDS_EVIDENCE">Needs evidence</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
                <option value="">All statuses</option>
              </select>
              <button onClick={() => void load()} className="h-10 rounded-lg border border-[#dfe6ef] px-3 text-sm font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                Refresh
              </button>
            </div>
          </div>

          <label className="mt-5 block max-w-2xl text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
            Review note (optional)
            <textarea
              value={repairReviewNotes}
              onChange={(event) => setRepairReviewNotes(event.target.value)}
              maxLength={2000}
              placeholder="Explain the review decision or request specific evidence"
              className="mt-1.5 min-h-20 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
            />
          </label>

          {repairReports.length === 0 ? (
            <p className="mt-5 rounded-xl bg-[#f7f9fc] p-5 text-sm text-[#728096] dark:bg-[#0b1f3a] dark:text-[#8d9ab5]">
              No repair reports match this status filter.
            </p>
          ) : (
            <div className="mt-5 space-y-4">
              {repairReports.map((report) => (
                <article key={report.id} className="rounded-xl border border-[#edf1f5] p-4 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#1769d2] dark:text-[#5aa0f7]">
                        Report #{report.id} · {report.review_status.replace(/_/g, " ")}
                      </p>
                      <h3 className="mt-2 text-base font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">
                        {report.brand} {report.family} · {report.exact_model}
                      </h3>
                      <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">
                        {report.component_category} · {report.original_part_number} → {report.replacement_part_number}
                      </p>
                      <p className="mt-1 text-xs text-[#8792a4] dark:text-[#728096]">
                        {report.machine_type ? `Machine type: ${report.machine_type} · ` : ""}
                        {report.product_number ? `Product number: ${report.product_number} · ` : ""}
                        Submitted {new Date(report.submitted_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(report.review_status === "PENDING_REVIEW" || report.review_status === "NEEDS_EVIDENCE") && (
                        <>
                          <button onClick={() => void decideRepairReport(report.id, "APPROVED")} className="h-9 rounded-lg bg-[#1769d2] px-3 text-xs font-bold text-white">Approve</button>
                          <button onClick={() => void decideRepairReport(report.id, "NEEDS_EVIDENCE")} className="h-9 rounded-lg border border-amber-200 px-3 text-xs font-bold text-amber-800">Flag for evidence</button>
                          <button onClick={() => void decideRepairReport(report.id, "REJECTED")} className="h-9 rounded-lg border border-[#e1e6ed] px-3 text-xs font-bold">Reject</button>
                        </>
                      )}
                      <button onClick={() => beginRepairReportEdit(report)} className="h-9 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Edit</button>
                      <button onClick={() => void loadReportAudit(report.id)} className="h-9 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Audit history</button>
                    </div>
                  </div>

                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <div><dt className="text-xs font-bold text-[#8792a4] dark:text-[#728096]">Outcome</dt><dd className="mt-1 text-[#0b1f3a] dark:text-[#f0f4fa]">{report.installation_outcome.replace(/_/g, " ")}</dd></div>
                    <div><dt className="text-xs font-bold text-[#8792a4] dark:text-[#728096]">Physically fitted</dt><dd className="mt-1 text-[#0b1f3a] dark:text-[#f0f4fa]">{report.physically_fitted == null ? "Not recorded" : report.physically_fitted ? "Yes" : "No"}</dd></div>
                    <div><dt className="text-xs font-bold text-[#8792a4] dark:text-[#728096]">Functioned correctly</dt><dd className="mt-1 text-[#0b1f3a] dark:text-[#f0f4fa]">{report.functioned_correctly == null ? "Not recorded" : report.functioned_correctly ? "Yes" : "No"}</dd></div>
                    <div><dt className="text-xs font-bold text-[#8792a4] dark:text-[#728096]">Modifications</dt><dd className="mt-1 whitespace-pre-wrap text-[#0b1f3a] dark:text-[#f0f4fa]">{report.modifications_required || "None recorded"}</dd></div>
                  </dl>
                  {report.notes && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-[#f7f9fc] p-3 text-sm dark:bg-[#0b1f3a] dark:text-[#a8b4c7]">{report.notes}</p>}
                  {report.review_notes && <p className="mt-3 text-sm text-[#66758b] dark:text-[#a8b4c7]">Review note: {report.review_notes}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">Private installation photos:</span>
                    {report.photos.length === 0 ? (
                      <span className="text-xs text-[#8792a4] dark:text-[#728096]">None attached</span>
                    ) : report.photos.map((photo) => (
                      <button
                        key={photo.id}
                        onClick={() => void openRepairPhoto(report.id, photo.id)}
                        className="h-8 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                      >
                        View photo ({Math.ceil(photo.byte_size / 1024)} KB)
                      </button>
                    ))}
                  </div>

                  {editingRepairReportId === report.id && (
                    <form onSubmit={saveRepairReportEdit} className="mt-5 border-t border-[#edf1f5] pt-5 dark:border-[#1e3a5c]">
                      <h4 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Edit report — saving reopens it as pending</h4>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {([
                          ["brand", "Brand"],
                          ["family", "Laptop family"],
                          ["exact_model", "Exact model"],
                          ["machine_type", "Machine type"],
                          ["product_number", "Product number"],
                          ["original_part_number", "Original part number"],
                          ["replacement_part_number", "Replacement part number"],
                          ["component_category", "Component category"],
                        ] as const).map(([field, label]) => (
                          <label key={field} className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                            {label}
                            <input
                              required={["brand", "family", "exact_model", "original_part_number", "replacement_part_number", "component_category"].includes(field)}
                              value={repairReportForm[field]}
                              onChange={(event) => setRepairReportForm((current) => ({ ...current, [field]: event.target.value }))}
                              className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]"
                            />
                          </label>
                        ))}
                        <label className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                          Installation outcome
                          <select value={repairReportForm.installation_outcome} onChange={(event) => setRepairReportForm((current) => ({ ...current, installation_outcome: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                            <option value="SUCCESSFUL_INSTALLATION">Successful installation</option>
                            <option value="FITTED_DID_NOT_FUNCTION">Fitted but did not function</option>
                            <option value="DID_NOT_FIT">Did not physically fit</option>
                            <option value="REQUIRED_MODIFICATION">Required modification</option>
                            <option value="NOT_YET_TESTED">Not yet tested</option>
                          </select>
                        </label>
                        {([
                          ["physically_fitted", "Physically fitted"],
                          ["functioned_correctly", "Functioned correctly"],
                        ] as const).map(([field, label]) => (
                          <label key={field} className="text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                            {label}
                            <select value={repairReportForm[field]} onChange={(event) => setRepairReportForm((current) => ({ ...current, [field]: event.target.value }))} className="mt-1.5 h-10 w-full rounded-lg border border-[#dfe6ef] bg-white px-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">
                              <option value="">Not recorded</option><option value="true">Yes</option><option value="false">No</option>
                            </select>
                          </label>
                        ))}
                      </div>
                      <label className="mt-3 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                        Modifications required
                        <textarea value={repairReportForm.modifications_required} onChange={(event) => setRepairReportForm((current) => ({ ...current, modifications_required: event.target.value }))} className="mt-1.5 min-h-16 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                      </label>
                      <label className="mt-3 block text-xs font-bold text-[#66758b] dark:text-[#8d9ab5]">
                        Notes
                        <textarea value={repairReportForm.notes} onChange={(event) => setRepairReportForm((current) => ({ ...current, notes: event.target.value }))} className="mt-1.5 min-h-20 w-full rounded-lg border border-[#dfe6ef] p-3 text-sm font-normal text-[#0b1f3a] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]" />
                      </label>
                      <div className="mt-3 flex gap-2">
                        <button disabled={formBusy} className="h-9 rounded-lg bg-[#1769d2] px-3 text-xs font-bold text-white disabled:opacity-50">Save edits</button>
                        <button type="button" onClick={() => { setEditingRepairReportId(null); setRepairReportForm(emptyRepairReportForm); }} className="h-9 rounded-lg border border-[#dfe6ef] px-3 text-xs font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">Cancel</button>
                      </div>
                    </form>
                  )}

                  {selectedAuditReportId === report.id && (
                    <div className="mt-5 border-t border-[#edf1f5] pt-4 dark:border-[#1e3a5c]">
                      <h4 className="text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Audit history</h4>
                      {reportAudit.length === 0 ? (
                        <p className="mt-2 text-xs text-[#8792a4] dark:text-[#728096]">No administrative changes have been recorded.</p>
                      ) : (
                        <ol className="mt-3 space-y-3">
                          {reportAudit.map((entry) => (
                            <li key={entry.id} className="rounded-lg bg-[#f7f9fc] p-3 text-xs dark:bg-[#0b1f3a] dark:text-[#a8b4c7]">
                              <p className="font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{entry.action.replace(/_/g, " ")} · {new Date(entry.created_at).toLocaleString()}</p>
                              {entry.note && <p className="mt-1 text-[#66758b] dark:text-[#a8b4c7]">{entry.note}</p>}
                              <details className="mt-2">
                                <summary className="cursor-pointer font-bold text-[#1769d2] dark:text-[#5aa0f7]">View recorded before/after details</summary>
                                <pre className="mt-2 overflow-auto whitespace-pre-wrap text-[11px] text-[#0b1f3a] dark:text-[#f0f4fa]">{JSON.stringify({ before: entry.before_record, after: entry.after_record }, null, 2)}</pre>
                              </details>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
          <section className="rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
            <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Evidence review queue</h2>
            {reviews.length === 0 ? (
              <p className="mt-5 rounded-xl bg-[#f7f9fc] p-5 text-sm text-[#728096] dark:bg-[#0b1f3a] dark:text-[#8d9ab5]">No pending evidence claims.</p>
            ) : (
              <div className="mt-5 space-y-3">
                {reviews.map((review) => (
                  <article key={review.id} className="rounded-xl border border-[#edf1f5] p-4 dark:border-[#1e3a5c] dark:bg-[#0f2038]">
                    <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#1769d2] dark:text-[#5aa0f7]">
                      {review.component_name ?? review.components?.name ?? review.model_name ?? "Subject pending"}
                    </p>
                    <h3 className="mt-2 text-sm font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">{review.field_name}</h3>
                    <p className="mt-1 text-sm text-[#728096] dark:text-[#a8b4c7]">{review.extracted_value ?? "No extracted value"}</p>
                    <p className="mt-2 line-clamp-2 text-xs text-[#8792a4] dark:text-[#728096]">{review.quoted_excerpt}</p>
                    <div className="mt-4 flex gap-2">
                      <button onClick={() => decide(review.id, "approve")} className="flex h-9 items-center gap-2 rounded-lg bg-[#1769d2] px-3 text-xs font-bold text-white"><CheckCircle2 size={14} /> Approve</button>
                      <button onClick={() => decide(review.id, "conflict")} className="h-9 rounded-lg border border-amber-200 px-3 text-xs font-bold text-amber-800">Flag conflict</button>
                      <button onClick={() => decide(review.id, "reject")} className="flex h-9 items-center gap-2 rounded-lg border border-[#e1e6ed] px-3 text-xs font-bold"><XCircle size={14} /> Reject</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <aside className="space-y-5">
            <section className="rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Upload source</h2>
              <label className="mt-5 flex h-32 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#bfcde0] bg-[#fafcff] text-sm font-bold text-[#66758b] dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#8d9ab5]">
                <Upload size={22} className="mb-2 text-[#1769d2] dark:text-[#5aa0f7]" />
                Choose permitted PDF
                <input type="file" accept=".pdf,application/pdf" onChange={uploadPdf} className="hidden" />
              </label>
            </section>
            <section className="rounded-2xl border border-[#e3e8ef] bg-white p-6 dark:border-[#1e3a5c] dark:bg-[#112440]">
              <h2 className="text-lg font-bold text-[#0b1f3a] dark:text-[#f0f4fa]">Exports</h2>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <button onClick={() => exportRecords("csv")} className="h-10 rounded-lg border border-[#dfe6ef] text-sm font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">CSV</button>
                <button onClick={() => exportRecords("json")} className="h-10 rounded-lg border border-[#dfe6ef] text-sm font-bold dark:border-[#1a3254] dark:bg-[#0f2038] dark:text-[#f0f4fa]">JSON</button>
              </div>
            </section>
          </aside>
        </div>
        {repairPhotoUrl && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Private installation photo"
            className="fixed inset-0 z-50 grid place-items-center bg-[#0b1f3a]/80 p-5"
          >
            <div className="relative max-h-[85vh] w-full max-w-4xl rounded-2xl bg-white p-3">
              <button
                onClick={() => {
                  URL.revokeObjectURL(repairPhotoUrl);
                  setRepairPhotoUrl(null);
                }}
                className="mb-3 rounded-lg border border-[#dfe6ef] px-3 py-2 text-sm font-bold"
              >
                Close photo
              </button>
              <div className="relative h-[70vh] w-full">
                <Image src={repairPhotoUrl} alt="Private installation evidence" fill unoptimized className="object-contain" />
              </div>
            </div>
          </div>
        )}
        {message && <p className="mt-5 text-sm text-[#66758b]">{message}</p>}
      </div>
    </main>
  );
}
