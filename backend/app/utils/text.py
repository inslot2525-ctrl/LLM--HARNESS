def clean_variants(raw: object, limit: int, max_chars: int = 4000) -> list[str]:
    """Normalise a model-supplied list of prompts: strings only, trimmed, de-duplicated, capped."""
    if not isinstance(raw, list):
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in raw:
        if isinstance(item, dict):  # tolerate [{"prompt": "..."}] style replies
            item = next((v for v in item.values() if isinstance(v, str)), None)
        if not isinstance(item, str):
            continue
        text = item.strip()[:max_chars]
        key = " ".join(text.lower().split())
        if text and key not in seen:
            seen.add(key)
            cleaned.append(text)
        if len(cleaned) >= limit:
            break
    return cleaned
