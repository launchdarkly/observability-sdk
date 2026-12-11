"""Processor pipeline assembly and isolation of user-provided processors.

Pipeline order for both spans and logs is:

1. The global attributes processor.
2. User processors, in the order they were configured.
3. The SDK's exporting processors.

User processors are wrapped so an exception raised by one of them is logged and
never prevents the remaining processors (including export) from running.

When content capture is off, user and exporting processors receive spans from the
instrumentations in ``UNGATED_CONTENT_SCOPES`` without their prompt and completion
attributes.
"""

import logging
import typing

from opentelemetry.attributes import BoundedAttributes
from opentelemetry.context import Context
from opentelemetry.sdk._logs import LogData, LoggerProvider, LogRecordProcessor
from opentelemetry.sdk.trace import ReadableSpan, Span, SpanProcessor, TracerProvider
from opentelemetry.sdk.util import BoundedList

from ldobserve._otel.global_attributes import (
    GlobalAttributesLogRecordProcessor,
    GlobalAttributesSpanProcessor,
)

_logger = logging.getLogger(__name__)

UNGATED_CONTENT_SCOPES = frozenset(
    {
        "opentelemetry.instrumentation.haystack",
        "opentelemetry.instrumentation.openai.v0",
        "opentelemetry.instrumentation.openai.v1",
        "opentelemetry.instrumentation.transformers",
        "opentelemetry.instrumentation.vertexai",
        "opentelemetry.instrumentation.watsonx",
    }
)
"""
Instrumentation scopes of LLM instrumentations that record some prompt or completion content
without reading TRACELOOP_TRACE_CONTENT. In 0.40.14:

- haystack never reads it for OpenAI generator prompts and completions.
- openai.v1 never reads it for Assistants runs (instructions, messages and replies). Both
  openai scopes write the prompt filter results and API errors under ``gen_ai.prompt.``
  without reading it.
- transformers never reads it.
- vertexai reads it for positional prompts, but not for the ``prompt`` keyword or completions.
- watsonx reads it for prompts but not for completions.

Keep this in step with the bundled instrumentation versions in pyproject.toml.
"""

_CONTENT_ATTRIBUTE_PREFIXES = ("gen_ai.prompt.", "gen_ai.completion.")


def _without_content(span: ReadableSpan) -> ReadableSpan:
    """Return the span without prompt and completion attributes if it comes from an
    instrumentation in UNGATED_CONTENT_SCOPES, and the span itself otherwise."""
    scope = span.instrumentation_scope
    if scope is None or scope.name not in UNGATED_CONTENT_SCOPES:
        return span

    attributes = span.attributes or {}
    kept = {
        key: value
        for key, value in attributes.items()
        if not key.startswith(_CONTENT_ATTRIBUTE_PREFIXES)
    }
    if len(kept) == len(attributes):
        return span

    filtered_attributes = BoundedAttributes(attributes=kept)
    filtered_attributes.dropped = span.dropped_attributes
    events = BoundedList.from_seq(None, span.events)
    events.dropped = span.dropped_events
    links = BoundedList.from_seq(None, span.links)
    links.dropped = span.dropped_links

    return ReadableSpan(
        name=span.name,
        context=span.get_span_context(),
        parent=span.parent,
        resource=span.resource,
        instrumentation_scope=span.instrumentation_scope,
        attributes=filtered_attributes,
        events=events,
        links=links,
        status=span.status,
        start_time=span.start_time,
        end_time=span.end_time,
        kind=span.kind,
    )


class ContentFilteringSpanProcessor(SpanProcessor):
    """Delegates to a span processor, removing content from spans of instrumentations
    that ignore TRACELOOP_TRACE_CONTENT before they reach it."""

    def __init__(self, processor: SpanProcessor):
        self._processor = processor

    def __repr__(self) -> str:
        # SafeSpanProcessor logs this when the wrapped processor raises.
        return repr(self._processor)

    def on_start(
        self, span: Span, parent_context: typing.Optional[Context] = None
    ) -> None:
        self._processor.on_start(span, parent_context=parent_context)

    def on_end(self, span: ReadableSpan) -> None:
        self._processor.on_end(_without_content(span))

    def shutdown(self) -> None:
        self._processor.shutdown()

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        return self._processor.force_flush(timeout_millis)


class SafeSpanProcessor(SpanProcessor):
    """Delegates to a user span processor, logging instead of raising."""

    def __init__(self, processor: SpanProcessor):
        self._processor = processor

    def on_start(
        self, span: Span, parent_context: typing.Optional[Context] = None
    ) -> None:
        try:
            self._processor.on_start(span, parent_context=parent_context)
        except Exception:
            _logger.exception("Span processor %r raised in on_start", self._processor)

    def on_end(self, span: ReadableSpan) -> None:
        try:
            self._processor.on_end(span)
        except Exception:
            _logger.exception("Span processor %r raised in on_end", self._processor)

    def shutdown(self) -> None:
        try:
            self._processor.shutdown()
        except Exception:
            _logger.exception("Span processor %r raised in shutdown", self._processor)

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        try:
            # Processors that don't implement force_flush return None; only an
            # explicit False is a failed flush.
            return self._processor.force_flush(timeout_millis) is not False
        except Exception:
            _logger.exception(
                "Span processor %r raised in force_flush", self._processor
            )
            # The provider stops flushing at the first False; keep going so the
            # exporting processors still flush.
            return True


class SafeLogRecordProcessor(LogRecordProcessor):
    """Delegates to a user log record processor, logging instead of raising."""

    def __init__(self, processor: LogRecordProcessor):
        self._processor = processor

    def emit(self, log_data: LogData) -> None:
        try:
            self._processor.emit(log_data)
        except Exception:
            _logger.exception("Log processor %r raised in emit", self._processor)

    def shutdown(self) -> None:
        try:
            self._processor.shutdown()
        except Exception:
            _logger.exception("Log processor %r raised in shutdown", self._processor)

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        try:
            # Processors that don't implement force_flush return None; only an
            # explicit False is a failed flush.
            return self._processor.force_flush(timeout_millis) is not False
        except Exception:
            _logger.exception("Log processor %r raised in force_flush", self._processor)
            # The provider stops flushing at the first False; keep going so the
            # exporting processors still flush.
            return True


def add_span_processors(
    tracer_provider: TracerProvider,
    user_processors: typing.Sequence[SpanProcessor],
    export_processors: typing.Sequence[SpanProcessor],
    capture_content: bool = True,
) -> None:
    def wrap(processor: SpanProcessor) -> SpanProcessor:
        if capture_content:
            return processor
        return ContentFilteringSpanProcessor(processor)

    tracer_provider.add_span_processor(GlobalAttributesSpanProcessor())
    for processor in user_processors:
        tracer_provider.add_span_processor(SafeSpanProcessor(wrap(processor)))
    for processor in export_processors:
        tracer_provider.add_span_processor(wrap(processor))


def add_log_processors(
    logger_provider: LoggerProvider,
    user_processors: typing.Sequence[LogRecordProcessor],
    export_processors: typing.Sequence[LogRecordProcessor],
) -> None:
    logger_provider.add_log_record_processor(GlobalAttributesLogRecordProcessor())
    for processor in user_processors:
        logger_provider.add_log_record_processor(SafeLogRecordProcessor(processor))
    for processor in export_processors:
        logger_provider.add_log_record_processor(processor)
