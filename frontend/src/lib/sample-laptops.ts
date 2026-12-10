export type LaptopDetail = {
  laptop: {
    id: number;
    model_id?: number;
    brand: string;
    family_name: string;
    model_name: string;
    machine_type: string | null;
    product_number: string | null;
    region?: string | null;
    release_year: number | null;
    configuration_label?: string | null;
    configuration_notes: string | null;
  };
  hardware_slots: Array<{
    id: number;
    component_category: string;
    slot_type: string | null;
    interface: string | null;
    physical_dimensions: string | null;
    capacity_limit: string | null;
    notes: string | null;
  }>;
  hardware_specs: Array<{
    id: number;
    component_category: string;
    field_name: string;
    field_value: string | null;
    unit: string | null;
    scope: string;
    notes: string | null;
    page_number: number | null;
    supporting_excerpt: string | null;
    source_title?: string | null;
    source_url?: string | null;
    sources?: { title: string; source_url: string } | null;
  }>;
  compatibility: Array<{
    id: number;
    component_category: string;
    status: "VERIFIED" | "CONDITIONAL" | "UNSUPPORTED" | "UNKNOWN";
    conditions: string | null;
    explanation: string;
    source_id: number;
    document_name: string;
    page_number: number;
    supporting_excerpt: string;
    sources?: { publisher: string; title: string; source_url: string } | null;
  }>;
  sources: Array<{
    id: number;
    publisher: string;
    title: string;
    source_url: string;
    document_type: string | null;
  }>;
  repair_evidence?: Array<{
    component_category: string;
    original_part_number: string;
    replacement_part_number: string;
    report_count: number;
    successful_reports: number;
    outcomes: Record<string, number>;
    latest_report_at: string | null;
    evidence_limitations: string;
  }>;
};

export const sampleLaptopRecords: LaptopDetail[] = [
  {
    laptop: {
      id: 1,
      model_id: 1,
      brand: "Lenovo",
      family_name: "ThinkPad T Series",
      model_name: "ThinkPad T480",
      machine_type: null,
      product_number: null,
      region: null,
      release_year: null,
      configuration_label: "Unspecified configuration",
      configuration_notes: "No hardware configuration specifications have been verified yet.",
    },
    hardware_slots: [],
    hardware_specs: [],
    compatibility: [],
    sources: [
      {
        id: 1,
        publisher: "Lenovo",
        title: "ThinkPad T480 - PSREF",
        source_url: "https://psref.lenovo.com/Product/ThinkPad/ThinkPad_T480",
        document_type: "Manufacturer specification sheet",
      },
      {
        id: 2,
        publisher: "Lenovo",
        title: "ThinkPad T480 Hardware Maintenance Manual",
        source_url: "https://download.lenovo.com/pccbbs/mobiles_pdf/t480_hmm_en.pdf",
        document_type: "Hardware maintenance manual",
      },
      {
        id: 3,
        publisher: "Lenovo",
        title: "ThinkPad T480 User Guide",
        source_url: "https://download.lenovo.com/pccbbs/mobiles_pdf/t480_ug_en.pdf",
        document_type: "User guide",
      },
    ],
    repair_evidence: [],
  },
];
