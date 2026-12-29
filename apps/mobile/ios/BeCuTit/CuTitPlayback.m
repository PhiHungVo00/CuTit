#import <AVFoundation/AVFoundation.h>
#import <Security/Security.h>
#import <UIKit/UIKit.h>
#import <React/RCTBridgeModule.h>
#import <TargetConditionals.h>
#import <math.h>
#if DEBUG && TARGET_OS_SIMULATOR
#import <os/log.h>
#endif

@interface CuTitPlayback : NSObject <RCTBridgeModule, AVSpeechSynthesizerDelegate>
@end

@implementation CuTitPlayback {
  AVSpeechSynthesizer *_speech;
  AVSpeechUtterance *_utterance;
  AVPlayer *_player;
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
  [_player playImmediatelyAtRate:(float)rate];
  NSUInteger turn = _turn;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 8 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    if (self->_turn == turn && self->_player.currentTime.value == 0) [self finish:@"cannot-play"];
  });
}

RCT_EXPORT_METHOD(speak:(NSString *)text rate:(double)rate
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self start:resolve reject:reject];
  AVSpeechSynthesisVoice *voice = [AVSpeechSynthesisVoice voiceWithLanguage:@"vi-VN"];
  if (!voice) {
    [self finish:@"no-vietnamese-voice"];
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

// AVSpeechSynthesizer generates speech on-device. Select only a standard
// Vietnamese voice explicitly available on this device; never ask iOS to find
// or download another language/quality, and never call generic speak as fallback.
RCT_EXPORT_METHOD(speakOffline:(NSString *)text rate:(double)rate
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!text.length || text.length > 4000 || !isfinite(rate)) {
    reject(@"E_PLAYBACK", @"invalid-offline-text", nil);
    return;
  }
  AVSpeechSynthesisVoice *voice = nil;
  for (AVSpeechSynthesisVoice *candidate in [AVSpeechSynthesisVoice speechVoices]) {
    if (![candidate.language.lowercaseString isEqualToString:@"vi-vn"] ||
        candidate.quality != AVSpeechSynthesisVoiceQualityDefault || !candidate.identifier.length) continue;
    if (@available(iOS 17.0, *)) {
      if (candidate.voiceTraits != AVSpeechSynthesisVoiceTraitNone) continue;
    }
    AVSpeechSynthesisVoice *installed = [AVSpeechSynthesisVoice voiceWithIdentifier:candidate.identifier];
    if (installed && [installed.identifier isEqualToString:candidate.identifier] &&
        [installed.language.lowercaseString isEqualToString:@"vi-vn"] &&
        installed.quality == AVSpeechSynthesisVoiceQualityDefault) {
      if (@available(iOS 17.0, *)) {
        if (installed.voiceTraits != AVSpeechSynthesisVoiceTraitNone) continue;
      }
      voice = installed;
      break;
    }
  }
  if (!voice) {
    reject(@"E_PLAYBACK", @"no-offline-vietnamese-voice", nil);
    return;
  }
  [self start:resolve reject:reject];
  if (!_speech) {
    _speech = [AVSpeechSynthesizer new];
    _speech.delegate = self;
  }
  _utterance = [AVSpeechUtterance speechUtteranceWithString:text];
  _utterance.voice = voice;
  _utterance.rate = fmaxf(AVSpeechUtteranceMinimumSpeechRate,
      fminf(AVSpeechUtteranceMaximumSpeechRate, AVSpeechUtteranceDefaultSpeechRate * (float)rate));
  [_speech speakUtterance:_utterance];
}

// Flashcard translations use only an explicitly listed local standard en-US
// voice. Never substitute Vietnamese, another locale or generic speech.
RCT_EXPORT_METHOD(speakOfflineEnglish:(NSString *)text rate:(double)rate
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (!text.length || text.length > 4000 || !isfinite(rate)) {
    reject(@"E_PLAYBACK", @"invalid-offline-text", nil);
    return;
  }
  AVSpeechSynthesisVoice *voice = nil;
  for (AVSpeechSynthesisVoice *candidate in [AVSpeechSynthesisVoice speechVoices]) {
    if (![candidate.language.lowercaseString isEqualToString:@"en-us"] ||
        candidate.quality != AVSpeechSynthesisVoiceQualityDefault || !candidate.identifier.length) continue;
    if (@available(iOS 17.0, *)) {
      if (candidate.voiceTraits != AVSpeechSynthesisVoiceTraitNone) continue;
    }
    AVSpeechSynthesisVoice *installed = [AVSpeechSynthesisVoice voiceWithIdentifier:candidate.identifier];
    if (installed && [installed.identifier isEqualToString:candidate.identifier] &&
        [installed.language.lowercaseString isEqualToString:@"en-us"] &&
        installed.quality == AVSpeechSynthesisVoiceQualityDefault) {
      if (@available(iOS 17.0, *)) {
        if (installed.voiceTraits != AVSpeechSynthesisVoiceTraitNone) continue;
      }
      voice = installed;
      break;
    }
  }
  if (!voice) {
    reject(@"E_PLAYBACK", @"no-offline-english-voice", nil);
    return;
  }
  [self start:resolve reject:reject];
  if (!_speech) {
    _speech = [AVSpeechSynthesizer new];
    _speech.delegate = self;
  }
  _utterance = [AVSpeechUtterance speechUtteranceWithString:text];
  _utterance.voice = voice;
  _utterance.rate = fmaxf(AVSpeechUtteranceMinimumSpeechRate,
      fminf(AVSpeechUtteranceMaximumSpeechRate, AVSpeechUtteranceDefaultSpeechRate * (float)rate));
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

RCT_EXPORT_METHOD(copySensitive:(NSString *)value) {
  [[UIPasteboard generalPasteboard] setItems:@[@{@"public.utf8-plain-text": value}]
                                    options:@{UIPasteboardOptionLocalOnly: @YES,
                                              UIPasteboardOptionExpirationDate: [NSDate dateWithTimeIntervalSinceNow:60]}];
}

@end
