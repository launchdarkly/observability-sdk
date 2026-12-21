#ifdef RCT_NEW_ARCH_ENABLED
#import <LDObservabilityReactNativeSpec/LDObservabilityReactNativeSpec.h>

@interface LDObservabilityReactNative : NSObject <NativeLDObservabilityReactNativeSpec>
@end
#else
#import <React/RCTBridgeModule.h>

@interface LDObservabilityReactNative : NSObject <RCTBridgeModule>
@end
#endif
