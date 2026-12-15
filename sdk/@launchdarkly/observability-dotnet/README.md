LaunchDarkly Observability Plugin for .Net
===========================

[![Actions Status][dotnetplugin-sdk-ci-badge]][dotnetplugin-sdk-ci]
[![Documentation](https://img.shields.io/static/v1?label=GitHub+Pages&message=API+reference&color=00add8&#41)][o11y-docs-link]
[![NuGet][dotnetplugin-nuget-badge]][dotnetplugin-nuget-link]

# Early Access Preview️

**NB: APIs are subject to change until a 1.x version is released.**

## Install for ASP.Net Core

```shell
dotnet add package LaunchDarkly.Observability
```

Install the plugin when configuring your LaunchDarkly SDK.

```csharp
var builder = WebApplication.CreateBuilder(args);


var config = Configuration.Builder("your-sdk-key")
    .Plugins(new PluginConfigurationBuilder()
        .Add(ObservabilityPlugin.Builder(builder.Services)
            .WithServiceName("your-service-name")
            .WithServiceVersion("example-sha")
            .Build()
        )
    ).Build();

// Building the LdClient with the Observability plugin. This line will add services to the web application.
var client = new LdClient(config);

// Client must be built before this line.
var app = builder.Build();
```

## Install for an ASP.Net application with .Net Framework 

```csharp
// In Global.asax.cs
protected void Application_Start()
 {
     // Other application specific code.
     var client = new LdClient(Configuration.Builder("your-sdk-key")
         .Plugins(new PluginConfigurationBuilder().Add(ObservabilityPlugin.Builder()
             .WithServiceName("your-service-name")
             .WithServiceVersion("example-sha")
             .Build()))
         .Build());
 }
 
 protected void Application_End() {
     Observe.Shutdown();
 }
```

```xml
<!-- In Web.config -->
<system.webServer>
  // Any existing content should remain and the following should be added.
  <modules>
  <add name="TelemetryHttpModule" type="OpenTelemetry.Instrumentation.AspNet.TelemetryHttpModule,
    OpenTelemetry.Instrumentation.AspNet.TelemetryHttpModule" preCondition="integratedMode,managedHandler" />
  </modules>
</system.webServer>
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

[dotnetplugin-sdk-ci-badge]: https://github.com/launchdarkly/observability-sdk/actions/workflows/dotnet-plugin.yml/badge.svg
[dotnetplugin-sdk-ci]: https://github.com/launchdarkly/observability-sdk/actions/workflows/dotnet-plugin.yml
[o11y-docs-link]: https://launchdarkly.github.io/observability-sdk/sdk/@launchdarkly/observability-dotnet/
[dotnetplugin-nuget-badge]: https://img.shields.io/nuget/v/LaunchDarkly.Observability.svg?style=flat-square
[dotnetplugin-nuget-link]: https://www.nuget.org/packages/LaunchDarkly.Observability/
