#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>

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
  if (!source) {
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

- (void)speechSynthesizer:(AVSpeechSynthesizer *)synthesizer didFinishSpeechUtterance:(AVSpeechUtterance *)utterance {
  if (_utterance == utterance) [self finish:nil];
}

- (void)speechSynthesizer:(AVSpeechSynthesizer *)synthesizer didCancelSpeechUtterance:(AVSpeechUtterance *)utterance {
  if (_utterance == utterance) [self finish:@"interrupted"];
}
@end
