#import <Foundation/Foundation.h>
#import "LDObservabilityReactNative.h"

// The Swift-generated interop header is emitted under the module name. When the
// pod is built as a framework (use_frameworks! / :modular_headers => true) it is
// reachable via angle brackets; under default static-library linking it is only
// reachable via the quoted form. Support both so the module compiles regardless
// of how the host app links its pods.
#if __has_include(<LDObservabilityReactNative/LDObservabilityReactNative-Swift.h>)
#import <LDObservabilityReactNative/LDObservabilityReactNative-Swift.h>
#else
#import "LDObservabilityReactNative-Swift.h" // Auto-generated header
#endif

@implementation LDObservabilityReactNative

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

RCT_EXPORT_METHOD(start:(NSString *)mobileKey
                  sdkVersion:(NSString *)sdkVersion
                  observability:(NSDictionary *)observability
                  replay:(NSDictionary *)replay
                  resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  NSString *trimmed = [mobileKey stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
  if (trimmed.length == 0) {
    reject(@"invalid_mobile_key", @"Observability requires a non-empty mobile key.", nil);
    return;
  }
  [[LDObservabilityBridge shared] startWithMobileKey:trimmed
                                          sdkVersion:sdkVersion
                                       observability:observability ?: @{}
                                              replay:replay
                                          completion:^(NSDictionary * _Nullable result, NSString * _Nullable errorMessage) {
    if (result != nil) {
      resolve(result);
    } else {
      reject(@"start_failed", errorMessage ?: @"Observability failed to start.", nil);
    }
  }];
}

RCT_EXPORT_METHOD(exportSpans:(NSArray *)spans)
{
  [[LDObservabilityBridge shared] exportSpans:spans];
}

RCT_EXPORT_METHOD(recordLog:(NSDictionary *)log)
{
  [[LDObservabilityBridge shared] recordLog:log];
}

RCT_EXPORT_METHOD(recordMetric:(NSDictionary *)metric)
{
  [[LDObservabilityBridge shared] recordMetric:metric];
}

RCT_EXPORT_METHOD(track:(NSDictionary *)event)
{
  [[LDObservabilityBridge shared] track:event];
}

RCT_EXPORT_METHOD(identify:(NSDictionary *)contextKeys
                  canonicalKey:(NSString *)canonicalKey
                  completed:(BOOL)completed
                  observabilityHook:(BOOL)observabilityHook)
{
  [[LDObservabilityBridge shared] identifyWithContextKeys:contextKeys
                                             canonicalKey:canonicalKey
                                                completed:completed
                                        observabilityHook:observabilityHook];
}

RCT_EXPORT_METHOD(trackScreenView:(NSDictionary *)view)
{
  [[LDObservabilityBridge shared] trackScreenView:view];
}

RCT_EXPORT_METHOD(trackClick:(NSDictionary *)click)
{
  [[LDObservabilityBridge shared] trackClick:click];
}

RCT_EXPORT_METHOD(startSessionReplay:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  [[LDObservabilityBridge shared] startSessionReplayWithCompletion:^(NSString * _Nullable errorMessage) {
    if (errorMessage == nil) {
      resolve(nil);
    } else {
      reject(@"start_failed", errorMessage, nil);
    }
  }];
}

RCT_EXPORT_METHOD(stopSessionReplay:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  [[LDObservabilityBridge shared] stopSessionReplayWithCompletion:^{
    resolve(nil);
  }];
}

RCT_EXPORT_METHOD(flush:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  [[LDObservabilityBridge shared] flushWithCompletion:^{
    resolve(nil);
  }];
}

RCT_EXPORT_METHOD(shutdown:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject)
{
  [[LDObservabilityBridge shared] shutdownWithCompletion:^{
    resolve(nil);
  }];
}

#ifdef RCT_NEW_ARCH_ENABLED
- (NSString *)getSessionId
{
  return [[LDObservabilityBridge shared] sessionId];
}
#else
RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD(getSessionId)
{
  return [[LDObservabilityBridge shared] sessionId];
}
#endif

#ifdef RCT_NEW_ARCH_ENABLED
- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeLDObservabilityReactNativeSpecJSI>(params);
}
#endif

@end
