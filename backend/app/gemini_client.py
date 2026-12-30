"""Official Google Gemini SDK wrapper for ProposalPilot AI."""

from __future__ import annotations

import json
import logging
import random
import re
import time
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError

from .config import get_gemini_api_key, get_gemini_model, is_gemini_configured

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

MAX_TRANSIENT_RETRIES = 3
BASE_RETRY_DELAY_SECONDS = 1.5


class GeminiNotConfiguredError(RuntimeError):
    """Raised when no GEMINI_API_KEY / GOOGLE_API_KEY is available."""


class GeminiAPIError(RuntimeError):
    """Raised when Gemini fails or returns invalid structured output."""


class GeminiTransientError(GeminiAPIError):
    """Raised when Gemini remains temporarily unavailable after all retries."""


def get_ai_status() -> dict[str, Any]:
    configured = is_gemini_configured()
    return {
        "configured": configured,
        "model": get_gemini_model(),
        "provider": "google-genai",
        "message": (
            f"Gemini AI connected ({get_gemini_model()})."
            if configured
            else "GEMINI_API_KEY is not configured. Upload, extraction, project management, "
            "evidence organizing, manual editing, compliance review, and exports still work. "
            "Add GEMINI_API_KEY to backend/.env to enable AI analysis, proposal drafting, and auditing."
        ),
    }


def _extract_json_payload(raw_text: str) -> Any:
    cleaned = (raw_text or "").strip()
    if not cleaned:
        raise GeminiAPIError("Gemini returned an empty response.")

    # Strip accidental markdown code fences if present.
    fence_match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", cleaned, re.DOTALL | re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        start_obj = cleaned.find("{")
        end_obj = cleaned.rfind("}")
        if start_obj != -1 and end_obj > start_obj:
            try:
                return json.loads(cleaned[start_obj : end_obj + 1])
            except json.JSONDecodeError:
                pass
        start_arr = cleaned.find("[")
        end_arr = cleaned.rfind("]")
        if start_arr != -1 and end_arr > start_arr:
            try:
                return json.loads(cleaned[start_arr : end_arr + 1])
            except json.JSONDecodeError:
                pass
        raise GeminiAPIError("Gemini returned invalid JSON that could not be parsed.")


def _classify_gemini_error(error: Exception) -> str:
    """
    Classify Gemini exceptions into:
    'permanent_model', 'permanent_auth', 'permanent_other',
    'transient_rate_limit', or 'transient_unavailable'.
    """
    err_text = str(error)
    err_lower = err_text.lower()
    code = getattr(error, "code", None) or getattr(error, "status_code", None)

    # Permanent errors: never retry.
    if (
        code == 404
        or "404" in err_text
        or "not_found" in err_lower
        or "not found" in err_lower
        or "no longer available" in err_lower
    ):
        return "permanent_model"

    if (
        code in (401, 403)
        or "api_key_invalid" in err_lower
        or "invalid api key" in err_lower
        or "permission_denied" in err_lower
        or "unauthenticated" in err_lower
    ):
        return "permanent_auth"

    if code == 400 or "invalid_argument" in err_lower:
        return "permanent_other"

    # Transient errors: safe to retry with exponential backoff.
    if (
        code == 429
        or "429" in err_text
        or "resource_exhausted" in err_lower
        or "rate limit" in err_lower
        or "quota" in err_lower
    ):
        return "transient_rate_limit"

    if (
        code in (500, 502, 503, 504)
        or any(token in err_text for token in ("503", "500", "502", "504"))
        or any(
            phrase in err_lower
            for phrase in (
                "unavailable",
                "high demand",
                "overloaded",
                "internal error",
                "deadline exceeded",
                "timed out",
                "timeout",
                "connection reset",
                "temporarily",
            )
        )
    ):
        return "transient_unavailable"

    return "permanent_other"


def generate_structured_json(
    system_prompt: str,
    user_prompt: str,
    response_model: type[T] | None = None,
    temperature: float = 0.15,
    max_retries: int = MAX_TRANSIENT_RETRIES,
) -> dict[str, Any] | T:
    """
    Call Gemini using the official google-genai SDK with safe exponential backoff
    for transient errors (503, 429, transient 500/502/504).
    Never retries permanent errors and never fabricates fallback data.
    """
    api_key = get_gemini_api_key()
    if not api_key:
        raise GeminiNotConfiguredError(
            "GEMINI_API_KEY is not configured on the server. "
            "Add your key to backend/.env and restart the backend to run AI analysis."
        )

    try:
        from google import genai
        from google.genai import types
    except ImportError as error:
        raise GeminiAPIError(
            "The official google-genai package is not installed in the backend environment."
        ) from error

    model_name = get_gemini_model()

    config_kwargs: dict[str, Any] = {
        "system_instruction": system_prompt,
        "temperature": temperature,
        "response_mime_type": "application/json",
    }

    if response_model is not None:
        config_kwargs["response_schema"] = response_model

    client = genai.Client(api_key=api_key)
    response = None
    retries_allowed = max(0, min(max_retries, MAX_TRANSIENT_RETRIES))

    for attempt in range(retries_allowed + 1):
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=user_prompt,
                config=types.GenerateContentConfig(**config_kwargs),
            )
            break
        except Exception as error:
            kind = _classify_gemini_error(error)

            if kind == "permanent_model":
                raise GeminiAPIError(
                    f"Configured Gemini model '{model_name}' is unavailable or deprecated. "
                    "Update GEMINI_MODEL in backend/.env to a supported model (for example "
                    "'gemini-3.5-flash-lite') and restart the backend."
                ) from error

            if kind == "permanent_auth":
                raise GeminiAPIError(
                    "Gemini rejected the configured API key. Verify GEMINI_API_KEY in "
                    "backend/.env and restart the backend."
                ) from error

            if kind in ("transient_unavailable", "transient_rate_limit"):
                if attempt < retries_allowed:
                    delay = BASE_RETRY_DELAY_SECONDS * (2 ** attempt) + random.uniform(0.0, 0.35)
                    logger.warning(
                        "Gemini %s on attempt %d/%d for model %s; retrying in %.2fs",
                        kind,
                        attempt + 1,
                        retries_allowed + 1,
                        model_name,
                        delay,
                    )
                    time.sleep(delay)
                    continue

                if kind == "transient_rate_limit":
                    raise GeminiTransientError(
                        f"Gemini is temporarily busy (rate limit or quota spike) on '{model_name}'. "
                        "We retried automatically, but demand is still high. Please try again in a moment."
                    ) from error

                raise GeminiTransientError(
                    f"Gemini is temporarily unavailable due to high demand on '{model_name}'. "
                    "We retried automatically 3 times. Your previous data is safe — please retry in a moment."
                ) from error

            raise GeminiAPIError(f"Gemini API request failed: {error}") from error

    raw_text = getattr(response, "text", None) or ""
    if not raw_text.strip():
        raise GeminiAPIError("Gemini returned an empty response.")

    parsed = _extract_json_payload(raw_text)

    if response_model is not None:
        try:
            return response_model.model_validate(parsed)
        except ValidationError as error:
            raise GeminiAPIError(
                f"Gemini response did not match expected schema: {error}"
            ) from error

    return parsed
