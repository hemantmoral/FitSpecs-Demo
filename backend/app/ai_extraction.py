import json
import os
from typing import Optional


class ProviderIndependentExtractor:
    """A provider-neutral adapter. It never approves or invents extracted claims."""

    def extract(self, text: str, source_url: str, page_number: int) -> list[dict]:
        api_key = os.getenv("AI_EXTRACTION_API_KEY")
        if not api_key:
            return []

        # Provider-specific implementations should implement the prompt and response
        # contract below. This module deliberately performs no compatibility inference.
        prompt = (
            "Extract only explicitly stated laptop hardware specifications as JSON. "
            "Never infer compatibility or merge configurations. "
            "Include model identifier, component category, field name, extracted value, "
            "unit, source URL, page number, exact supporting excerpt, confidence and missing information."
        )
        _ = prompt, text, source_url, page_number
        return []


def validate_extraction_payload(payload: object) -> Optional[dict]:
    if not isinstance(payload, dict):
        return None
    required = {
        "model_identifier",
        "component_category",
        "field_name",
        "extracted_value",
        "source_url",
        "page_number",
        "quoted_excerpt",
        "confidence",
    }
    if not required.issubset(payload):
        return None
    if not str(payload["quoted_excerpt"]).strip():
        return None
    try:
        confidence = float(payload["confidence"])
    except (TypeError, ValueError):
        return None
    if not 0 <= confidence <= 1:
        return None
    return json.loads(json.dumps(payload))
