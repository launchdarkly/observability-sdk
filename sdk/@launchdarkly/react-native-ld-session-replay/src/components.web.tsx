import { View, type ViewProps } from 'react-native';
import type { LDClickProps, LDMaskProps } from './components';

export type { LDClickProps, LDMaskProps } from './components';

// react-native-web renders `dataSet` as `data-*` attributes; the web recorder blocks
// `[data-ld-mask]` (see `toWebRecordOptions`).
type WebViewProps = ViewProps & { dataSet?: Record<string, string> };
const WebView = View as unknown as (
  props: WebViewProps
) => ReturnType<typeof View>;

/** Web: the subtree is blocked from the recording (rendered as a placeholder). */
export function LDMask({ children, style }: LDMaskProps) {
  return (
    <WebView dataSet={{ ldMask: 'true' }} style={style}>
      {children}
    </WebView>
  );
}

/** Web: the browser recorder has no unmask override, so this renders its children unchanged. */
export function LDUnmask({ children, style }: LDMaskProps) {
  return <View style={style}>{children}</View>;
}

/** Web: renders `id` on the element, which the browser SDK reports for clicks. */
export function LDClick({ id, children, style }: LDClickProps) {
  return (
    <View nativeID={id} style={style}>
      {children}
    </View>
  );
}
