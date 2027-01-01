#import <AVFoundation/AVFoundation.h>
#import <CoreMedia/CoreMedia.h>
#import <Security/Security.h>
#import <UIKit/UIKit.h>
#import <React/RCTBridgeModule.h>
#import <TargetConditionals.h>
#if DEBUG && TARGET_OS_SIMULATOR
#import <os/log.h>
#endif

@interface CuTitPlayback : NSObject <RCTBridgeModule, AVSpeechSynthesizerDelegate>
@end

@implementation CuTitPlayback {
  AVSpeechSynthesizer *_speech;
  AVSpeechUtterance *_utterance;
  AVPlayer *_player;
  BOOL _paused;
  float _rate;
  BOOL _hasSeekTarget;
  double _seekTargetMs;
  NSUInteger _seekSeq;
  id _ended;
  id _failed;
  RCTPromiseResolveBlock _resolve;
  RCTPromiseRejectBlock _reject;
  NSUInteger _turn;
}

RCT_EXPORT_MODULE()

- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

- (void)finish:(NSString *)error {
  ++_turn;
  RCTPromiseResolveBlock resolve = _resolve;
  RCTPromiseRejectBlock reject = _reject;
  _resolve = nil;
  _reject = nil;
  if (_ended) [[NSNotificationCenter defaultCenter] removeObserver:_ended];
  if (_failed) [[NSNotificationCenter defaultCenter] removeObserver:_failed];
  _ended = nil;
  _failed = nil;
  [_player pause];
  _player = nil;
  _paused = NO;
  _rate = 1.0f;
  _hasSeekTarget = NO;
  _seekTargetMs = 0;
  ++_seekSeq;
  _utterance = nil;
  [_speech stopSpeakingAtBoundary:AVSpeechBoundaryImmediate];
  if (error && reject) reject(@"E_PLAYBACK", error, nil);
  if (!error && resolve) resolve(nil);
}

- (void)start:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  [self finish:@"interrupted"];
  _resolve = resolve;
  _reject = reject;
  AVAudioSession *session = [AVAudioSession sharedInstance];
  [session setCategory:AVAudioSessionCategoryPlayback error:nil];
  [session setActive:YES error:nil];
}

RCT_EXPORT_METHOD(stop:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self finish:@"interrupted"];
  resolve(nil);
}

RCT_EXPORT_METHOD(play:(NSString *)url rate:(double)rate
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self start:resolve reject:reject];
  NSURL *source = [NSURL URLWithString:url];
  BOOL allowed = [source.scheme.lowercaseString isEqualToString:@"https"];
#if DEBUG
  allowed = allowed || [source.scheme.lowercaseString isEqualToString:@"http"];
#endif
  if (!allowed || !source.host.length || source.user || source.password) {
    [self finish:@"cannot-play"];
    return;
  }
  AVPlayerItem *item = [AVPlayerItem playerItemWithURL:source];
  item.audioTimePitchAlgorithm = AVAudioTimePitchAlgorithmTimeDomain;
  _player = [AVPlayer playerWithPlayerItem:item];
  NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
  __weak CuTitPlayback *weakSelf = self;
  _ended = [center addObserverForName:AVPlayerItemDidPlayToEndTimeNotification object:item
                                 queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
    [weakSelf finish:nil];
  }];
  _failed = [center addObserverForName:AVPlayerItemFailedToPlayToEndTimeNotification object:item
                                  queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
    [weakSelf finish:@"cannot-play"];
  }];
  _rate = isfinite(rate) ? (float)fmin(fmax(rate, 0.25), 4.0) : 1.0f;
  _paused = NO;
  [_player playImmediatelyAtRate:_rate];
  NSUInteger turn = _turn;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 8 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    CuTitPlayback *strong = weakSelf;
    if (strong && strong->_turn == turn && !strong->_paused &&
        strong->_player.currentItem.status != AVPlayerItemStatusReadyToPlay &&
        strong->_player.currentTime.value == 0) {
      [strong finish:@"cannot-play"];
    }
  });
}

RCT_EXPORT_METHOD(pause:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!_player) {
    resolve(@NO);
    return;
  }
  _paused = YES;
  [_player pause];
  resolve(@YES);
}

RCT_EXPORT_METHOD(resume:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!_player) {
    resolve(@NO);
    return;
  }
  _paused = NO;
  AVAudioSession *session = [AVAudioSession sharedInstance];
  [session setCategory:AVAudioSessionCategoryPlayback error:nil];
  [session setActive:YES error:nil];
  [_player playImmediatelyAtRate:_rate > 0 ? _rate : 1.0f];
  resolve(@YES);
}

RCT_EXPORT_METHOD(seek:(double)positionMs
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!isfinite(positionMs)) {
    reject(@"E_PLAYBACK", @"invalid-position", nil);
    return;
  }
  if (!_player) {
    resolve([NSNull null]);
    return;
  }
  double clamped = fmax(0.0, positionMs);
  CMTime dur = _player.currentItem.duration;
  if (CMTIME_IS_NUMERIC(dur)) {
    double durSec = CMTimeGetSeconds(dur);
    if (isfinite(durSec) && durSec > 0) {
      clamped = fmin(clamped, durSec * 1000.0);
    }
  }
  NSUInteger turn = _turn;
  NSUInteger seekSeq = ++_seekSeq;
  _hasSeekTarget = YES;
  _seekTargetMs = clamped;
  CMTime target = CMTimeMakeWithSeconds(clamped / 1000.0, 1000);
  __weak CuTitPlayback *weakSelf = self;
  [_player seekToTime:target toleranceBefore:kCMTimeZero toleranceAfter:kCMTimeZero
    completionHandler:^(BOOL finished) {
      dispatch_async(dispatch_get_main_queue(), ^{
        CuTitPlayback *strong = weakSelf;
        if (strong && strong->_turn == turn && strong->_seekSeq == seekSeq) {
          strong->_hasSeekTarget = NO;
        }
      });
    }];
  resolve(@(clamped));
}

RCT_EXPORT_METHOD(getPosition:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!_player) {
    resolve([NSNull null]);
    return;
  }
  CMTime cur = _player.currentTime;
  double posMs = _hasSeekTarget
    ? _seekTargetMs
    : (CMTIME_IS_NUMERIC(cur) ? fmax(0.0, CMTimeGetSeconds(cur) * 1000.0) : 0.0);
  CMTime dur = _player.currentItem.duration;
  double durMs = 0.0;
  if (CMTIME_IS_NUMERIC(dur)) {
    double durSec = CMTimeGetSeconds(dur);
    if (isfinite(durSec) && durSec > 0) durMs = durSec * 1000.0;
  }
  NSString *state;
  if (_paused) {
    state = @"paused";
  } else if (_player.currentItem.status == AVPlayerItemStatusReadyToPlay) {
    state = _player.rate > 0 ? @"playing" : @"preparing";
  } else {
    state = @"preparing";
  }
  resolve(@{
    @"positionMs": @(posMs),
    @"durationMs": @(durMs),
    @"state": state,
  });
}

RCT_EXPORT_METHOD(speak:(NSString *)text rate:(double)rate
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self speakWithLang:text rate:rate lang:@"vi-VN" resolve:resolve reject:reject];
}

RCT_EXPORT_METHOD(speakWithLang:(NSString *)text rate:(double)rate lang:(NSString *)lang
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self start:resolve reject:reject];
  NSString *tag = [lang isEqualToString:@"en-US"] ? @"en-US" : @"vi-VN";
  AVSpeechSynthesisVoice *voice = [AVSpeechSynthesisVoice voiceWithLanguage:tag];
  if (!voice) {
    [self finish:[tag isEqualToString:@"vi-VN"] ? @"no-vietnamese-voice" : @"no-voice-available"];
    return;
  }
  if (!_speech) {
    _speech = [AVSpeechSynthesizer new];
    _speech.delegate = self;
  }
  _utterance = [AVSpeechUtterance speechUtteranceWithString:text];
  _utterance.voice = voice;
  _utterance.rate = AVSpeechUtteranceDefaultSpeechRate * rate;
  [_speech speakUtterance:_utterance];
}

- (void)speechSynthesizer:(AVSpeechSynthesizer *)synthesizer didFinishSpeechUtterance:(AVSpeechUtterance *)utterance {
  if (_utterance == utterance) [self finish:nil];
}

- (void)speechSynthesizer:(AVSpeechSynthesizer *)synthesizer didCancelSpeechUtterance:(AVSpeechUtterance *)utterance {
  if (_utterance == utterance) [self finish:@"interrupted"];
}
@end


// Chẩn đoán Keychain chỉ khi XCUITest yêu cầu trên Debug Simulator.
// Không nhận tên tài khoản, khóa, query, nội dung hay dữ liệu phiên.
#if DEBUG && TARGET_OS_SIMULATOR
typedef NS_ENUM(NSInteger, CuTitSmokeKeychainOperation) {
  CuTitSmokeGet, CuTitSmokeUpdate, CuTitSmokeAdd, CuTitSmokeRemove,
};

static void CuTitTraceKeychain(CuTitSmokeKeychainOperation operation, OSStatus status) {
  if (![[NSProcessInfo processInfo].environment[@"CUTIT_RN_SMOKE_AUTH_TRACE"] isEqualToString:@"1"]) return;
  const char *kind = NULL;
  switch (operation) {
    case CuTitSmokeGet: kind = "get"; break;
    case CuTitSmokeUpdate: kind = "update"; break;
    case CuTitSmokeAdd: kind = "add"; break;
    case CuTitSmokeRemove: kind = "remove"; break;
    default: return;
  }
  static os_log_t channel;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    channel = os_log_create("vn.edu.uit.becutit.rn.smoke", "keychain");
  });
  os_log_with_type(channel, OS_LOG_TYPE_DEFAULT, "SMOKE_KEYCHAIN %{public}s %{public}d", kind, (int)status);
}
#else
#define CuTitTraceKeychain(operation, status) ((void)0)
#endif

@interface CuTitSecureStorage : NSObject <RCTBridgeModule>
@end

@implementation CuTitSecureStorage

RCT_EXPORT_MODULE()
+ (BOOL)requiresMainQueueSetup { return NO; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

- (NSDictionary *)constantsToExport {
  NSBundle *bundle = [NSBundle mainBundle];
  NSString *url = [bundle objectForInfoDictionaryKey:@"CuTitGatewayURL"];
  NSString *versionName = [bundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
  NSString *versionCode = [bundle objectForInfoDictionaryKey:@"CFBundleVersion"];
#if DEBUG
  if (!url.length) url = @"http://localhost:4030";
  BOOL debugBuild = YES;
#else
  BOOL debugBuild = NO;
#endif
  // Xcode CURRENT_PROJECT_VERSION là số nguyên, như Android versionCode.
  return @{@"gatewayUrl": url ?: @"", @"debugBuild": @(debugBuild),
           @"versionCode": versionCode ?: @"", @"versionName": versionName ?: @""};
}

- (NSDictionary *)query:(NSString *)name {
  return @{
    (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService: [[NSBundle mainBundle].bundleIdentifier stringByAppendingString:@".session"],
    (__bridge id)kSecAttrAccount: name,
  };
}

RCT_EXPORT_METHOD(get:(NSString *)name resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  NSMutableDictionary *query = [[self query:name] mutableCopy];
  query[(__bridge id)kSecReturnData] = @YES;
  CFTypeRef data = NULL;
  OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &data);
  CuTitTraceKeychain(CuTitSmokeGet, status);
  if (status == errSecItemNotFound) {
    resolve(nil);
  } else if (status == errSecSuccess) {
    NSString *value = [[NSString alloc] initWithData:CFBridgingRelease(data) encoding:NSUTF8StringEncoding];
    if (value) resolve(value);
    else reject(@"E_SECURE_STORAGE", @"Secure session cannot be read", nil);
  } else {
    reject(@"E_SECURE_STORAGE", @"Secure session cannot be read", nil);
  }
}

RCT_EXPORT_METHOD(set:(NSString *)name value:(NSString *)value resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  NSDictionary *query = [self query:name];
  NSDictionary *attributes = @{
    (__bridge id)kSecValueData: [value dataUsingEncoding:NSUTF8StringEncoding],
    (__bridge id)kSecAttrAccessible: (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
  };
  OSStatus status = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)attributes);
  CuTitTraceKeychain(CuTitSmokeUpdate, status);
  if (status == errSecItemNotFound) {
    NSMutableDictionary *item = [query mutableCopy];
    [item addEntriesFromDictionary:attributes];
    status = SecItemAdd((__bridge CFDictionaryRef)item, NULL);
    CuTitTraceKeychain(CuTitSmokeAdd, status);
  }
  if (status == errSecSuccess) resolve(nil);
  else reject(@"E_SECURE_STORAGE", @"Secure session cannot be saved", nil);
}

RCT_EXPORT_METHOD(remove:(NSString *)name resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  OSStatus status = SecItemDelete((__bridge CFDictionaryRef)[self query:name]);
  CuTitTraceKeychain(CuTitSmokeRemove, status);
  if (status == errSecSuccess || status == errSecItemNotFound) resolve(nil);
  else reject(@"E_SECURE_STORAGE", @"Secure session cannot be removed", nil);
}

RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD(randomUuid) {
  return [NSUUID UUID].UUIDString.lowercaseString;
}

RCT_EXPORT_METHOD(copySensitive:(NSString *)value) {
  [[UIPasteboard generalPasteboard] setItems:@[@{@"public.utf8-plain-text": value}]
                                    options:@{UIPasteboardOptionLocalOnly: @YES,
                                              UIPasteboardOptionExpirationDate: [NSDate dateWithTimeIntervalSinceNow:60]}];
}

@end
