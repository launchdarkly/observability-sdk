import importlib
import logging
import os

import pytest

import ldobserve
from ldobserve import (
    ObservabilityConfig,
    ObservabilityPlugin,
    _configure_content_capture,
)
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
