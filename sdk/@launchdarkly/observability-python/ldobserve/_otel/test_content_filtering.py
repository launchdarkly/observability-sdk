"""Content filtering for instrumentations that ignore TRACELOOP_TRACE_CONTENT.

Each test instruments a real bundled instrumentation against a test tracer provider, so its
spans carry the instrumentation's own scope name, and then drives the instrumentation's own
wrappers with fake library calls.
"""

import importlib
import sys
import types
from types import SimpleNamespace

import pytest
from opentelemetry.sdk.trace import SpanLimits, SpanProcessor, TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import (
    InMemorySpanExporter,
)

from ldobserve._otel.processors import UNGATED_CONTENT_SCOPES, add_span_processors
from ldobserve.config import TRACELOOP_TRACE_CONTENT

_INSTRUMENTORS = {
    "opentelemetry.instrumentation.haystack": "HaystackInstrumentor",
    "opentelemetry.instrumentation.openai.v0": "OpenAIV0Instrumentor",
    "opentelemetry.instrumentation.openai.v1": "OpenAIV1Instrumentor",
    "opentelemetry.instrumentation.transformers": "TransformersInstrumentor",
    "opentelemetry.instrumentation.vertexai": "VertexAIInstrumentor",
    "opentelemetry.instrumentation.watsonx": "WatsonxInstrumentor",
}


class _FakeTextGenerationPipeline:
    _forward_params: dict = {}
    model = SimpleNamespace(
        config=SimpleNamespace(name_or_path="gpt2", model_type="gpt2")
    )


@pytest.fixture(autouse=True)
def content_tracing_off(monkeypatch):
    monkeypatch.setenv(TRACELOOP_TRACE_CONTENT, "false")


@pytest.fixture(autouse=True)
def fake_transformers(monkeypatch):
    # transformers is not installed for tests. The instrumentation only needs the
    # TextGenerationPipeline class from it.
    module = types.ModuleType("transformers")
    module.TextGenerationPipeline = _FakeTextGenerationPipeline  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "transformers", module)
    yield
    for name in list(sys.modules):
        if name.startswith("opentelemetry.instrumentation.transformers"):
            del sys.modules[name]


class _Recording(SpanProcessor):
    def __init__(self):
        self.attributes: list[dict] = []

    def on_end(self, span):
        self.attributes.append(dict(span.attributes))


def _instrument(scope, provider, monkeypatch):
    """Instrument with the instrumentor for scope, returning its wrappers by method name."""
    module = importlib.import_module(scope)
    wrappers = {}

    def record(target_module, name, wrapper):
        wrappers.setdefault(name, wrapper)

    monkeypatch.setattr(module, "wrap_function_wrapper", record)
    getattr(module, _INSTRUMENTORS[scope])()._instrument(tracer_provider=provider)
    return wrappers


def _drive_haystack(wrappers):
    wrappers["OpenAIGenerator.run"](
        lambda *args, **kwargs: ["secret answer"],
        None,
        (),
        {"prompt": "secret prompt", "generation_kwargs": {"model": "gpt-4o"}},
    )


def _drive_openai_assistants(wrappers):
    wrappers["Assistants.create"](
        lambda *args, **kwargs: SimpleNamespace(id="asst_1"),
        None,
        (),
        {"model": "gpt-4o", "instructions": "secret assistant instructions"},
    )
    wrappers["Runs.create"](
        lambda *args, **kwargs: {"id": "run_1"},
        None,
        (),
        {
            "thread_id": "thread_1",
            "assistant_id": "asst_1",
            "instructions": "secret run instructions",
        },
    )
    messages = [
        ("user", "secret question"),
        ("assistant", "secret answer"),
    ]
    wrappers["Messages.list"](
        lambda *args, **kwargs: {
            "data": [
                {
                    "id": f"msg_{index}",
                    "created_at": index,
                    "role": role,
                    "content": [{"text": {"value": text}}],
                }
                for index, (role, text) in enumerate(messages)
            ]
        },
        None,
        (),
        {"thread_id": "thread_1"},
    )


def _drive_openai_assistant_stream(wrappers):
    handler = SimpleNamespace(
        on_text_done=lambda text: None,
        on_message_done=lambda message: None,
        on_end=lambda: None,
    )

    def create_and_stream(*args, event_handler, **kwargs):
        event_handler.on_text_done(SimpleNamespace(value="secret streamed answer"))
        event_handler.on_message_done(SimpleNamespace(id="msg_1"))
        event_handler.on_end()

    wrappers["Runs.create_and_stream"](
        create_and_stream,
        None,
        (),
        {
            "assistant_id": "asst_2",
            "instructions": "secret run instructions",
            "event_handler": handler,
        },
    )


def _drive_transformers(wrappers):
    wrappers["TextGenerationPipeline.__call__"](
        lambda *args, **kwargs: [[{"generated_text": "secret answer"}]],
        _FakeTextGenerationPipeline(),
        ("secret prompt",),
        {},
    )


def _drive_vertexai(wrappers):
    response = SimpleNamespace(
        candidates=[SimpleNamespace(text="secret answer")],
        usage_metadata=SimpleNamespace(
            total_token_count=8, candidates_token_count=5, prompt_token_count=3
        ),
    )
    wrappers["GenerativeModel.generate_content"](
        lambda *args, **kwargs: response,
        SimpleNamespace(_model_id="gemini-pro"),
        (),
        {"prompt": "secret prompt"},
    )


def _drive_watsonx(wrappers):
    instance = SimpleNamespace(model_id="granite", params=None)
    result = {"generated_text": "secret answer", "stop_reason": "eos"}
    result.update(input_token_count=3, generated_token_count=5)
    wrappers["ModelInference.generate"](
        lambda *args, **kwargs: {"model_id": "granite", "results": [result]},
        instance,
        (),
        {"prompt": "secret prompt"},
    )
    stream = wrappers["ModelInference.generate_text_stream"](
        lambda *args, **kwargs: iter([{"model_id": "granite", "results": [result]}]),
        instance,
        (),
        {"prompt": "secret prompt"},
    )
    list(stream)


_DRIVERS = [
    ("opentelemetry.instrumentation.haystack", _drive_haystack),
    ("opentelemetry.instrumentation.openai.v1", _drive_openai_assistants),
    ("opentelemetry.instrumentation.openai.v1", _drive_openai_assistant_stream),
    ("opentelemetry.instrumentation.transformers", _drive_transformers),
    ("opentelemetry.instrumentation.vertexai", _drive_vertexai),
    ("opentelemetry.instrumentation.watsonx", _drive_watsonx),
]


def _run(scope, driver, monkeypatch, capture_content):
    provider = TracerProvider()
    exporter = InMemorySpanExporter()
    user = _Recording()
    add_span_processors(
        provider,
        [user],
        [SimpleSpanProcessor(exporter)],
        capture_content=capture_content,
    )
    driver(_instrument(scope, provider, monkeypatch))
    exported = [dict(span.attributes) for span in exporter.get_finished_spans()]
    assert exported
    assert all(
        span.instrumentation_scope.name == scope
        for span in exporter.get_finished_spans()
    )
    return exported, user.attributes


def _content_keys(attributes):
    return [
        key
        for span in attributes
        for key in span
        if key.startswith(("gen_ai.prompt.", "gen_ai.completion."))
    ]


@pytest.mark.parametrize(
    "scope, driver", _DRIVERS, ids=lambda value: getattr(value, "__name__", value)
)
def test_instrumentation_writes_content_despite_env(scope, driver, monkeypatch):
    exported, _ = _run(scope, driver, monkeypatch, capture_content=True)

    assert _content_keys(exported)


@pytest.mark.parametrize(
    "scope, driver", _DRIVERS, ids=lambda value: getattr(value, "__name__", value)
)
def test_content_is_removed_when_capture_is_off(scope, driver, monkeypatch):
    exported, seen_by_user = _run(scope, driver, monkeypatch, capture_content=False)

    assert _content_keys(exported) == []
    assert seen_by_user == exported


def test_token_usage_is_kept(monkeypatch):
    exported, _ = _run(
        "opentelemetry.instrumentation.watsonx",
        _drive_watsonx,
        monkeypatch,
        capture_content=False,
    )

    assert exported[0]["gen_ai.usage.completion_tokens"] == 5
    assert exported[0]["llm.usage.total_tokens"] == 8


@pytest.mark.parametrize("scope", sorted(_INSTRUMENTORS))
def test_scope_matches_the_instrumentation_tracer(scope, monkeypatch):
    provider = TracerProvider()
    names = []
    module = importlib.import_module(scope)
    real_get_tracer = module.get_tracer

    def get_tracer(name, *args, **kwargs):
        names.append(name)
        return real_get_tracer(name, *args, **kwargs)

    monkeypatch.setattr(module, "get_tracer", get_tracer)
    _instrument(scope, provider, monkeypatch)

    assert names == [scope]
    assert set(_INSTRUMENTORS) == UNGATED_CONTENT_SCOPES


def test_dropped_counts_are_kept():
    provider = TracerProvider(
        span_limits=SpanLimits(max_span_attributes=3, max_events=1)
    )
    exporter = InMemorySpanExporter()
    add_span_processors(
        provider, [], [SimpleSpanProcessor(exporter)], capture_content=False
    )
    tracer = provider.get_tracer("opentelemetry.instrumentation.watsonx")
    with tracer.start_as_current_span("watsonx.generate") as span:
        span.set_attribute("gen_ai.completion.0.content", "secret")
        span.set_attribute("gen_ai.request.model", "granite")
        span.set_attribute("extra", 1)
        span.set_attribute("gen_ai.completion.1.content", "secret")
        span.add_event("one")
        span.add_event("two")

    filtered = exporter.get_finished_spans()[0]
    assert not any(key.startswith("gen_ai.completion.") for key in filtered.attributes)
    assert filtered.dropped_attributes == 1
    assert filtered.dropped_events == 1


def test_content_on_other_spans_is_not_changed():
    provider = TracerProvider()
    exporter = InMemorySpanExporter()
    add_span_processors(
        provider, [], [SimpleSpanProcessor(exporter)], capture_content=False
    )
    with provider.get_tracer("launchdarkly_ai_server").start_as_current_span(
        "chat"
    ) as span:
        span.set_attribute("gen_ai.prompt.0.content", "kept")

    attributes = exporter.get_finished_spans()[0].attributes
    assert attributes["gen_ai.prompt.0.content"] == "kept"


def test_safe_processor_logs_the_user_processor(caplog):
    class Failing(SpanProcessor):
        def __repr__(self):
            return "Failing()"

        def on_end(self, span):
            raise RuntimeError("boom")

    provider = TracerProvider()
    add_span_processors(provider, [Failing()], [], capture_content=False)
    with provider.get_tracer("test").start_as_current_span("span"):
        pass

    assert "Span processor Failing() raised in on_end" in caplog.text
