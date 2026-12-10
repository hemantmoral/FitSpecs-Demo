import io
import os
import re
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError


class InvalidIdentificationImage(ValueError):
    pass


class OCRUnavailableError(RuntimeError):
    pass


class OCRProcessingError(RuntimeError):
    pass


_FORMATS = {
    ".jpg": ("JPEG", "image/jpeg"),
    ".jpeg": ("JPEG", "image/jpeg"),
    ".png": ("PNG", "image/png"),
    ".webp": ("WEBP", "image/webp"),
}
_PART_NUMBER = re.compile(r"(?<![A-Z0-9])[A-Z0-9][A-Z0-9._/-]{3,}[A-Z0-9](?![A-Z0-9])", re.IGNORECASE)
_REVISION_LABEL = re.compile(r"\b(?:REV(?:ISION)?|VER(?:SION)?)\b", re.IGNORECASE)
_MANUFACTURERS = (
    "HEWLETT PACKARD",
    "WESTERN DIGITAL",
    "SK HYNIX",
    "SKHYNIX",
    "KINGSTON",
    "SAMSUNG",
    "TOSHIBA",
    "PANASONIC",
    "SEAGATE",
    "LENOVO",
    "DELL",
    "HP",
    "ASUS",
    "ACER",
    "INTEL",
    "AMD",
    "NVIDIA",
    "MICRON",
    "SONY",
    "LG",
)


def decode_identification_image(
    filename: str | None,
    content_type: str | None,
    content: bytes,
) -> Image.Image:
    if not filename:
        raise InvalidIdentificationImage("Choose a JPG, PNG, or WEBP image.")
    expected = _FORMATS.get(Path(filename).suffix.casefold())
    if expected is None:
        raise InvalidIdentificationImage("Only JPG, JPEG, PNG, and WEBP photos are supported.")
    if not content:
        raise InvalidIdentificationImage("The selected image is empty.")
    if content_type not in (None, "", "application/octet-stream", expected[1]):
        raise InvalidIdentificationImage("The image content type does not match its file extension.")

    try:
        with Image.open(io.BytesIO(content)) as image:
            if image.format != expected[0]:
                raise InvalidIdentificationImage("Image content does not match its file extension.")
            if image.width * image.height > 20_000_000:
                raise InvalidIdentificationImage("Image dimensions exceed the 20-megapixel limit.")
            image.verify()
        with Image.open(io.BytesIO(content)) as image:
            oriented = ImageOps.exif_transpose(image)
            return oriented.convert("RGB")
    except InvalidIdentificationImage:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise InvalidIdentificationImage("The uploaded file is not a valid supported image.") from exc


def run_photo_ocr(image: Image.Image) -> str:
    try:
        import pytesseract
    except ImportError as exc:
        raise OCRUnavailableError("The optional OCR package is not installed.") from exc

    tesseract_cmd = os.getenv("TESSERACT_CMD")
    if tesseract_cmd:
        pytesseract.pytesseract.tesseract_cmd = tesseract_cmd
    try:
        return pytesseract.image_to_string(image, config="--psm 6", timeout=20)
    except pytesseract.TesseractNotFoundError as exc:
        raise OCRUnavailableError("The Tesseract OCR executable is not installed or configured.") from exc
    except (pytesseract.TesseractError, RuntimeError) as exc:
        raise OCRProcessingError("Tesseract could not process the uploaded image.") from exc


def extract_visible_candidates(text: str) -> dict:
    normalized_text = text[:5000]
    part_numbers: list[str] = []
    seen_part_numbers: set[str] = set()
    for match in _PART_NUMBER.finditer(normalized_text):
        candidate = match.group().strip("._/-")
        key = candidate.casefold()
        if (
            len(candidate) >= 5
            and any(character.isalpha() for character in candidate)
            and any(character.isdigit() for character in candidate)
            and key not in seen_part_numbers
        ):
            part_numbers.append(candidate)
            seen_part_numbers.add(key)
        if len(part_numbers) == 10:
            break

    upper_text = normalized_text.upper()
    manufacturer = next(
        (
            candidate
            for candidate in _MANUFACTURERS
            if re.search(rf"(?<![A-Z0-9]){re.escape(candidate)}(?![A-Z0-9])", upper_text)
        ),
        None,
    )
    revision_candidates = [
        line.strip()[:160]
        for line in normalized_text.splitlines()
        if _REVISION_LABEL.search(line)
    ][:10]
    return {
        "text": normalized_text.strip(),
        "part_numbers": part_numbers,
        "manufacturer": manufacturer,
        "revision_candidates": revision_candidates,
    }
