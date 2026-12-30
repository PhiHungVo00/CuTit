#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>
#import <React/RCTInvalidating.h>
#import <math.h>

static const NSTimeInterval kCuTitMeterIntervalSec = 0.04;
static const NSTimeInterval kCuTitLevelTimerSec = 0.06;
static const double kCuTitLevelIntervalMs = 60.0;

static double CuTitDbToRms(double rawDb) {
  if (!isfinite(rawDb) || rawDb <= -90.0) return 0.0;
  double db = MIN(0.0, rawDb);
  return pow(10.0, db / 20.0);
}

// Local amplitude endpoint only. No transcription, score or network access.
// Mirrors the Android thresholds; AVAudioRecorder metering supplies levels.
typedef struct {
  double elapsedMs, floorDb, calibrationMin, activityMs, gapMs, lowDb, highDb, quietMs;
  BOOL heard;
} CuTitSpeechEnd;
static CuTitSpeechEnd CuTitNewSpeechEnd(void) {
  return (CuTitSpeechEnd){.floorDb=-45.0, .calibrationMin=0.0, .lowDb=0.0, .highDb=-90.0};
}
static NSString *CuTitSpeechLimit(CuTitSpeechEnd *state) {
  return state->heard ? @"limit" : @"no-speech";
}
static NSString *CuTitSpeechUpdate(CuTitSpeechEnd *state, double rawDb, double deltaMs) {
  double db = isfinite(rawDb) ? MAX(-90.0, MIN(0.0, rawDb)) : -90.0;
  state->elapsedMs += deltaMs;
  if (state->elapsedMs <= 160.0) {
    state->calibrationMin = MIN(state->calibrationMin, db);
    state->floorDb = MAX(-80.0, MIN(-45.0, state->calibrationMin));
    return nil;
  }
  if (state->heard) {
    double threshold = MAX(-54.0, state->floorDb + 5.0);
    state->quietMs = db >= threshold ? 0.0 : state->quietMs + deltaMs;
    if (state->quietMs >= 800.0) return @"speech-end";
  } else {
    double threshold = MAX(-48.0, state->floorDb + 10.0);
    if (db >= threshold) {
      state->activityMs += deltaMs;
      state->gapMs = 0.0;
      state->lowDb = MIN(state->lowDb, db);
      state->highDb = MAX(state->highDb, db);
      if (state->activityMs >= 240.0 && state->highDb - state->lowDb >= 6.0) {
        state->heard = YES;
        state->quietMs = 0.0;
      }
    } else {
      state->gapMs += deltaMs;
      if (state->gapMs >= 200.0) {
        state->activityMs = 0.0;
        state->lowDb = 0.0;
        state->highDb = -90.0;
        state->floorDb = MAX(-80.0, MIN(-30.0, state->floorDb * 0.9 + db * 0.1));
      }
    }
  }
  if (state->elapsedMs >= 8000.0) return CuTitSpeechLimit(state);
  if (!state->heard && state->elapsedMs >= 4000.0 &&
      (state->activityMs == 0.0 || state->activityMs >= 240.0 || state->elapsedMs >= 4240.0)) {
    return @"no-speech";
  }
  return nil;
}

@interface CuTitRecord : RCTEventEmitter <RCTBridgeModule, RCTInvalidating, AVAudioRecorderDelegate>
@end

@implementation CuTitRecord {
  AVAudioRecorder *_recorder;
  NSString *_recordId;
  RCTPromiseResolveBlock _resolve;
  RCTPromiseRejectBlock _reject;
  BOOL _speechEndpoint;
  CuTitSpeechEnd _speechState;
  NSTimer *_speechTimer;
  NSString *_endpointReason;
  double _lastMeterMs;
  double _lastLevelEmitMs;
  BOOL _observing;
  BOOL _invalidated;
  BOOL _speechInvalidated;
  NSMutableSet<NSString *> *_completedSpeechPaths;
}

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup { return YES; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

- (NSArray<NSString *> *)supportedEvents {
  return @[@"pcmRecordLevel"];
}

- (void)startObserving {
  _observing = YES;
}

- (void)stopObserving {
  _observing = NO;
}

- (void)emitLevel:(double)rawDb {
  if (!_observing || _invalidated) return;
  [self sendEventWithName:@"pcmRecordLevel" body:@{@"rms": @(CuTitDbToRms(rawDb))}];
}

- (void)finish:(NSDictionary *)result error:(NSString *)error {
  RCTPromiseResolveBlock resolve = _resolve;
  RCTPromiseRejectBlock reject = _reject;
  NSURL *url = _recorder.url;
  [_speechTimer invalidate];
  _speechTimer = nil;
  _speechEndpoint = NO;
  _endpointReason = nil;
  _lastMeterMs = 0.0;
  _lastLevelEmitMs = -kCuTitLevelIntervalMs;
  _recorder.delegate = nil;
  _recorder = nil;
  _recordId = nil;
  _resolve = nil;
  _reject = nil;
  [[AVAudioSession sharedInstance] setActive:NO
                                withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];
  if (error) {
    if (url) [[NSFileManager defaultManager] removeItemAtURL:url error:nil];
    if (reject) reject(error, @"Không thể ghi âm.", nil);
  } else if (resolve) {
    resolve(result);
  }
}

RCT_EXPORT_METHOD(start:(NSString *)recordId onStarted:(RCTResponseSenderBlock)started
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self begin:recordId withSpeechEnd:NO onStarted:started resolve:resolve reject:reject];
}

RCT_EXPORT_METHOD(startWithSpeechEnd:(NSString *)recordId onStarted:(RCTResponseSenderBlock)started
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self begin:recordId withSpeechEnd:YES onStarted:started resolve:resolve reject:reject];
}

- (void)begin:(NSString *)recordId withSpeechEnd:(BOOL)speechEnd onStarted:(RCTResponseSenderBlock)started
       resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  if (speechEnd && _speechInvalidated) {
    reject(@"E_RECORD_FAILED", @"Micro không còn khả dụng.", nil);
    return;
  }
  if (_recordId) {
    reject(@"E_RECORD_BUSY", @"Micro đang được sử dụng.", nil);
    return;
  }
  _recordId = [recordId copy];
  _speechEndpoint = speechEnd;
  _speechState = CuTitNewSpeechEnd();
  _endpointReason = nil;
  _lastMeterMs = 0.0;
  _lastLevelEmitMs = -kCuTitLevelIntervalMs;
  _resolve = resolve;
  _reject = reject;
  AVAudioSession *audio = [AVAudioSession sharedInstance];
  [audio requestRecordPermission:^(BOOL granted) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (self->_invalidated || ![self->_recordId isEqualToString:recordId]) return;
      if (!granted) {
        [self finish:nil error:@"E_RECORD_PERMISSION"];
        return;
      }
      NSString *name = [NSString stringWithFormat:@"cutit-record-%@.wav", NSUUID.UUID.UUIDString];
      NSURL *url = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:name]];
      NSError *error = nil;
      if (![audio setCategory:AVAudioSessionCategoryPlayAndRecord
                        mode:AVAudioSessionModeMeasurement
                     options:AVAudioSessionCategoryOptionDefaultToSpeaker
                       error:&error] || ![audio setActive:YES error:&error]) {
        [self finish:nil error:@"E_RECORD_FAILED"];
        return;
      }
      self->_recorder = [[AVAudioRecorder alloc] initWithURL:url settings:@{
        AVFormatIDKey: @(kAudioFormatLinearPCM), AVSampleRateKey: @16000,
        AVNumberOfChannelsKey: @1, AVLinearPCMBitDepthKey: @16,
        AVLinearPCMIsBigEndianKey: @NO, AVLinearPCMIsFloatKey: @NO
      } error:&error];
      self->_recorder.delegate = self;
      self->_recorder.meteringEnabled = YES;
      if (![self->_recorder recordForDuration:(speechEnd ? 8.0 : 60.0)]) {
        [self finish:nil error:@"E_RECORD_FAILED"];
        return;
      }
      NSTimeInterval meterInterval = speechEnd ? kCuTitMeterIntervalSec : kCuTitLevelTimerSec;
      __weak CuTitRecord *weakSelf = self;
      self->_speechTimer = [NSTimer scheduledTimerWithTimeInterval:meterInterval repeats:YES block:^(NSTimer *timer) {
        CuTitRecord *strongSelf = weakSelf;
        if (!strongSelf || strongSelf->_invalidated || ![strongSelf->_recordId isEqualToString:recordId] ||
            !strongSelf->_recorder.isRecording || strongSelf->_endpointReason) {
          [timer invalidate];
          return;
        }
        double nowMs = strongSelf->_recorder.currentTime * 1000.0;
        double deltaMs = nowMs - strongSelf->_lastMeterMs;
        strongSelf->_lastMeterMs = nowMs;
        if (deltaMs <= 0.0) return;
        BOOL needLevel = strongSelf->_observing && !strongSelf->_invalidated &&
            (nowMs - strongSelf->_lastLevelEmitMs >= kCuTitLevelIntervalMs);
        if (!speechEnd && !needLevel) return;
        [strongSelf->_recorder updateMeters];
        double rawDb = [strongSelf->_recorder averagePowerForChannel:0];
        if (needLevel) {
          strongSelf->_lastLevelEmitMs = nowMs;
          [strongSelf emitLevel:rawDb];
        }
        if (speechEnd) {
          // Do not claim acoustic evidence from a long interval with no meter sample.
          NSString *reason = nowMs >= 8000.0 ? CuTitSpeechLimit(&strongSelf->_speechState) :
            CuTitSpeechUpdate(&strongSelf->_speechState, rawDb, MIN(deltaMs, 100.0));
          if (reason) {
            strongSelf->_endpointReason = reason;
            [timer invalidate];
            strongSelf->_speechTimer = nil;
            [strongSelf->_recorder stop];
          }
        }
      }];
      started(@[]);
    });
  }];
}

RCT_EXPORT_METHOD(stop:(NSString *)recordId) {
  if (![_recordId isEqualToString:recordId]) return;
  if (_recorder) {
    if (_speechEndpoint && !_endpointReason) _endpointReason = @"manual";
    [_speechTimer invalidate];
    _speechTimer = nil;
    [_recorder stop];
  } else [self finish:nil error:@"E_RECORD_EMPTY"];
}

- (AVAudioFile *)openRecording:(NSString *)path {
  NSString *parent = path.stringByDeletingLastPathComponent.stringByResolvingSymlinksInPath;
  NSString *temp = NSTemporaryDirectory().stringByStandardizingPath.stringByResolvingSymlinksInPath;
  if (![parent isEqualToString:temp] || ![path.lastPathComponent hasPrefix:@"cutit-record-"]
      || ![path.pathExtension isEqualToString:@"wav"]) return nil;
  return [[AVAudioFile alloc] initForReading:[NSURL fileURLWithPath:path] error:nil];
}

- (AVAudioPCMBuffer *)read:(AVAudioFile *)file frames:(AVAudioFrameCount)frames {
  if (!file || !frames) return nil;
  AVAudioPCMBuffer *buffer = [[AVAudioPCMBuffer alloc] initWithPCMFormat:file.processingFormat frameCapacity:frames];
  return [file readIntoBuffer:buffer error:nil] ? buffer : nil;
}

- (void)audioRecorderDidFinishRecording:(AVAudioRecorder *)recorder successfully:(BOOL)success {
  if (_recorder != recorder) return;
  AVAudioFile *file = success ? [self openRecording:recorder.url.path] : nil;
  AVAudioPCMBuffer *buffer = [self read:file frames:(AVAudioFrameCount)file.length];
  const float *samples = buffer.floatChannelData ? buffer.floatChannelData[0] : NULL;
  if (!samples || !buffer.frameLength) {
    [self finish:nil error:@"E_RECORD_EMPTY"];
    return;
  }
  double squares = 0;
  float peak = 0;
  for (AVAudioFrameCount i = 0; i < buffer.frameLength; i++) {
    squares += samples[i] * samples[i];
    peak = MAX(peak, fabsf(samples[i]));
  }
  NSMutableDictionary *result = [@{
    @"path": recorder.url.path, @"sampleRate": @(file.processingFormat.sampleRate),
    @"channels": @1, @"bitsPerSample": @16, @"bytes": @(buffer.frameLength * 2),
    @"durationMs": @(1000.0 * buffer.frameLength / file.processingFormat.sampleRate),
    @"rms": @(sqrt(squares / buffer.frameLength)), @"peak": @(peak)
  } mutableCopy];
  if (_speechEndpoint) {
    result[@"endpointReason"] = _endpointReason ?: CuTitSpeechLimit(&_speechState);
    if (!_completedSpeechPaths) _completedSpeechPaths = [NSMutableSet set];
    [_completedSpeechPaths addObject:recorder.url.path];
  }
  [self finish:result error:nil];
}

RCT_EXPORT_METHOD(discard:(NSString *)path) {
  if ([self openRecording:path] && [[NSFileManager defaultManager] removeItemAtPath:path error:nil]) {
    [_completedSpeechPaths removeObject:path];
  }
}

- (void)invalidate {
  // Invalidation may precede a late JS discard. Delete only WAVs made for
  // this opt-in session/module; existing generic recorder behavior is unchanged.
  void (^clean)(void) = ^{
    self->_invalidated = YES;
    self->_speechInvalidated = YES;
    [self->_speechTimer invalidate];
    self->_speechTimer = nil;
    if (self->_speechEndpoint && self->_recordId) {
      NSURL *url = self->_recorder.url;
      self->_recorder.delegate = nil;
      [self->_recorder stop];
      self->_recorder = nil;
      self->_recordId = nil;
      self->_resolve = nil;
      self->_reject = nil;
      self->_speechEndpoint = NO;
      self->_endpointReason = nil;
      [[AVAudioSession sharedInstance] setActive:NO
                                    withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];
      if (url) [[NSFileManager defaultManager] removeItemAtURL:url error:nil];
    }
    for (NSString *path in [self->_completedSpeechPaths copy]) {
      [[NSFileManager defaultManager] removeItemAtPath:path error:nil];
    }
    [self->_completedSpeechPaths removeAllObjects];
  };
  if ([NSThread isMainThread]) clean();
  else dispatch_async(dispatch_get_main_queue(), clean);
  [super invalidate];
}

RCT_EXPORT_METHOD(samples:(NSString *)path resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  AVAudioFile *file = [self openRecording:path];
  AVAudioPCMBuffer *buffer = [self read:file frames:(AVAudioFrameCount)MIN(file.length, 64000)];
  const float *samples = buffer.floatChannelData ? buffer.floatChannelData[0] : NULL;
  if (!samples) {
    reject(@"E_RECORD_READ", @"Không thể đọc bản ghi.", nil);
    return;
  }
  NSMutableArray *values = [NSMutableArray arrayWithCapacity:buffer.frameLength];
  for (AVAudioFrameCount i = 0; i < buffer.frameLength; i++) {
    [values addObject:@((int)(samples[i] * 32768))];
  }
  resolve(values);
}
@end
