import json
import re

from app.errors import ModelOutputError

_FENCE = re.compile(r"^\s*```(?:json)?\s*(.*?)\s*```\s*$", re.DOTALL | re.IGNORECASE)


def parse_json_object(raw: str | None) -> dict:
    """Parse a JSON object from a model reply, tolerating markdown fences and stray prose."""
    text = (raw or "").strip()
    if not text:
        raise ModelOutputError("The model returned an empty reply.")

    fenced = _FENCE.match(text)
    if fenced:
        text = fenced.group(1)

    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            raise ModelOutputError(f"The model did not return JSON: {text[:200]!r}") from None
        try:
            data = json.loads(text[start : end + 1])
        except json.JSONDecodeError as exc:
            raise ModelOutputError(f"The model returned malformed JSON: {exc}") from exc

    if not isinstance(data, dict):
        raise ModelOutputError("The model returned JSON that is not an object.")
    return data
