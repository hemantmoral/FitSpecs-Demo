from abc import ABC, abstractmethod
from pathlib import Path
from typing import Iterable


class ManufacturerConnector(ABC):
    manufacturer_name = ""

    @abstractmethod
    def discover_models(self) -> Iterable[str]:
        """Return permitted manufacturer model identifiers."""

    @abstractmethod
    def collect_documents(self, model_identifier: str) -> Iterable[dict]:
        """Return publicly accessible document metadata."""


class LenovoConnector(ManufacturerConnector):
    manufacturer_name = "Lenovo"

    def discover_models(self) -> Iterable[str]:
        return ("ThinkPad T480",)

    def collect_documents(self, model_identifier: str) -> Iterable[dict]:
        if model_identifier != "ThinkPad T480":
            return ()
        return (
            {
                "title": "ThinkPad T480 - PSREF",
                "source_url": "https://psref.lenovo.com/Product/ThinkPad/ThinkPad_T480",
                "document_type": "Manufacturer specification sheet",
            },
            {
                "title": "ThinkPad T480 Hardware Maintenance Manual",
                "source_url": "https://download.lenovo.com/pccbbs/mobiles_pdf/t480_hmm_en.pdf",
                "document_type": "Hardware maintenance manual",
            },
        )


class PdfTextExtractor:
    def extract(self, path: Path) -> list[dict]:
        import fitz

        document = fitz.open(path)
        pages = []
        for index, page in enumerate(document, start=1):
            text = page.get_text("text").strip()
            if text:
                pages.append({"page_number": index, "text": text})
        document.close()
        return pages

