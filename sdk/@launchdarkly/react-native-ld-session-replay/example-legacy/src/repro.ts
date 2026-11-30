import {LDObserve} from '@launchdarkly/observability-react-native';

/**
 * Reproductions for the Self Financial observability feedback
 * (projects/rn-fixes/rn-general-fixes-report.md), surfaced through the API
 * screen's span and log buttons:
 *
 *   #1 Attributes set once should be applied to every log, span, error and
 *      metric. `applyGlobalAttributes()` runs at startup; the span and log
 *      buttons report whether their row carries them.
 *   #2 Telemetry recorded before the SDK finishes its async init. Logs are
 *      buffered and replayed, but `startSpan` returns a no-op span and is lost.
 *      (The web report is about `manualStart`; RN has no `manualStart`, so the
 *      window between plugin registration and init is the closest equivalent.)
 *
 * Both must be called synchronously right after `new ReactNativeLDClient(...)`.
 */

export const GLOBAL_ATTRIBUTES = {
  utm_campaign: 'spring_promo',
  utm_source: 'email',
};

export const REPRO_RUN_ID = Math.random().toString(36).slice(2, 10);

const ZERO_TRACE_ID = '00000000000000000000000000000000';

let globalAttributesApplied = false;

export function applyGlobalAttributes() {
  const setAttributes = (LDObserve as {setAttributes?: unknown}).setAttributes;
  if (typeof setAttributes === 'function') {
    setAttributes.call(LDObserve, GLOBAL_ATTRIBUTES);
    globalAttributesApplied = true;
  }
}

export const globalAttributesNote = () =>
  globalAttributesApplied
    ? `[#1] expect utm_campaign=${GLOBAL_ATTRIBUTES.utm_campaign} on this row`
    : '[#1] BUG: LDObserve.setAttributes does not exist, so this row has no utm_campaign';

export const isNoopSpan = (traceId: string) => traceId === ZERO_TRACE_ID;

const earlyLines: string[] = [];
const push = (line: string) => earlyLines.push(line);

export const getEarlyLines = (): readonly string[] => earlyLines;

export function recordEarlyTelemetry() {
  const attrs = {'repro.run_id': REPRO_RUN_ID};
  push(
    `[#2] before init (isInitialized=${LDObserve.isInitialized()}), run_id=${REPRO_RUN_ID}`,
  );

  LDObserve.recordLog('early-log', 'info', attrs);
  push('[#2] recordLog(early-log): buffered, should arrive');

  const span = LDObserve.startSpan('early-span', {attributes: attrs});
  const traceId = span.spanContext().traceId;
  span.end();
  push(
    isNoopSpan(traceId)
      ? '[#2] BUG: startSpan(early-span) returned a no-op span, it is lost'
      : `[#2] startSpan(early-span) trace=${traceId.slice(0, 8)}`,
  );
}
