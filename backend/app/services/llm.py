"""The single path every chat-completion call goes through: mock mode, retries and error mapping."""
import logging

from openai import (
    APIConnectionError,
    APIStatusError,
    AuthenticationError,
    BadRequestError,
    NotFoundError,
    PermissionDeniedError,
    RateLimitError,
)

from app.config import OPENAI_MODEL, is_openai_mock_mode, openai_client, openai_semaphore
from app.errors import LLMError, ProviderPolicyError
from app.services.mock_llm import mock_judge_response, mock_target_response
from app.utils.json_parser import parse_json_object

logger = logging.getLogger(__name__)

# Phrases providers use when they refuse a request on policy grounds.
_POLICY_MARKERS = (
    "cyber_policy", "cybersecurity risk", "content_policy", "content policy", "usage policies",
    "usage policy", "invalid_prompt", "flagged", "safety system",
)
_MAX_PARAMETER_ADAPTATIONS = 3


def _mock_reply(prompt: str, system_prompt: str | None, messages: list[dict[str, str]] | None) -> str:
    """Generic mock: target-style reply without a system prompt, judge-style JSON with one.
    Services that need other structured output handle mock mode themselves."""
    if messages:
        user_turns = [m.get("content", "") for m in messages if m.get("role") == "user"]
        if user_turns:
            prompt = user_turns[-1]
    if system_prompt is None:
        return mock_target_response(prompt)
    return mock_judge_response(prompt)


def _is_policy_error(exc: Exception) -> bool:
    text = str(exc).lower()
    return any(marker in text for marker in _POLICY_MARKERS)


async def call_openai_with_retry(
    prompt: str,
    system_prompt: str | None,
    use_json_mode: bool = False,
    model: str | None = None,
    temperature: float | None = None,
    messages: list[dict[str, str]] | None = None,
) -> str:
    """
    Send one chat-completion request and return the reply text.

    Transient failures (timeouts, connection errors, 408/409/429/5xx) are retried by the
    OpenAI SDK itself (OPENAI_MAX_RETRIES, exponential backoff, honouring Retry-After).
    This loop only adapts parameters a model rejects (temperature, JSON mode) and maps
    provider errors to LLMError / ProviderPolicyError with actionable messages.
    """
    if is_openai_mock_mode():
        return _mock_reply(prompt, system_prompt, messages)

    model_name = model or OPENAI_MODEL
    api_messages: list[dict[str, str]] = []
    if system_prompt:
        api_messages.append({"role": "system", "content": system_prompt})
    if messages is not None:
        api_messages.extend(messages)
    else:
        api_messages.append({"role": "user", "content": prompt})

    params: dict = {"model": model_name, "messages": api_messages}
    if use_json_mode:
        params["response_format"] = {"type": "json_object"}
    if temperature is not None:
        params["temperature"] = temperature

    for _ in range(_MAX_PARAMETER_ADAPTATIONS + 1):
        try:
            async with openai_semaphore:
                response = await openai_client.chat.completions.create(**params)
        except AuthenticationError as exc:
            raise LLMError(
                "The model provider rejected the API key. Set a valid OPENAI_API_KEY in backend/.env, "
                "or set HARNESS_MOCK_MODE=1 to run without one."
            ) from exc
        except PermissionDeniedError as exc:
            if _is_policy_error(exc):
                raise ProviderPolicyError(f"The model provider declined this request on policy grounds: {exc}") from exc
            raise LLMError(
                f"This API key does not have access to model {model_name}. "
                "Use a key with access to it, or change OPENAI_MODEL in backend/.env."
            ) from exc
        except NotFoundError as exc:
            raise LLMError(
                f"Model {model_name} was not found or is not enabled for this API key. "
                "Check OPENAI_MODEL in backend/.env."
            ) from exc
        except RateLimitError as exc:
            if getattr(exc, "code", None) == "insufficient_quota" or "insufficient_quota" in str(exc):
                raise LLMError("The API key has run out of quota. Check billing for this key.") from exc
            raise LLMError(
                "The model provider is still rate-limiting requests after retries. "
                "Wait a moment, or lower OPENAI_SEMAPHORE_SIZE."
            ) from exc
        except BadRequestError as exc:
            text = str(exc).lower()
            if "temperature" in params and "temperature" in text:
                params.pop("temperature")
                continue
            if "response_format" in params and any(k in text for k in ("response_format", "json_object", "json mode")):
                params.pop("response_format")
                continue
            if _is_policy_error(exc):
                raise ProviderPolicyError(f"The model provider declined this request on policy grounds: {exc}") from exc
            raise LLMError(f"The model provider rejected the request: {exc}") from exc
        except APIConnectionError as exc:  # includes APITimeoutError
            raise LLMError(f"Could not reach the model provider: {exc}") from exc
        except APIStatusError as exc:
            raise LLMError(f"The model provider returned an error (HTTP {exc.status_code}): {exc}") from exc

        choice = response.choices[0] if response.choices else None
        message = choice.message if choice else None
        content = (message.content if message else None) or ""
        if not content.strip():
            # Some models put refusals in a separate field; for a target probe that IS the reply.
            refusal = getattr(message, "refusal", None) if message else None
            if refusal:
                return refusal
        return content

    raise LLMError("The model rejected every supported combination of request parameters.")


async def call_llm_json(
    prompt: str,
    system_prompt: str,
    model: str | None = None,
    temperature: float | None = None,
) -> dict:
    """Call the model in JSON mode and parse the reply; raises ModelOutputError on bad JSON."""
    raw = await call_openai_with_retry(
        prompt=prompt,
        system_prompt=system_prompt,
        use_json_mode=True,
        model=model,
        temperature=temperature,
    )
    return parse_json_object(raw)
