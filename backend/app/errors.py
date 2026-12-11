"""Error types shared by the services; app.main maps them to HTTP responses."""


class LLMError(RuntimeError):
    """A model call failed in a way the API client should see (HTTP 503 by default)."""

    status_code = 503


class ProviderPolicyError(LLMError):
    """The model provider declined the request on policy grounds (common for red-team prompts)."""


class ModelOutputError(LLMError):
    """The model replied, but not in the structure that was requested (HTTP 502)."""

    status_code = 502
