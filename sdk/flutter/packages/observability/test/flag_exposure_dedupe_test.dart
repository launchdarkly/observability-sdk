import 'dart:collection';

import 'package:flutter_test/flutter_test.dart';
import 'package:launchdarkly_flutter_client_sdk/launchdarkly_flutter_client_sdk.dart';
import 'package:launchdarkly_flutter_observability/launchdarkly_flutter_observability.dart';
import 'package:launchdarkly_flutter_observability/src/otel/setup.dart';
import 'package:launchdarkly_flutter_observability/src/platform/io/messages.g.dart'
    as wire;
import 'package:launchdarkly_flutter_observability/src/plugin/ld_observe_plugin.dart';
import 'package:opentelemetry/api.dart' as otel;
import 'package:opentelemetry/sdk.dart' as sdk;

import 'support/native_api_mock.dart';

/// Evaluation spans through the real pipeline, down to the native bridge. In
/// its own file because booting the plugin registers the global tracer
/// provider, which is allowed once per isolate.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final native = NativeApiMock();
  late LDObservePlugin plugin;
  late Hook hook;

  setUpAll(() async {
    native.install();
    LDObservePlugin.resetActiveForTesting();
    plugin = LDObservePlugin(const ObservabilityOptions());
    await plugin.boot('mobile-key');
  });

  setUp(() {
    native.calls.clear();
    // A hook per test, so each starts with an empty dedupe window.
    hook = plugin.hooks.single;
  });

  tearDownAll(() {
    Otel.shutdown();
    native.uninstall();
  });

  Future<List<wire.LDSpanData>> evaluationSpans() async {
    (otel.globalTracerProvider as sdk.TracerProviderBase).forceFlush();
    await pumpEventQueue();
    return [
      for (final call in native.callsTo('exportSpans'))
        ...(call.single! as List<Object?>).cast<wire.LDSpanData>(),
    ].where((span) => span.name == 'evaluation').toList();
  }

  /// Runs an evaluation of `flag` through the hook, resolving to [value].
  void evaluate(bool value, {String contextKey = 'user-key'}) {
    final context = LDContextBuilder().kind('user', contextKey).build();
    final seriesContext = EvaluationSeriesContext.internal(
      flagKey: 'flag',
      context: context,
      defaultValue: LDValue.ofBool(false),
      method: 'boolVariation',
      environmentId: 'env-id',
    );
    final data = hook.beforeEvaluation(seriesContext, UnmodifiableMapView({}));
    hook.afterEvaluation(
      seriesContext,
      data,
      LDEvaluationDetail(
        LDValue.ofBool(value),
        value ? 1 : 0,
        LDEvaluationReason.fallthrough(),
      ),
    );
  }

  test('a repeated identical evaluation is recorded once', () async {
    evaluate(true);
    evaluate(true);

    expect(await evaluationSpans(), hasLength(1));
  });

  test('an evaluation resolving to a new result is recorded', () async {
    evaluate(true);
    evaluate(false);

    expect(await evaluationSpans(), hasLength(2));
  });

  test('an evaluation for a new context is recorded', () async {
    evaluate(true);
    evaluate(true, contextKey: 'someone-else');

    expect(await evaluationSpans(), hasLength(2));
  });

  test('a completed identify records the next evaluation again', () async {
    evaluate(true);
    hook.afterIdentify(
      IdentifySeriesContext.internal(
        context: LDContextBuilder().kind('user', 'user-key').build(),
      ),
      UnmodifiableMapView({}),
      IdentifyComplete(),
    );
    evaluate(true);

    expect(await evaluationSpans(), hasLength(2));
  });
}
