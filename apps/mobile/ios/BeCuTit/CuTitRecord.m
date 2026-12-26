#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>

@interface CuTitRecord : NSObject <RCTBridgeModule, AVAudioRecorderDelegate>
@end

@implementation CuTitRecord {
  AVAudioRecorder *_recorder;
  NSString *_recordId;
  RCTPromiseResolveBlock _resolve;
  RCTPromiseRejectBlock _reject;
}

RCT_EXPORT_MODULE()

- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

- (void)finish:(NSDictionary *)result error:(NSString *)error {
  RCTPromiseResolveBlock resolve = _resolve;
  RCTPromiseRejectBlock reject = _reject;
  NSURL *url = _recorder.url;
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
  if (_recordId) {
    reject(@"E_RECORD_BUSY", @"Micro đang được sử dụng.", nil);
    return;
  }
  _recordId = [recordId copy];
  _resolve = resolve;
  _reject = reject;
  AVAudioSession *audio = [AVAudioSession sharedInstance];
  [audio requestRecordPermission:^(BOOL granted) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (![self->_recordId isEqualToString:recordId]) return;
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
      if (![self->_recorder recordForDuration:60]) {
        [self finish:nil error:@"E_RECORD_FAILED"];
        return;
      }
      started(@[]);
    });
  }];
}

RCT_EXPORT_METHOD(stop:(NSString *)recordId) {
  if (![_recordId isEqualToString:recordId]) return;
  if (_recorder) [_recorder stop];
  else [self finish:nil error:@"E_RECORD_EMPTY"];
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
  [self finish:@{
    @"path": recorder.url.path, @"sampleRate": @(file.processingFormat.sampleRate),
    @"channels": @1, @"bitsPerSample": @16, @"bytes": @(buffer.frameLength * 2),
    @"durationMs": @(1000.0 * buffer.frameLength / file.processingFormat.sampleRate),
    @"rms": @(sqrt(squares / buffer.frameLength)), @"peak": @(peak)
  } error:nil];
}

RCT_EXPORT_METHOD(discard:(NSString *)path) {
  if ([self openRecording:path]) [[NSFileManager defaultManager] removeItemAtPath:path error:nil];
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
