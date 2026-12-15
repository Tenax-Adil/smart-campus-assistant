"""AWS Lambda handler for the Smart Campus Assistant REST API."""

from __future__ import annotations

import base64
import binascii
from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from typing import Any
import urllib.error
import urllib.request

import boto3
from boto3.dynamodb.conditions import Attr
from botocore.config import Config
from botocore.exceptions import ClientError

logger = logging.getLogger(__name__)
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

ALLOWED_CATEGORIES = (
    "Electrical",
    "Plumbing",
    "IT/Wi-Fi",
    "Infrastructure",
    "Lost & Found",
    "Cleanliness",
)
ALLOWED_PRIORITIES = ("High", "Medium", "Low")
ALLOWED_STATUSES = ("Open", "In Progress", "Resolved")
ALLOWED_LANGUAGES = ("en", "hi")
ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ("image/jpeg", "jpg"),
    "image/jpg": ("image/jpeg", "jpg"),
    "image/png": ("image/png", "png"),
}
VALID_KEY_PATTERN = re.compile(r"^(uploads|resolutions)/[A-Za-z0-9._-]+\.(jpg|jpeg|png)$")
VALID_ROLL_NO_PATTERN = re.compile(r"^[A-Z0-9-]{2,24}$")
DEVANAGARI_PATTERN = re.compile(r"[\u0900-\u097F]")
MAX_IMAGE_BYTES = 5 * 1024 * 1024
PRESIGNED_GET_TTL_SECONDS = 3600
PRESIGNED_PUT_TTL_SECONDS = 300
ADMIN_TOKEN_TTL_SECONDS = 8 * 3600

CORS_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
}

CATEGORY_RULES: dict[str, dict[str, tuple[str, ...]]] = {
    "Electrical": {
        "keywords": (
            "light",
            "bulb",
            "lamp",
            "tube",
            "fan",
            "ac",
            "air conditioner",
            "aircon",
            "power",
            "socket",
            "outlet",
            "switch",
            "spark",
            "short circuit",
            "breaker",
            "fuse",
            "wiring",
            "blackout",
            "electricity",
            "projector",
            "flicker",
            "dim",
            "bijli",
            "pankha",
            "tubelight",
            "बिजली",
            "लाइट",
            "पंखा",
            "बल्ब",
            "स्विच",
            "शॉर्ट सर्किट",
        ),
        "labels": (
            "light",
            "lighting",
            "lamp",
            "light fixture",
            "ceiling fan",
            "chandelier",
            "spotlight",
            "electrical device",
            "lamp shade",
            "fluorescent",
        ),
    },
    "Plumbing": {
        "keywords": (
            "water",
            "leak",
            "leakage",
            "leaking",
            "pipe",
            "tap",
            "faucet",
            "washroom",
            "bathroom",
            "toilet",
            "restroom",
            "sink",
            "drain",
            "clog",
            "overflow",
            "flood",
            "drip",
            "dripping",
            "seepage",
            "flush",
            "plumbing",
            "puddle",
            "pani",
            "nal",
            "पानी",
            "नल",
            "लीक",
            "पाइप",
            "बाथरूम",
            "वॉशरूम",
            "टॉयलेट",
        ),
        "labels": (
            "water",
            "sink",
            "tap",
            "faucet",
            "bathroom",
            "toilet",
            "plumbing",
            "plumbing fixture",
            "puddle",
            "liquid",
            "shower",
        ),
    },
    "IT/Wi-Fi": {
        "keywords": (
            "wifi",
            "wi-fi",
            "internet",
            "router",
            "network",
            "lan",
            "ethernet",
            "computer",
            "pc",
            "printer",
            "server",
            "signal",
            "disconnect",
            "no connection",
            "offline",
            "access point",
            "smartboard",
            "modem",
            "bandwidth",
            "वाई-फाई",
            "इंटरनेट",
            "राउटर",
            "कंप्यूटर",
            "नेटवर्क",
        ),
        "labels": (
            "router",
            "modem",
            "computer",
            "laptop",
            "monitor",
            "screen",
            "keyboard",
            "electronics",
            "hardware",
            "pc",
            "printer",
        ),
    },
    "Infrastructure": {
        "keywords": (
            "chair",
            "desk",
            "table",
            "bench",
            "door",
            "window",
            "glass",
            "wall",
            "ceiling",
            "flooring",
            "floor tile",
            "tiles",
            "roof",
            "stair",
            "staircase",
            "railing",
            "elevator",
            "lift",
            "lock",
            "hinge",
            "crack",
            "cracked",
            "furniture",
            "podium",
            "whiteboard",
            "cabinet",
            "shelf",
            "collapsed",
            "darwaza",
            "khidki",
            "kursi",
            "दरवाजा",
            "खिड़की",
            "कुर्सी",
            "टेबल",
            "दीवार",
            "लिफ्ट",
            "छत",
        ),
        "labels": (
            "furniture",
            "chair",
            "table",
            "desk",
            "door",
            "window",
            "damage",
            "wall",
            "building",
            "wood",
            "glass",
            "staircase",
        ),
    },
    "Lost & Found": {
        "keywords": (
            "lost",
            "found",
            "missing",
            "wallet",
            "id card",
            "keys",
            "keychain",
            "phone",
            "bag",
            "backpack",
            "bottle",
            "umbrella",
            "earbuds",
            "airpods",
            "misplaced",
            "forgot",
            "left behind",
            "खोया",
            "मिला",
            "बैग",
            "पर्स",
            "चाबी",
            "फोन",
        ),
        "labels": (
            "backpack",
            "bag",
            "handbag",
            "wallet",
            "mobile phone",
            "key",
            "book",
            "glasses",
            "watch",
            "bottle",
        ),
    },
    "Cleanliness": {
        "keywords": (
            "dirty",
            "trash",
            "garbage",
            "bin",
            "dustbin",
            "spill",
            "smell",
            "odor",
            "foul",
            "clean",
            "sweep",
            "mop",
            "dust",
            "stain",
            "litter",
            "mess",
            "sanitation",
            "pest",
            "hygiene",
            "janitor",
            "ganda",
            "kachra",
            "safai",
            "कचरा",
            "गंदगी",
            "सफाई",
            "बदबू",
            "डस्टबिन",
        ),
        "labels": (
            "trash",
            "garbage",
            "waste",
            "litter",
            "trash can",
            "bin",
            "mess",
        ),
    },
}

HIGH_PRIORITY_TERMS = (
    "spark",
    "fire",
    "smoke",
    "short circuit",
    "flood",
    "burst",
    "electrocut",
    "hazard",
    "urgent",
    "emergency",
    "broken glass",
    "no power",
    "blackout",
    "server down",
    "security",
    "leakage",
    "leak",
    "leaking",
    "overflow",
    "exposed wire",
    "आग",
    "धुआं",
    "लीक",
    "चिंगारी",
    "आपातकालीन",
    "तुरंत",
)

LOW_PRIORITY_TERMS = (
    "dust",
    "stain",
    "minor",
    "cosmetic",
    "paint",
    "lost",
    "found",
    "misplaced",
    "forgot",
    "umbrella",
    "bottle",
    "धूल",
    "खोया",
)

LOCATION_PATTERNS = (
    re.compile(r"\b(?:block|building|bldg|wing|tower)\s+[a-z0-9]{1,4}\b", re.IGNORECASE),
    re.compile(r"\bhostel(?:\s+(?:[a-z]|\d{1,3}))?\b", re.IGNORECASE),
    re.compile(r"\b(?:\d+(?:st|nd|rd|th)|ground|first|second|third|fourth)\s+floor\b", re.IGNORECASE),
    re.compile(r"\b(?:room|rm)\s+[a-z0-9-]{1,6}\b", re.IGNORECASE),
    re.compile(r"\b(?:computer|physics|chemistry|biology|electronics|robotics)?\s*lab(?:\s+(?:[a-z]|\d{1,3}))?\b", re.IGNORECASE),
    re.compile(r"\b(?:washroom|restroom|bathroom)\s+corridor\b", re.IGNORECASE),
    re.compile(r"\b(?:library|cafeteria|canteen|auditorium|gym|reception|corridor|parking|main\s+gate|lecture\s+hall(?:\s+(?:[a-z]|\d{1,3}))?)\b", re.IGNORECASE),
)

_CLIENTS: dict[str, Any] = {}


class DecimalEncoder(json.JSONEncoder):
    """Serialize DynamoDB Decimal values into native JSON numbers."""

    def default(self, obj: Any) -> Any:
        if isinstance(obj, Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def _get_region() -> str:
    return os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "ap-southeast-2"


def _get_clients() -> dict[str, Any]:
    """Lazily initialize and reuse AWS SDK clients across warm Lambda invocations."""
    if not _CLIENTS:
        region = _get_region()
        s3_config = Config(
            signature_version="s3v4",
            s3={"addressing_style": "virtual"},
            retries={"max_attempts": 3, "mode": "standard"},
        )
        std_config = Config(retries={"max_attempts": 3, "mode": "standard"})
        _CLIENTS["dynamodb_table"] = boto3.resource("dynamodb", region_name=region, config=std_config).Table(
            os.environ["TICKETS_TABLE_NAME"]
        )
        _CLIENTS["s3"] = boto3.client(
            "s3",
            region_name=region,
            endpoint_url=f"https://s3.{region}.amazonaws.com",
            config=s3_config,
        )
        _CLIENTS["rekognition"] = boto3.client("rekognition", region_name=region, config=std_config)
        _CLIENTS["polly"] = boto3.client("polly", region_name=region, config=std_config)
    return _CLIENTS


def _json_response(status_code: int, payload: Any) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(payload, cls=DecimalEncoder, ensure_ascii=False),
    }


def _parse_json_body(event: dict[str, Any]) -> dict[str, Any]:
    raw_body = event.get("body")
    if not raw_body:
        return {}
    if event.get("isBase64Encoded"):
        raw_body = base64.b64decode(raw_body).decode("utf-8")
    parsed = json.loads(raw_body)
    if not isinstance(parsed, dict):
        raise ValueError("Request body must be a JSON object.")
    return parsed


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _generate_ticket_id() -> str:
    suffix = 1000 + secrets.randbelow(9000)
    ms_part = int(time.time() * 100) % 100
    return f"TKT-{ms_part:02d}{suffix}"


def _resolve_language(requested: str, message: str = "") -> str:
    lang = requested.strip().lower()
    if lang in ("hi", "hinglish", "hindi"):
        return "hi"
    if lang in ("en", "english"):
        return "en"
    if DEVANAGARI_PATTERN.search(message or ""):
        return "hi"
    return "en"


def _voice_config_for_language(language: str) -> dict[str, str]:
    if language == "hi":
        return {
            "voice_id": os.environ.get("POLLY_HI_VOICE_ID", "Kajal"),
            "engine": os.environ.get("POLLY_HI_ENGINE", "neural"),
            "language_code": "hi-IN",
        }
    return {
        "voice_id": os.environ.get("POLLY_VOICE_ID", "Joanna"),
        "engine": os.environ.get("POLLY_EN_ENGINE", "neural"),
        "language_code": "en-US",
    }


def _validate_s3_image_key(image_key: str) -> str:
    cleaned = image_key.strip()
    if not VALID_KEY_PATTERN.match(cleaned):
        raise ValueError("Invalid imageKey format. Must start with uploads/ or resolutions/ and end with .jpg, .jpeg, or .png.")
    return cleaned


def _decode_image_base64(image_base64: str) -> tuple[bytes, str, str]:
    """Decode base64 image string (with optional data URL prefix) and infer format."""
    content_type = "image/jpeg"
    ext = "jpg"
    encoded = image_base64.strip()
    if encoded.startswith("data:") and "," in encoded:
        header, encoded = encoded.split(",", 1)
        mime_match = re.search(r"data:(image/[a-zA-Z0-9.+-]+)", header)
        if mime_match:
            detected_mime = mime_match.group(1).lower()
            if detected_mime in ALLOWED_IMAGE_TYPES:
                content_type, ext = ALLOWED_IMAGE_TYPES[detected_mime]
            else:
                content_type = detected_mime

    try:
        image_bytes = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Invalid imageBase64 payload.") from exc

    if not image_bytes:
        raise ValueError("Decoded image payload is empty.")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Uploaded image exceeds 5 MB limit.")

    if image_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        content_type, ext = "image/png", "png"
    elif image_bytes.startswith(b"\xff\xd8\xff"):
        content_type, ext = "image/jpeg", "jpg"

    return image_bytes, content_type, ext


def _generate_presigned_get_url(s3_client: Any, bucket: str, key: str) -> str:
    return s3_client.generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket, "Key": key},
        ExpiresIn=PRESIGNED_GET_TTL_SECONDS,
    )


def _refresh_media_urls(item: dict[str, Any], s3_client: Any, bucket: str) -> dict[str, Any]:
    refreshed = dict(item)
    if refreshed.get("imageKey"):
        refreshed["imageUrl"] = _generate_presigned_get_url(s3_client, bucket, refreshed["imageKey"])
    if refreshed.get("resolutionImageKey"):
        refreshed["resolutionImageUrl"] = _generate_presigned_get_url(
            s3_client, bucket, refreshed["resolutionImageKey"]
        )
    if refreshed.get("audioKey"):
        refreshed["audioUrl"] = _generate_presigned_get_url(s3_client, bucket, refreshed["audioKey"])
    return refreshed


def _detect_labels_from_s3(rekognition_client: Any, bucket: str, image_key: str) -> list[dict[str, Any]]:
    try:
        rek_resp = rekognition_client.detect_labels(
            Image={"S3Object": {"Bucket": bucket, "Name": image_key}},
            MaxLabels=6,
            MinConfidence=75,
        )
        return [
            {
                "name": lbl["Name"],
                "confidence": Decimal(str(round(float(lbl["Confidence"]), 1))),
            }
            for lbl in rek_resp.get("Labels", [])
        ]
    except ClientError as exc:
        logger.warning("Rekognition detect_labels skipped for %s: %s", image_key, exc)
        return []


def _normalize_labels(raw_labels: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_labels, list):
        return []
    normalized: list[dict[str, Any]] = []
    for entry in raw_labels[:6]:
        if isinstance(entry, dict) and entry.get("name"):
            try:
                conf = Decimal(str(round(float(entry.get("confidence", 0)), 1)))
            except (TypeError, ValueError):
                conf = Decimal("0.0")
            normalized.append({"name": str(entry["name"])[:60], "confidence": conf})
    return normalized


def extract_location(message: str) -> str:
    """Extract normalized campus location tokens from free-form text."""
    if not message.strip():
        return "Main Campus (Unspecified)"

    matches: list[tuple[int, str]] = []
    for pattern in LOCATION_PATTERNS:
        for match in pattern.finditer(message):
            token = " ".join(match.group(0).split())
            if not any(existing.lower() in token.lower() or token.lower() in existing.lower() for _, existing in matches):
                matches.append((match.start(), token))

    if not matches:
        return "Main Campus (Unspecified)"

    matches.sort(key=lambda pair: pair[0])
    formatted: list[str] = []
    for _, raw in matches:
        words = []
        for part in raw.split():
            if re.match(r"^(?:[A-Z0-9-]+|\d+(?:st|nd|rd|th))$", part, re.IGNORECASE) and len(part) <= 4 and any(ch.isdigit() for ch in part):
                words.append(part.lower() if re.match(r"^\d+(?:st|nd|rd|th)$", part, re.IGNORECASE) else part.upper())
            elif len(part) == 1:
                words.append(part.upper())
            else:
                words.append(part.capitalize())
        formatted.append(" ".join(words))

    return ", ".join(formatted[:3])


def _keyword_matched(keyword: str, message_lower: str) -> bool:
    if keyword.isascii():
        return bool(re.search(rf"\b{re.escape(keyword)}\b", message_lower))
    return keyword in message_lower


def _score_categories(message_lower: str, label_names_lower: list[str]) -> str:
    scores: dict[str, int] = {category: 0 for category in ALLOWED_CATEGORIES}
    for category, rules in CATEGORY_RULES.items():
        for kw in rules["keywords"]:
            if _keyword_matched(kw, message_lower):
                scores[category] += 3
        for lbl_kw in rules["labels"]:
            if any(lbl_kw in lbl for lbl in label_names_lower):
                scores[category] += 2

    best_category = "Infrastructure"
    best_score = 0
    for category in ALLOWED_CATEGORIES:
        if scores[category] > best_score:
            best_score = scores[category]
            best_category = category
    return best_category


def _determine_priority(message_lower: str, category: str, label_names_lower: list[str]) -> str:
    if any(_keyword_matched(term, message_lower) for term in HIGH_PRIORITY_TERMS):
        if category in ("Lost & Found", "Cleanliness") and "overflow" in message_lower and "water" not in message_lower:
            return "Medium"
        return "High"
    if any(term in lbl for lbl in label_names_lower for term in ("fire", "smoke", "flood", "spark")):
        return "High"
    if category in ("Lost & Found", "Cleanliness") and not any(w in message_lower for w in ("urgent", "blocking", "biohazard")):
        return "Low"
    if any(_keyword_matched(term, message_lower) for term in LOW_PRIORITY_TERMS):
        return "Low"
    return "Medium"


def _build_issue_title(message: str, category: str, location: str, label_names: list[str]) -> str:
    cleaned = re.sub(r"\s+", " ", message).strip()
    if cleaned:
        first_sentence = re.split(r"[.!?।]", cleaned)[0].strip()
        summary = first_sentence[:58].rstrip(" ,;:-")
        if len(first_sentence) > 58:
            summary = summary.rsplit(" ", 1)[0] + "..."
        if location != "Main Campus (Unspecified)" and location.lower() not in summary.lower():
            return f"{category}: {summary} ({location})"
        return f"{category}: {summary}"

    if label_names:
        return f"{category} Issue ({', '.join(label_names[:2])})"
    return f"{category} Maintenance Request"


def build_reply_message(
    student_name: str,
    ticket_id: str,
    category: str,
    priority: str,
    location: str,
    label_names: list[str] | None = None,
) -> str:
    """Build concise English confirmation text displayed in the UI."""
    labels = label_names or []
    visual_note = f" Visual scan detected {', '.join(labels[:3])}." if labels else ""
    return (
        f"Hello {student_name}, ticket {ticket_id} has been logged under {category} "
        f"with {priority} priority for {location}.{visual_note} "
        "Campus maintenance has been notified and will review this shortly."
    )


def build_speech_text(
    language: str,
    student_name: str,
    ticket_id: str,
    category: str,
    priority: str,
    location: str,
    label_names: list[str] | None = None,
    english_override: str = "",
) -> str:
    """Build spoken confirmation text for Amazon Polly (English or natural Hinglish)."""
    if language != "hi":
        return english_override or build_reply_message(
            student_name, ticket_id, category, priority, location, label_names
        )

    labels = label_names or []
    loc_spoken = "Main Campus" if location == "Main Campus (Unspecified)" else location
    visual_spoken = f" Photo scan में {', '.join(labels[:3])} detect हुआ है।" if labels else ""
    return (
        f"नमस्ते {student_name}, आपका ticket {ticket_id} {category} category में "
        f"{priority} priority के साथ {loc_spoken} के लिए register हो गया है।{visual_spoken} "
        "हमारी maintenance team जल्द ही इस पर action लेगी।"
    )


def build_status_reply_message(
    ticket_id: str,
    status: str,
    resolution_note: str = "",
) -> str:
    """Build concise English status update text displayed in the UI."""
    msg = f"Update for ticket {ticket_id}. Your request status is now {status}."
    if resolution_note:
        msg += f" Maintenance note: {resolution_note}."
    return msg


def build_status_speech_text(
    language: str,
    ticket_id: str,
    status: str,
    resolution_note: str = "",
) -> str:
    """Build spoken status update text for Amazon Polly (English or natural Hinglish)."""
    if language != "hi":
        return build_status_reply_message(ticket_id, status, resolution_note)

    msg = f"Ticket {ticket_id} का update है। अब आपके request का status {status} है।"
    if resolution_note:
        msg += f" Maintenance note: {resolution_note}."
    return msg


def classify_with_rules(
    message: str,
    rekognition_labels: list[dict[str, Any]],
    student_name: str,
    ticket_id: str,
    category_override: str = "",
    location_override: str = "",
    priority_override: str = "",
) -> dict[str, str]:
    """Deterministic rule-based NLP fallback combining text keywords, visual labels, and overrides."""
    message_lower = message.lower()
    label_names = [str(lbl["name"]) for lbl in rekognition_labels]
    label_names_lower = [name.lower() for name in label_names]

    category = (
        category_override
        if category_override in ALLOWED_CATEGORIES
        else _score_categories(message_lower, label_names_lower)
    )
    location = location_override.strip()[:120] if location_override.strip() else extract_location(message)
    priority = (
        priority_override
        if priority_override in ALLOWED_PRIORITIES
        else _determine_priority(message_lower, category, label_names_lower)
    )
    issue_title = _build_issue_title(message, category, location, label_names)
    reply_message = build_reply_message(
        student_name,
        ticket_id,
        category,
        priority,
        location,
        label_names,
    )

    return {
        "category": category,
        "location": location,
        "priority": priority,
        "issue_title": issue_title,
        "reply_message": reply_message,
        "classifier_source": "rule-based",
    }


def classify_with_gemini(
    message: str,
    rekognition_labels: list[dict[str, Any]],
    student_name: str,
    ticket_id: str,
    api_key: str,
) -> dict[str, str] | None:
    """Optional Google Gemini classification; returns None on any error for safe fallback."""
    label_summary = ", ".join(f"{lbl['name']} ({lbl['confidence']}%)" for lbl in rekognition_labels) or "None"
    prompt = (
        "You are a Smart Campus Maintenance AI dispatcher. Analyze the student's report and "
        "Amazon Rekognition image labels, then output ONLY a valid JSON object with keys: "
        "category, location, priority, issue_title, reply_message.\n"
        f"Allowed category values: {', '.join(ALLOWED_CATEGORIES)}.\n"
        f"Allowed priority values: {', '.join(ALLOWED_PRIORITIES)}.\n"
        "Constraints: Write reply_message in clear English. No emojis in reply_message. "
        "Keep reply_message concise (2 sentences) addressing the student by name and quoting the ticket ID.\n"
        f"Student name: {student_name}\n"
        f"Ticket ID: {ticket_id}\n"
        f"Student message: {message or 'Image attachment only'}\n"
        f"Rekognition labels: {label_summary}\n"
    )

    body = json.dumps(
        {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        data=body,
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            raw_json = json.loads(resp.read().decode("utf-8"))
        text_out = raw_json["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text_out)
    except (urllib.error.URLError, KeyError, IndexError, ValueError, TimeoutError) as exc:
        logger.warning("Gemini classification failed, falling back to rule-based NLP: %s", exc)
        return None

    category = parsed.get("category")
    priority = parsed.get("priority")
    location = str(parsed.get("location") or "").strip()
    issue_title = str(parsed.get("issue_title") or "").strip()
    reply_message = str(parsed.get("reply_message") or "").strip()

    if category not in ALLOWED_CATEGORIES or priority not in ALLOWED_PRIORITIES:
        logger.warning("Gemini returned out-of-schema category/priority; falling back to rule-based NLP.")
        return None
    if not location or not issue_title or not reply_message:
        return None

    return {
        "category": category,
        "location": location[:120],
        "priority": priority,
        "issue_title": issue_title[:140],
        "reply_message": reply_message[:500],
        "classifier_source": "gemini",
    }


def _synthesize_polly_to_s3(
    polly_client: Any,
    s3_client: Any,
    bucket: str,
    audio_key: str,
    text: str,
    language: str,
) -> tuple[str, str]:
    voice_cfg = _voice_config_for_language(language)
    synth_kwargs: dict[str, Any] = {
        "Text": text,
        "OutputFormat": "mp3",
        "VoiceId": voice_cfg["voice_id"],
        "Engine": voice_cfg["engine"],
        "LanguageCode": voice_cfg["language_code"],
    }
    response = polly_client.synthesize_speech(**synth_kwargs)
    with closing(response["AudioStream"]) as stream:
        audio_bytes = stream.read()
    s3_client.put_object(
        Bucket=bucket,
        Key=audio_key,
        Body=audio_bytes,
        ContentType="audio/mpeg",
    )
    return _generate_presigned_get_url(s3_client, bucket, audio_key), voice_cfg["voice_id"]


def _signing_secret() -> bytes:
    passcode = os.environ.get("ADMIN_PASSCODE", "").strip()
    salt = os.environ.get("TICKETS_TABLE_NAME", "smart-campus-assistant")
    return hashlib.sha256(f"{passcode}:{salt}:admin-token-v1".encode("utf-8")).digest()


def _create_admin_token() -> tuple[str, str]:
    exp_ts = int(time.time()) + ADMIN_TOKEN_TTL_SECONDS
    payload = json.dumps({"role": "maintenance_admin", "exp": exp_ts}, separators=(",", ":")).encode("utf-8")
    payload_b64 = base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")
    sig = hmac.new(_signing_secret(), payload_b64.encode("ascii"), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode("ascii").rstrip("=")
    expires_iso = datetime.fromtimestamp(exp_ts, tz=timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    return f"{payload_b64}.{sig_b64}", expires_iso


def _verify_admin_token(token: str) -> bool:
    if "." not in token:
        return False
    payload_b64, sig_b64 = token.split(".", 1)
    expected_sig = hmac.new(_signing_secret(), payload_b64.encode("ascii"), hashlib.sha256).digest()
    expected_b64 = base64.urlsafe_b64encode(expected_sig).decode("ascii").rstrip("=")
    if not hmac.compare_digest(sig_b64, expected_b64):
        return False
    try:
        padded = payload_b64 + "=" * (-len(payload_b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except (ValueError, json.JSONDecodeError):
        return False
    return payload.get("role") == "maintenance_admin" and int(payload.get("exp", 0)) > int(time.time())


def _require_admin_auth(event: dict[str, Any]) -> dict[str, Any] | None:
    configured_passcode = os.environ.get("ADMIN_PASSCODE", "").strip()
    if not configured_passcode:
        return _json_response(503, {"error": "Admin authentication is not configured on the server."})

    headers = event.get("headers") or {}
    auth_header = ""
    for key, val in headers.items():
        if str(key).lower() == "authorization":
            auth_header = str(val or "").strip()
            break

    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if _verify_admin_token(token):
            return None

    return _json_response(401, {"error": "Unauthorized. Please sign in to the Maintenance Admin Portal."})


def _admin_login(event: dict[str, Any]) -> dict[str, Any]:
    configured_passcode = os.environ.get("ADMIN_PASSCODE", "").strip()
    if not configured_passcode:
        return _json_response(503, {"error": "Admin passcode is not configured on the server."})

    try:
        body = _parse_json_body(event)
    except (json.JSONDecodeError, ValueError) as exc:
        return _json_response(400, {"error": str(exc)})

    provided = str(body.get("passcode") or "").strip()
    if not provided or not hmac.compare_digest(provided, configured_passcode):
        return _json_response(401, {"error": "Invalid staff passcode."})

    token, expires_at = _create_admin_token()
    return _json_response(
        200,
        {
            "token": token,
            "expiresAt": expires_at,
            "role": "Maintenance Admin",
        },
    )


def _normalize_roll_no(raw: str) -> str:
    cleaned = re.sub(r"\s+", "", str(raw or "").strip().upper())
    if not cleaned:
        return ""
    if not VALID_ROLL_NO_PATTERN.match(cleaned):
        raise ValueError("Roll No. must be 2-24 alphanumeric characters or hyphens (e.g., 23CSE042).")
    return cleaned


def _presign_upload(event: dict[str, Any]) -> dict[str, Any]:
    try:
        body = _parse_json_body(event)
    except (json.JSONDecodeError, ValueError) as exc:
        return _json_response(400, {"error": str(exc)})

    raw_ct = str(body.get("contentType") or "image/jpeg").strip().lower()
    if raw_ct not in ALLOWED_IMAGE_TYPES:
        return _json_response(400, {"error": "Unsupported contentType. Use image/jpeg or image/png."})

    content_type, ext = ALLOWED_IMAGE_TYPES[raw_ct]
    purpose = str(body.get("purpose") or "issue").strip().lower()
    raw_ticket_id = re.sub(r"[^A-Za-z0-9-]", "", str(body.get("ticketId") or ""))

    if purpose == "resolution":
        auth_error = _require_admin_auth(event)
        if auth_error:
            return auth_error
        prefix = f"resolutions/{raw_ticket_id or 'ticket'}-{int(time.time())}-{secrets.token_hex(3)}"
    else:
        prefix = f"uploads/img-{int(time.time())}-{secrets.token_hex(4)}"

    image_key = f"{prefix}.{ext}"
    clients = _get_clients()
    s3_client = clients["s3"]
    bucket = os.environ["MEDIA_BUCKET_NAME"]

    upload_url = s3_client.generate_presigned_url(
        "put_object",
        Params={"Bucket": bucket, "Key": image_key, "ContentType": content_type},
        ExpiresIn=PRESIGNED_PUT_TTL_SECONDS,
    )
    preview_url = _generate_presigned_get_url(s3_client, bucket, image_key)

    return _json_response(
        200,
        {
            "uploadUrl": upload_url,
            "imageKey": image_key,
            "contentType": content_type,
            "previewUrl": preview_url,
        },
    )


def _analyze_uploaded_image(event: dict[str, Any]) -> dict[str, Any]:
    try:
        body = _parse_json_body(event)
        image_key = _validate_s3_image_key(str(body.get("imageKey") or ""))
    except (json.JSONDecodeError, ValueError) as exc:
        return _json_response(400, {"error": str(exc)})

    clients = _get_clients()
    bucket = os.environ["MEDIA_BUCKET_NAME"]
    rekognition_labels = _detect_labels_from_s3(clients["rekognition"], bucket, image_key)
    label_names_lower = [str(lbl["name"]).lower() for lbl in rekognition_labels]
    suggested_category = _score_categories("", label_names_lower) if label_names_lower else "Infrastructure"
    suggested_priority = _determine_priority("", suggested_category, label_names_lower)
    preview_url = _generate_presigned_get_url(clients["s3"], bucket, image_key)

    return _json_response(
        200,
        {
            "imageKey": image_key,
            "imageUrl": preview_url,
            "rekognitionLabels": rekognition_labels,
            "suggestedCategory": suggested_category,
            "suggestedPriority": suggested_priority,
        },
    )


def _create_ticket(event: dict[str, Any], default_channel: str = "Web Portal") -> dict[str, Any]:
    try:
        body = _parse_json_body(event)
    except (json.JSONDecodeError, ValueError) as exc:
        return _json_response(400, {"error": str(exc)})

    message = str(body.get("message") or body.get("text") or body.get("body") or "").strip()
    image_key_input = str(body.get("imageKey") or "").strip()
    image_base64 = str(body.get("imageBase64") or "").strip()
    student_name = (
        str(body.get("studentName") or body.get("senderName") or body.get("from") or "Campus Student")
        .strip()[:80]
        or "Campus Student"
    )
    channel = str(body.get("channel") or default_channel).strip()[:60] or default_channel
    contact_info = str(body.get("contactInfo") or "").strip()[:120]
    department = str(body.get("department") or "").strip()[:80]
    language = _resolve_language(str(body.get("language") or ""), message)

    try:
        roll_no = _normalize_roll_no(str(body.get("rollNo") or ""))
    except ValueError as exc:
        return _json_response(400, {"error": str(exc)})

    if default_channel == "Web Portal" and not roll_no:
        return _json_response(400, {"error": "Student Roll No. is required."})

    category_override = str(body.get("category") or "").strip()
    location_override = str(body.get("location") or "").strip()
    priority_override = str(body.get("priority") or "").strip()

    if category_override and category_override not in ALLOWED_CATEGORIES:
        return _json_response(400, {"error": f"Invalid category '{category_override}'."})
    if priority_override and priority_override not in ALLOWED_PRIORITIES:
        return _json_response(400, {"error": f"Invalid priority '{priority_override}'."})

    if not message and not image_key_input and not image_base64:
        return _json_response(400, {"error": "Provide a message or attach an image."})

    clients = _get_clients()
    bucket = os.environ["MEDIA_BUCKET_NAME"]
    table = clients["dynamodb_table"]
    s3_client = clients["s3"]
    rekognition_client = clients["rekognition"]
    polly_client = clients["polly"]

    ticket_id = _generate_ticket_id()
    now_iso = _utc_now_iso()

    image_key: str | None = None
    image_url: str | None = None
    rekognition_labels: list[dict[str, Any]] = []

    if image_key_input:
        try:
            image_key = _validate_s3_image_key(image_key_input)
        except ValueError as exc:
            return _json_response(400, {"error": str(exc)})
        image_url = _generate_presigned_get_url(s3_client, bucket, image_key)
        provided_labels = _normalize_labels(body.get("rekognitionLabels"))
        rekognition_labels = provided_labels if provided_labels else _detect_labels_from_s3(
            rekognition_client, bucket, image_key
        )
    elif image_base64:
        try:
            image_bytes, content_type, ext = _decode_image_base64(image_base64)
        except ValueError as exc:
            return _json_response(400, {"error": str(exc)})

        image_key = f"uploads/{ticket_id}.{ext}"
        s3_client.put_object(
            Bucket=bucket,
            Key=image_key,
            Body=image_bytes,
            ContentType=content_type,
        )
        image_url = _generate_presigned_get_url(s3_client, bucket, image_key)

        if content_type in ("image/jpeg", "image/png"):
            rekognition_labels = _detect_labels_from_s3(rekognition_client, bucket, image_key)
        else:
            logger.info("Skipping Rekognition for non-JPEG/PNG content type %s", content_type)

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    classification = None
    if gemini_key and not (category_override or location_override or priority_override):
        classification = classify_with_gemini(
            message, rekognition_labels, student_name, ticket_id, gemini_key
        )
    if classification is None:
        classification = classify_with_rules(
            message,
            rekognition_labels,
            student_name,
            ticket_id,
            category_override=category_override,
            location_override=location_override,
            priority_override=priority_override,
        )

    label_names = [str(lbl["name"]) for lbl in rekognition_labels]
    speech_text = build_speech_text(
        language,
        student_name,
        ticket_id,
        classification["category"],
        classification["priority"],
        classification["location"],
        label_names,
        english_override=classification["reply_message"],
    )

    audio_key = f"audio/{ticket_id}.mp3"
    audio_url, voice_id = _synthesize_polly_to_s3(
        polly_client,
        s3_client,
        bucket,
        audio_key,
        speech_text,
        language,
    )

    item: dict[str, Any] = {
        "ticketId": ticket_id,
        "issueTitle": classification["issue_title"],
        "rawMessage": message or "(Photo report submitted)",
        "rollNo": roll_no,
        "department": department,
        "studentName": student_name,
        "contactInfo": contact_info,
        "channel": channel,
        "language": language,
        "voiceId": voice_id,
        "category": classification["category"],
        "location": classification["location"],
        "priority": classification["priority"],
        "status": "Open",
        "rekognitionLabels": rekognition_labels,
        "imageKey": image_key,
        "imageUrl": image_url,
        "resolutionImageKey": None,
        "resolutionImageUrl": None,
        "audioKey": audio_key,
        "audioUrl": audio_url,
        "replyMessage": classification["reply_message"],
        "classifierSource": classification["classifier_source"],
        "assignedTo": "",
        "resolutionNote": "",
        "activityLog": [
            {
                "timestamp": now_iso,
                "status": "Open",
                "actor": f"{student_name} ({roll_no})" if roll_no else student_name,
                "note": f"Reported via {channel} ({'Hinglish' if language == 'hi' else 'English'} voice).",
            }
        ],
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }

    table.put_item(
        Item=item,
        ConditionExpression=Attr("ticketId").not_exists(),
    )

    return _json_response(201, item)


def _list_tickets(event: dict[str, Any]) -> dict[str, Any]:
    clients = _get_clients()
    table = clients["dynamodb_table"]
    s3_client = clients["s3"]
    bucket = os.environ["MEDIA_BUCKET_NAME"]

    query_params = event.get("queryStringParameters") or {}
    ticket_id_filter = (query_params.get("ticketId") or "").strip()

    if ticket_id_filter:
        resp = table.get_item(Key={"ticketId": ticket_id_filter})
        item = resp.get("Item")
        items = [_refresh_media_urls(item, s3_client, bucket)] if item else []
        return _json_response(200, {"tickets": items, "count": len(items)})

    raw_items: list[dict[str, Any]] = []
    scan_kwargs: dict[str, Any] = {}
    while True:
        resp = table.scan(**scan_kwargs)
        raw_items.extend(resp.get("Items", []))
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        scan_kwargs["ExclusiveStartKey"] = last_key

    status_filter = (query_params.get("status") or "").strip()
    category_filter = (query_params.get("category") or "").strip()
    priority_filter = (query_params.get("priority") or "").strip()
    roll_filter = re.sub(r"\s+", "", (query_params.get("rollNo") or "").strip().upper())

    refreshed_items: list[dict[str, Any]] = []
    for item in raw_items:
        if status_filter and item.get("status") != status_filter:
            continue
        if category_filter and item.get("category") != category_filter:
            continue
        if priority_filter and item.get("priority") != priority_filter:
            continue
        if roll_filter and str(item.get("rollNo") or "").strip().upper() != roll_filter:
            continue
        refreshed_items.append(_refresh_media_urls(item, s3_client, bucket))

    refreshed_items.sort(key=lambda row: row.get("createdAt", ""), reverse=True)
    return _json_response(200, {"tickets": refreshed_items, "count": len(refreshed_items)})


def _switch_ticket_voice(event: dict[str, Any]) -> dict[str, Any]:
    """Allow students to regenerate spoken Polly audio in Hinglish or English without admin access."""
    path_params = event.get("pathParameters") or {}
    ticket_id = str(path_params.get("ticketId") or "").strip()
    if not ticket_id:
        return _json_response(400, {"error": "ticketId path parameter is required."})

    try:
        body = _parse_json_body(event)
    except (json.JSONDecodeError, ValueError) as exc:
        return _json_response(400, {"error": str(exc)})

    target_lang = _resolve_language(str(body.get("voiceLanguage") or ""))
    if str(body.get("voiceLanguage") or "").strip().lower() not in ("en", "hi", "english", "hinglish", "hindi"):
        return _json_response(400, {"error": "Provide voiceLanguage: 'en' or 'hi'."})

    clients = _get_clients()
    table = clients["dynamodb_table"]
    s3_client = clients["s3"]
    polly_client = clients["polly"]
    bucket = os.environ["MEDIA_BUCKET_NAME"]

    existing_item = table.get_item(Key={"ticketId": ticket_id}).get("Item")
    if not existing_item:
        return _json_response(404, {"error": f"Ticket '{ticket_id}' not found."})

    status = existing_item.get("status", "Open")
    note = existing_item.get("resolutionNote", "")
    if status == "Open":
        label_names = [str(lbl["name"]) for lbl in existing_item.get("rekognitionLabels", []) if isinstance(lbl, dict)]
        reply_text = build_reply_message(
            existing_item.get("studentName", "Campus Student"),
            ticket_id,
            existing_item.get("category", "Infrastructure"),
            existing_item.get("priority", "Medium"),
            existing_item.get("location", "Main Campus (Unspecified)"),
            label_names,
        )
        speech_text = build_speech_text(
            target_lang,
            existing_item.get("studentName", "Campus Student"),
            ticket_id,
            existing_item.get("category", "Infrastructure"),
            existing_item.get("priority", "Medium"),
            existing_item.get("location", "Main Campus (Unspecified)"),
            label_names,
        )
    else:
        reply_text = build_status_reply_message(ticket_id, status, note)
        speech_text = build_status_speech_text(target_lang, ticket_id, status, note)

    audio_key = f"audio/{ticket_id}.mp3"
    _, voice_id = _synthesize_polly_to_s3(polly_client, s3_client, bucket, audio_key, speech_text, target_lang)

    now_iso = _utc_now_iso()
    resp = table.update_item(
        Key={"ticketId": ticket_id},
        UpdateExpression="SET replyMessage = :replyMessage, #lang = :language, voiceId = :voiceId, updatedAt = :updatedAt",
        ExpressionAttributeNames={"#lang": "language"},
        ExpressionAttributeValues={
            ":replyMessage": reply_text,
            ":language": target_lang,
            ":voiceId": voice_id,
            ":updatedAt": now_iso,
        },
        ConditionExpression=Attr("ticketId").exists(),
        ReturnValues="ALL_NEW",
    )
    updated = _refresh_media_urls(resp["Attributes"], s3_client, bucket)
    return _json_response(200, updated)


def _update_ticket(event: dict[str, Any]) -> dict[str, Any]:
    auth_error = _require_admin_auth(event)
    if auth_error:
        return auth_error

    path_params = event.get("pathParameters") or {}
    ticket_id = str(path_params.get("ticketId") or "").strip()
    if not ticket_id:
        return _json_response(400, {"error": "ticketId path parameter is required."})

    try:
        body = _parse_json_body(event)
    except (json.JSONDecodeError, ValueError) as exc:
        return _json_response(400, {"error": str(exc)})

    update_clauses: list[str] = []
    attr_names: dict[str, str] = {}
    attr_values: dict[str, Any] = {}
    new_status: str | None = None
    resolution_note_val: str | None = None
    assigned_to_val: str | None = None
    requested_voice_lang = str(body.get("voiceLanguage") or "").strip().lower()

    if requested_voice_lang and requested_voice_lang not in ALLOWED_LANGUAGES:
        return _json_response(400, {"error": "Invalid voiceLanguage. Use 'en' or 'hi'."})

    if "status" in body and body["status"] is not None:
        new_status = str(body["status"]).strip()
        if new_status not in ALLOWED_STATUSES:
            return _json_response(
                400,
                {"error": f"Invalid status '{new_status}'. Allowed: {', '.join(ALLOWED_STATUSES)}."},
            )
        update_clauses.append("#st = :status")
        attr_names["#st"] = "status"
        attr_values[":status"] = new_status

    if "assignedTo" in body and body["assignedTo"] is not None:
        assigned_to_val = str(body["assignedTo"]).strip()[:100]
        update_clauses.append("assignedTo = :assignedTo")
        attr_values[":assignedTo"] = assigned_to_val

    if "resolutionNote" in body and body["resolutionNote"] is not None:
        resolution_note_val = str(body["resolutionNote"]).strip()[:500]
        update_clauses.append("resolutionNote = :resolutionNote")
        attr_values[":resolutionNote"] = resolution_note_val

    if "resolutionImageKey" in body and body["resolutionImageKey"]:
        try:
            res_key = _validate_s3_image_key(str(body["resolutionImageKey"]))
        except ValueError as exc:
            return _json_response(400, {"error": str(exc)})
        update_clauses.append("resolutionImageKey = :resolutionImageKey")
        attr_values[":resolutionImageKey"] = res_key

    if not update_clauses and not requested_voice_lang:
        return _json_response(
            400,
            {"error": "Provide at least one field to update: status, assignedTo, resolutionNote, resolutionImageKey, or voiceLanguage."},
        )

    now_iso = _utc_now_iso()
    clients = _get_clients()
    table = clients["dynamodb_table"]
    s3_client = clients["s3"]
    polly_client = clients["polly"]
    bucket = os.environ["MEDIA_BUCKET_NAME"]

    existing_item: dict[str, Any] | None = None
    if new_status or requested_voice_lang:
        existing_item = table.get_item(Key={"ticketId": ticket_id}).get("Item")
        if not existing_item:
            return _json_response(404, {"error": f"Ticket '{ticket_id}' not found."})

        target_lang = requested_voice_lang or existing_item.get("language") or "en"
        effective_status = new_status or existing_item.get("status", "Open")
        effective_note = (
            resolution_note_val if resolution_note_val is not None else existing_item.get("resolutionNote", "")
        )

        if effective_status == "Open" and not new_status:
            label_names = [str(lbl["name"]) for lbl in existing_item.get("rekognitionLabels", []) if isinstance(lbl, dict)]
            reply_text = build_reply_message(
                existing_item.get("studentName", "Campus Student"),
                ticket_id,
                existing_item.get("category", "Infrastructure"),
                existing_item.get("priority", "Medium"),
                existing_item.get("location", "Main Campus (Unspecified)"),
                label_names,
            )
            speech_text = build_speech_text(
                target_lang,
                existing_item.get("studentName", "Campus Student"),
                ticket_id,
                existing_item.get("category", "Infrastructure"),
                existing_item.get("priority", "Medium"),
                existing_item.get("location", "Main Campus (Unspecified)"),
                label_names,
            )
        else:
            reply_text = build_status_reply_message(ticket_id, effective_status, effective_note)
            speech_text = build_status_speech_text(target_lang, ticket_id, effective_status, effective_note)

        audio_key = f"audio/{ticket_id}.mp3"
        _, voice_id = _synthesize_polly_to_s3(
            polly_client, s3_client, bucket, audio_key, speech_text, target_lang
        )
        update_clauses.append("replyMessage = :replyMessage")
        update_clauses.append("#lang = :language")
        update_clauses.append("voiceId = :voiceId")
        attr_names["#lang"] = "language"
        attr_values[":replyMessage"] = reply_text
        attr_values[":language"] = target_lang
        attr_values[":voiceId"] = voice_id

    log_parts = []
    if new_status:
        log_parts.append(f"Status changed to {new_status}")
    if assigned_to_val:
        log_parts.append(f"Assigned to {assigned_to_val}")
    if resolution_note_val:
        log_parts.append(resolution_note_val)
    if ":resolutionImageKey" in attr_values:
        log_parts.append("Uploaded resolution proof photo")
    if requested_voice_lang and not new_status and not assigned_to_val and not resolution_note_val:
        log_parts.append(f"Regenerated audio reply in {'Hinglish' if requested_voice_lang == 'hi' else 'English'}")

    update_clauses.append("updatedAt = :updatedAt")
    attr_values[":updatedAt"] = now_iso
    update_clauses.append("activityLog = list_append(if_not_exists(activityLog, :emptyLog), :newLogEntry)")
    attr_values[":emptyLog"] = []
    attr_values[":newLogEntry"] = [
        {
            "timestamp": now_iso,
            "status": new_status or (existing_item.get("status") if existing_item else "Updated"),
            "actor": assigned_to_val or "Maintenance Team",
            "note": "; ".join(log_parts) or "Ticket updated",
        }
    ]

    update_kwargs: dict[str, Any] = {
        "Key": {"ticketId": ticket_id},
        "UpdateExpression": "SET " + ", ".join(update_clauses),
        "ExpressionAttributeValues": attr_values,
        "ConditionExpression": Attr("ticketId").exists(),
        "ReturnValues": "ALL_NEW",
    }
    if attr_names:
        update_kwargs["ExpressionAttributeNames"] = attr_names

    try:
        resp = table.update_item(**update_kwargs)
    except table.meta.client.exceptions.ConditionalCheckFailedException:
        return _json_response(404, {"error": f"Ticket '{ticket_id}' not found."})

    updated = _refresh_media_urls(resp["Attributes"], s3_client, bucket)
    return _json_response(200, updated)


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """API Gateway Lambda proxy entry point for /tickets, /uploads, and /webhook endpoints."""
    method = str(event.get("httpMethod") or "").upper()
    resource = str(event.get("resource") or event.get("path") or "")

    if method == "OPTIONS":
        return _json_response(200, {})

    try:
        if method == "POST" and resource.endswith("/admin/login"):
            return _admin_login(event)
        if method == "POST" and resource.endswith("/uploads/presign"):
            return _presign_upload(event)
        if method == "POST" and resource.endswith("/uploads/analyze"):
            return _analyze_uploaded_image(event)
        if method == "POST" and resource.endswith("/webhook"):
            return _create_ticket(event, default_channel="WhatsApp Webhook")
        if method == "POST" and resource.endswith("/tickets"):
            return _create_ticket(event, default_channel="Web Portal")
        if method == "GET" and resource.endswith("/tickets"):
            return _list_tickets(event)
        if method == "POST" and resource.endswith("/voice") and "/tickets/" in resource:
            return _switch_ticket_voice(event)
        if method == "PATCH" and "/tickets/" in resource:
            return _update_ticket(event)
        return _json_response(404, {"error": f"Unsupported route: {method} {resource}"})
    except ClientError as exc:
        logger.exception("AWS SDK error handling %s %s", method, resource)
        return _json_response(500, {"error": "AWS service error", "detail": str(exc)})
    except Exception as exc:
        logger.exception("Unhandled error handling %s %s", method, resource)
        return _json_response(500, {"error": "Internal server error", "detail": str(exc)})
