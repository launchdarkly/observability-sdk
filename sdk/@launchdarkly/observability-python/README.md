LaunchDarkly Observability SDK for Python
===========================

[![Actions Status][pyplugin-sdk-ci-badge]][pyplugin-sdk-ci]
[![Documentation](https://img.shields.io/static/v1?label=GitHub+Pages&message=API+reference&color=00add8)][o11y-docs-link]

[![PyPI][pypi-version-badge]][pypi-link]
[![PyPI][pypi-versions-badge]][pypi-link]

# Early Access Preview️

**NB: APIs are subject to change until a 1.x version is released.**

## Install

```shell
# poetry
poetry add launchdarkly-observability

# pip
pip install launchdarkly-observability
```

Install the plugin when configuring your LaunchDarkly SDK.

```python
from ldobserve import ObservabilityConfig, ObservabilityPlugin, observe
import ldclient
from ldclient.context import Context
from ldclient.config import Config

ldclient.set_config(Config("your-sdk-key", plugins=[
    ObservabilityPlugin(
        ObservabilityConfig(
            service_name="your-service-name",
            service_version="your-service-sha",
        ))]))
```

## Global attributes

Use `observe.set_attributes` to add attributes to every span, log record, and metric data point
recorded after the call, including spans and logs from automatic instrumentation and the standard
`logging` module. Calls merge by key; use `observe.remove_attributes` to remove keys.

```python
from ldobserve import observe

# Safe to call before the plugin is initialized.
observe.set_attributes({"tenant.id": "acme", "deployment.region": "us-east-1"})

# Attributes passed explicitly take precedence over global attributes.
observe.record_count("orders.placed", 1, {"tenant.id": "override"})

observe.remove_attributes(["deployment.region"])
```

- Precedence: attributes set on the span, log, or metric > global attributes > resource attributes.
  Global attributes only fill in keys that are not already present.
- A span gets the global attributes that are set when it starts.
- Global attributes are stored in memory, shared by all threads in the process, and are not persisted.

## Custom span and log processors

Pass OpenTelemetry processors with the `span_processors` and `log_processors` options. They run in
the order given, after global attributes are applied and before data is exported, so changes they
make are exported. An exception raised by a processor is logged and does not stop export.

```python
import typing

from opentelemetry.context import Context
from opentelemetry.sdk._logs import LogData, LogRecordProcessor
from opentelemetry.sdk.trace import Span, SpanProcessor

from ldobserve import ObservabilityConfig, ObservabilityPlugin


class TeamSpanProcessor(SpanProcessor):
    def on_start(self, span: Span, parent_context: typing.Optional[Context] = None) -> None:
        span.set_attribute("team", "checkout")


class RedactingLogProcessor(LogRecordProcessor):
    def emit(self, log_data: LogData) -> None:
        if "user.email" in log_data.log_record.attributes:
            log_data.log_record.attributes["user.email"] = "[redacted]"

    def shutdown(self) -> None:
        pass

    def force_flush(self, timeout_millis: int = 30000) -> bool:
        return True


ObservabilityPlugin(
    ObservabilityConfig(
        service_name="your-service-name",
        span_processors=[TeamSpanProcessor()],
        log_processors=[RedactingLogProcessor()],
    )
)
```

LaunchDarkly overview
-------------------------
[LaunchDarkly](https://launchdarkly.com/?utm_source=github&utm_medium=sdk_readme&utm_campaign=devrel&utm_term=observability_sdk&utm_content=observability_sdk_readme) is a feature management platform that serves trillions of feature flags daily to help teams build better software, faster. [Get started](https://launchdarkly.com/docs/home/getting-started?utm_source=github&utm_medium=sdk_readme&utm_campaign=devrel&utm_term=observability_sdk&utm_content=observability_sdk_readme) using LaunchDarkly today!

[![Twitter Follow](https://img.shields.io/twitter/follow/launchdarkly.svg?style=social&label=Follow&maxAge=2592000)](https://twitter.com/intent/follow?screen_name=launchdarkly)

## Contributing

We encourage pull requests and other contributions from the community. Check out our [contributing guidelines](CONTRIBUTING.md) for instructions on how to contribute to this SDK.

## About LaunchDarkly

* LaunchDarkly is a continuous delivery platform that provides feature flags as a service and allows developers to iterate quickly and safely. We allow you to easily flag your features and manage them from the LaunchDarkly dashboard.  With LaunchDarkly, you can:
    * Roll out a new feature to a subset of your users (like a group of users who opt-in to a beta tester group), gathering feedback and bug reports from real-world use cases.
    * Gradually roll out a feature to an increasing percentage of users, and track the effect that the feature has on key metrics (for instance, how likely is a user to complete a purchase if they have feature A versus feature B?).
    * Turn off a feature that you realize is causing performance problems in production, without needing to re-deploy, or even restart the application with a changed configuration file.
    * Grant access to certain features based on user attributes, like payment plan (eg: users on the ‘gold’ plan get access to more features than users in the ‘silver’ plan). Disable parts of your application to facilitate maintenance, without taking everything offline.
* LaunchDarkly provides feature flag SDKs for a wide variety of languages and technologies. Check out [our documentation](https://launchdarkly.com/docs/home?utm_source=github&utm_medium=sdk_readme&utm_campaign=devrel&utm_term=observability_sdk&utm_content=observability_sdk_readme) for a complete list.
* Explore LaunchDarkly
    * [launchdarkly.com](https://launchdarkly.com/?utm_source=github&utm_medium=sdk_readme&utm_campaign=devrel&utm_term=observability_sdk&utm_content=observability_sdk_readme "LaunchDarkly Main Website") for more information
    * [docs.launchdarkly.com](https://launchdarkly.com/docs/home?utm_source=github&utm_medium=sdk_readme&utm_campaign=devrel&utm_term=observability_sdk&utm_content=observability_sdk_readme  "LaunchDarkly Documentation") for our documentation and SDK reference guides
    * [apidocs.launchdarkly.com](https://apidocs.launchdarkly.com/  "LaunchDarkly API Documentation") for our API documentation
    * [launchdarkly.com/blog](https://launchdarkly.com/blog/?utm_source=github&utm_medium=sdk_readme&utm_campaign=devrel&utm_term=observability_sdk&utm_content=observability_sdk_readme  "LaunchDarkly Blog Documentation") for the latest product updates

[pyplugin-sdk-ci-badge]: https://github.com/launchdarkly/observability-sdk/actions/workflows/python-plugin.yml/badge.svg
[pyplugin-sdk-ci]: https://github.com/launchdarkly/observability-sdk/actions/workflows/python-plugin.yml
[pypi-version-badge]: https://img.shields.io/pypi/v/launchdarkly-observability.svg?maxAge=2592000
[pypi-versions-badge]: https://img.shields.io/pypi/pyversions/launchdarkly-observability.svg
[pypi-link]: https://pypi.python.org/pypi/launchdarkly-observability
[o11y-docs-link]: https://launchdarkly.github.io/observability-sdk/sdk/@launchdarkly/observability-python/
