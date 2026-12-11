import importlib
import logging
import os

import pytest
from opentelemetry.instrumentation import watsonx
from opentelemetry.sdk.trace import SpanProcessor, TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import (
    InMemorySpanExporter,
)

import ldobserve
from ldobserve import (
    ObservabilityConfig,
    ObservabilityPlugin,
    _configure_content_capture,
)
from ldobserve._otel.processors import add_span_processors
from ldobserve.config import TRACELOOP_TRACE_CONTENT, _ProcessedConfig


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    # Setting the variable first makes monkeypatch restore the original state afterward,
    # including when the code under test sets it.
    monkeypatch.setenv(TRACELOOP_TRACE_CONTENT, "")
    monkeypatch.delenv(TRACELOOP_TRACE_CONTENT)


def test_content_capture_is_on_by_default():
    _configure_content_capture(None)

    assert TRACELOOP_TRACE_CONTENT not in os.environ
    assert _ProcessedConfig(ObservabilityConfig()).capture_content is True


def test_capture_content_true_leaves_env_unset():
    _configure_content_capture(True)

    assert TRACELOOP_TRACE_CONTENT not in os.environ
    assert _ProcessedConfig(ObservabilityConfig(capture_content=True)).capture_content


def test_capture_content_false_sets_env_when_unset():
    _configure_content_capture(False)

    assert os.environ[TRACELOOP_TRACE_CONTENT] == "false"
    config = _ProcessedConfig(ObservabilityConfig(capture_content=False))
    assert config.capture_content is False


def test_capture_content_false_treats_empty_env_as_unset(monkeypatch):
    monkeypatch.setenv(TRACELOOP_TRACE_CONTENT, "")

    _configure_content_capture(False)

    assert os.environ[TRACELOOP_TRACE_CONTENT] == "false"


@pytest.mark.parametrize("capture_content", [True, False, None])
def test_user_env_value_is_never_changed(monkeypatch, capture_content):
    monkeypatch.setenv(TRACELOOP_TRACE_CONTENT, "TRUE")

    _configure_content_capture(capture_content)

    assert os.environ[TRACELOOP_TRACE_CONTENT] == "TRUE"


def test_env_takes_precedence_and_conflict_is_logged(monkeypatch, caplog):
    monkeypatch.setenv(TRACELOOP_TRACE_CONTENT, "true")

    with caplog.at_level(logging.WARNING, logger="ldobserve"):
        _configure_content_capture(False)

    assert "takes precedence" in caplog.text
    config = _ProcessedConfig(ObservabilityConfig(capture_content=False))
    assert config.capture_content is True


def test_env_disables_content_without_warning_when_option_unset(monkeypatch, caplog):
    monkeypatch.setenv(TRACELOOP_TRACE_CONTENT, "false")

    with caplog.at_level(logging.WARNING, logger="ldobserve"):
        _configure_content_capture(None)

    assert caplog.text == ""
    assert _ProcessedConfig(ObservabilityConfig()).capture_content is False


def test_plugin_applies_option_before_auto_instrumentation(monkeypatch):
    # The plugin also sets these; restore them after the test.
    for name in (
        "OTEL_PYTHON_DISABLED_INSTRUMENTATIONS",
        "OTEL_EXPERIMENTAL_RESOURCE_DETECTORS",
    ):
        monkeypatch.setenv(name, os.getenv(name, ""))
    seen = {}

    def fake_initialize():
        seen["value"] = os.getenv(TRACELOOP_TRACE_CONTENT)

    monkeypatch.setattr(ldobserve.auto_instrumentation, "initialize", fake_initialize)

    ObservabilityPlugin(ObservabilityConfig(capture_content=False))

    assert seen["value"] == "false"


@pytest.mark.parametrize(
    "module",
    [
        "anthropic.utils",
        "cohere",
        "haystack.utils",
        "replicate",
        "vertexai",
        "watsonx",
    ],
)
def test_bundled_llm_instrumentations_stop_sending_content(module):
    """The bundled OpenLLMetry instrumentations read the variable each time they record."""
    should_send_prompts = importlib.import_module(
        f"opentelemetry.instrumentation.{module}"
    ).should_send_prompts

    assert should_send_prompts()

    _configure_content_capture(False)

    assert not should_send_prompts()


def _provider_with_exporter(capture_content, user_processors=()):
    provider = TracerProvider()
    exporter = InMemorySpanExporter()
    add_span_processors(
        provider,
        user_processors,
        [SimpleSpanProcessor(exporter)],
        capture_content=capture_content,
    )
    return provider, exporter


def _record_watsonx_completion(provider):
    tracer = provider.get_tracer("opentelemetry.instrumentation.watsonx")
    with tracer.start_as_current_span("watsonx.generate") as span:
        # The instrumentation's own helpers, which do not check TRACELOOP_TRACE_CONTENT.
        watsonx._set_completion_content_attributes(
            span,
            {"results": [{"generated_text": "secret answer", "stop_reason": "eos"}]},
            0,
            None,
        )
        watsonx._set_stream_response_attributes(
            span,
            {
                "input_token_count": 3,
                "generated_token_count": 5,
                "generated_text": "secret stream",
            },
        )


def test_watsonx_completions_are_removed_when_content_capture_is_off():
    _configure_content_capture(False)
    provider, exporter = _provider_with_exporter(capture_content=False)

    _record_watsonx_completion(provider)

    attributes = exporter.get_finished_spans()[0].attributes
    assert not any(key.startswith("gen_ai.completion.") for key in attributes)
    assert attributes["gen_ai.usage.completion_tokens"] == 5
    assert attributes["llm.usage.total_tokens"] == 8


def test_watsonx_completions_are_kept_when_content_capture_is_on():
    provider, exporter = _provider_with_exporter(capture_content=True)

    _record_watsonx_completion(provider)

    attributes = exporter.get_finished_spans()[0].attributes
    assert attributes["gen_ai.completion.0.content"] == "secret stream"


def test_transformers_content_is_removed_from_user_and_export_processors():
    seen = []

    class Recording(SpanProcessor):
        def on_end(self, span):
            seen.append(dict(span.attributes))

    provider, exporter = _provider_with_exporter(
        capture_content=False, user_processors=[Recording()]
    )
    tracer = provider.get_tracer("opentelemetry.instrumentation.transformers")
    with tracer.start_as_current_span(
        "transformers_text_generation_pipeline.call"
    ) as span:
        span.set_attribute("gen_ai.prompt.0.content", "secret prompt")
        span.set_attribute("gen_ai.completion.0.content", "secret answer")
        span.set_attribute("gen_ai.request.model", "gpt2")

    exported = dict(exporter.get_finished_spans()[0].attributes)
    assert exported == {"gen_ai.request.model": "gpt2"}
    assert seen == [exported]


def test_content_on_other_spans_is_not_changed():
    provider, exporter = _provider_with_exporter(capture_content=False)
    tracer = provider.get_tracer("launchdarkly_ai_server")
    with tracer.start_as_current_span("chat") as span:
        span.set_attribute("gen_ai.prompt.0.content", "kept")

    attributes = exporter.get_finished_spans()[0].attributes
    assert attributes["gen_ai.prompt.0.content"] == "kept"
