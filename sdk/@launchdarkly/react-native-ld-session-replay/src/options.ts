import type {
  PrivacyOptions,
  SessionReplayOptions as FlutterSessionReplayOptions,
} from '@launchdarkly/observability-react-native';

/**
 * Session replay options. The shape matches the Flutter SDK's `SessionReplayOptions`
 * (`isEnabled`, `serviceName`, `sampleRate`, `frameRate`, `scale`, `imageQuality`, `privacy`).
 * The flat privacy fields and the observability fields are deprecated aliases kept for
 * compatibility.
 */
export type SessionReplayOptions = FlutterSessionReplayOptions & {
  /** @deprecated Use `privacy.maskTextInputs`. */
  maskTextInputs?: boolean;
  /** @deprecated Use `privacy.maskWebViews`. */
  maskWebViews?: boolean;
  /** @deprecated Use `privacy.maskLabels`. */
  maskLabels?: boolean;
  /** @deprecated Use `privacy.maskImages`. */
  maskImages?: boolean;
  /** @deprecated Use `privacy.maskTestIDs`. */
  maskTestIDs?: string[];
  /** @deprecated Use `privacy.unmaskTestIDs`. */
  unmaskTestIDs?: string[];
  /** @deprecated Use `privacy.minimumAlpha`. */
  minimumAlpha?: number;
  /**
   * @deprecated Set `serviceVersion` on the `Observability` plugin. Used only when no
   * `Observability` plugin is registered.
   */
  serviceVersion?: string;
  /**
   * @deprecated Set `otlpEndpoint` on the `Observability` plugin. Used only when no
   * `Observability` plugin is registered.
   */
  otlpEndpoint?: string;
  /**
   * @deprecated Set `backendUrl` on the `Observability` plugin. Used only when no
   * `Observability` plugin is registered.
   */
  backendUrl?: string;
  /**
   * @deprecated Ignored. The native observability SDK owns the session, so replay and
   * observability always share one `session.id`.
   */
  sessionId?: string;
};

// testIDs reserved for <LDMask> / <LDUnmask>; always added to the native mask lists.
export const LD_INTERNAL_MASK_TEST_ID = '__LD_INTERNAL_MASK__';
export const LD_INTERNAL_UNMASK_TEST_ID = '__LD_INTERNAL_UNMASK__';

/** Folds the deprecated flat fields into the Flutter-shaped options. Nested values win. */
export function normalizeReplayOptions(
  options: SessionReplayOptions
): FlutterSessionReplayOptions {
  const privacy: PrivacyOptions = options.privacy ?? {};
  const pick = <T>(nested: T | undefined, flat: T | undefined) =>
    nested !== undefined ? nested : flat;
  return {
    isEnabled: options.isEnabled,
    serviceName: options.serviceName,
    sampleRate: options.sampleRate,
    frameRate: options.frameRate,
    scale: options.scale,
    imageQuality: options.imageQuality,
    privacy: {
      maskTextInputs: pick(privacy.maskTextInputs, options.maskTextInputs),
      maskWebViews: pick(privacy.maskWebViews, options.maskWebViews),
      maskLabels: pick(privacy.maskLabels, options.maskLabels),
      maskImages: pick(privacy.maskImages, options.maskImages),
      minimumAlpha: pick(privacy.minimumAlpha, options.minimumAlpha),
      maskTestIDs: [
        ...(privacy.maskTestIDs ?? []),
        ...(options.maskTestIDs ?? []),
      ],
      unmaskTestIDs: [
        ...(privacy.unmaskTestIDs ?? []),
        ...(options.unmaskTestIDs ?? []),
      ],
    },
  };
}

/** Adds the <LDMask> / <LDUnmask> sentinels to the native mask lists. */
export function withInternalSentinels(
  options: FlutterSessionReplayOptions
): FlutterSessionReplayOptions {
  const privacy = options.privacy ?? {};
  return {
    ...options,
    privacy: {
      ...privacy,
      maskTestIDs: [LD_INTERNAL_MASK_TEST_ID, ...(privacy.maskTestIDs ?? [])],
      unmaskTestIDs: [
        LD_INTERNAL_UNMASK_TEST_ID,
        ...(privacy.unmaskTestIDs ?? []),
      ],
    },
  };
}

/** Observability settings from the deprecated replay fields, for replay-only apps. */
export function fallbackObservabilityOptions(options: SessionReplayOptions) {
  return {
    ...(options.serviceName ? { serviceName: options.serviceName } : {}),
    ...(options.serviceVersion
      ? { serviceVersion: options.serviceVersion }
      : {}),
    ...(options.otlpEndpoint ? { otlpEndpoint: options.otlpEndpoint } : {}),
    ...(options.backendUrl ? { backendUrl: options.backendUrl } : {}),
  };
}
