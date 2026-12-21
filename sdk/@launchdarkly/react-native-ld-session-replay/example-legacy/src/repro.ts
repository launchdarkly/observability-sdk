import {LDObserve} from '@launchdarkly/observability-react-native';
import {
  configureSessionReplay,
  startSessionReplay,
  type SessionReplayOptions,
} from '@launchdarkly/session-replay-react-native';

/**
 * Reproductions for the Self Financial observability feedback
 * (projects/rn-fixes/rn-general-fixes-report.md), surfaced through the API
 * screen's span and log buttons:
 *
 *   #1 App-wide attributes (e.g. UTM parameters) on every span, log, error and
 *      metric. `applyGlobalAttributes()` runs at startup, while the
 *      observability SDK's async init is still in flight, so it also covers
 *      attributes set before init. The span and log buttons print what to look
 *      for on the resulting rows.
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

export function applyGlobalAttributes() {
  LDObserve.setAttributes(GLOBAL_ATTRIBUTES);
}

export const globalAttributesNote = () =>
  `[#1] expect utm_campaign=${GLOBAL_ATTRIBUTES.utm_campaign} on this row`;

export const perCallOverrideNote = () =>
  '[#1] expect utm_source=per_call (per-call wins over global)';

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

/**
 * #3 Session replay options sent after the native SDK started without them.
 * With this on, App leaves the session replay plugin out, so the Observability
 * plugin starts the native SDK alone, then calls `configureReplayLate()` once
 * identify finishes. Expected: `configureSessionReplay` rejects with "already
 * started". Before the fix it resolved, and only `startSessionReplay` failed,
 * with "unavailable".
 */
export const REPRO_LATE_REPLAY_CONFIG = false;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function configureReplayLate(
  mobileKey: string,
  options: SessionReplayOptions,
): Promise<string[]> {
  const lines: string[] = [];
  try {
    await configureSessionReplay(mobileKey, options);
    lines.push('[#3] configureSessionReplay: resolved');
  } catch (e) {
    lines.push(`[#3] configureSessionReplay rejected: ${errorText(e)}`);
  }
  try {
    await startSessionReplay();
    lines.push('[#3] startSessionReplay: resolved');
  } catch (e) {
    lines.push(`[#3] startSessionReplay rejected: ${errorText(e)}`);
  }
  lines.forEach(line => console.log(line));
  return lines;
}
