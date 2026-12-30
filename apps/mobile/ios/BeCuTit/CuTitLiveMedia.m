#import "CuTitLiveMediaIO.h"
#import <React/RCTEventEmitter.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTViewManager.h>
#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>
#import <TargetConditionals.h>
#import <math.h>

// This candidate is built/type-checked in the app, but may register ONLY in the isolated
// Debug Simulator test build. Production activation requires separate real-device/provider/
// consent verification and explicit source review; it cannot be enabled by a release flag.
#if DEBUG && TARGET_OS_SIMULATOR && defined(CUTIT_IOS_LIVE_MEDIA_CI) && CUTIT_IOS_LIVE_MEDIA_CI
#define CUTIT_LIVE_REGISTER 1
#else
#define CUTIT_LIVE_REGISTER 0
#endif

static const NSUInteger MicSlots = 6;
static const AVAudioFrameCount MicCapacity = 8192;
static const NSUInteger PlaybackFrameLimit = 24000 * 10; // bounded 10s of actual PCM

@interface CuTitLiveInputPool : NSObject
- (nullable instancetype)initWithFormat:(AVAudioFormat *)format;
- (nullable AVAudioPCMBuffer *)take;
- (void)putBack:(AVAudioPCMBuffer *)buffer;
@end
@implementation CuTitLiveInputPool {
  NSLock *_lock;
  NSMutableArray<AVAudioPCMBuffer *> *_buffers;
}
- (instancetype)initWithFormat:(AVAudioFormat *)format {
  if ((self = [super init])) {
    _lock = [NSLock new];
    _buffers = [NSMutableArray new];
    for (NSUInteger i = 0; i < MicSlots; i++) {
      AVAudioPCMBuffer *b = [[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:MicCapacity];
      if (!b) return nil;
      [_buffers addObject:b];
    }
  }
  return self;
}
- (AVAudioPCMBuffer *)take {
  if (![_lock tryLock]) return nil;
  AVAudioPCMBuffer *buffer = _buffers.lastObject;
  if (buffer) [_buffers removeLastObject];
  [_lock unlock];
  return buffer;
}
- (void)putBack:(AVAudioPCMBuffer *)buffer {
  [_lock lock];
  if (_buffers.count < MicSlots) [_buffers addObject:buffer];
  [_lock unlock];
}
@end

@class CuTitLiveMedia;
@interface CuTitLiveCameraPreview : UIView
- (AVCaptureVideoPreviewLayer *)preview;
@end
static __weak CuTitLiveCameraPreview *ActivePreview;
static __weak CuTitLiveMedia *ActiveModule;

@interface CuTitLiveMedia : RCTEventEmitter <RCTBridgeModule, AVCaptureVideoDataOutputSampleBufferDelegate>
- (void)previewChanged:(CuTitLiveCameraPreview *)preview;
@end

@implementation CuTitLiveCameraPreview
+ (Class)layerClass { return AVCaptureVideoPreviewLayer.class; }
- (AVCaptureVideoPreviewLayer *)preview { return (AVCaptureVideoPreviewLayer *)self.layer; }
- (void)didMoveToWindow {
  [super didMoveToWindow];
  if (self.window) {
    if (ActivePreview != self) ActivePreview.preview.session = nil;
    ActivePreview = self;
    [ActiveModule previewChanged:self];
  } else {
    self.preview.session = nil;
    if (ActivePreview == self) {
      ActivePreview = nil;
      [ActiveModule previewChanged:self];
    }
  }
}
- (void)layoutSubviews {
  [super layoutSubviews];
  if (self.window && ActivePreview == self) [ActiveModule previewChanged:self];
}
@end

@interface CuTitLiveCameraViewManager : RCTViewManager
@end
@implementation CuTitLiveCameraViewManager
#if CUTIT_LIVE_REGISTER
RCT_EXPORT_MODULE(CuTitLiveCameraView)
#endif
+ (BOOL)requiresMainQueueSetup { return YES; }
- (UIView *)view {
  CuTitLiveCameraPreview *view = [CuTitLiveCameraPreview new];
  view.preview.videoGravity = AVLayerVideoGravityResizeAspectFill;
  return view;
}
@end

@implementation CuTitLiveMedia {
  CuTitLiveGeneration *_micGate, *_cameraGate, *_playGate;
  dispatch_queue_t _micQueue, _cameraQueue;
  BOOL _observing, _closed, _tapInstalled, _playerPrepared, _playing, _startingAudio;
  uint64_t _micGeneration, _playGeneration, _cameraGeneration;
  AVAudioEngine *_engine;
  AVAudioPlayerNode *_player;
  AVAudioFormat *_micFormat;
  NSUInteger _queuedFrames;
  AVAudioSessionCategory _previousCategory;
  AVAudioSessionMode _previousMode;
  AVAudioSessionCategoryOptions _previousOptions;
  BOOL _ownsAudioSession;

  // Camera state is owned only by serial cameraQueue. Published preview/promise by main.
  AVCaptureSession *_cameraSession;
  AVCaptureVideoDataOutput *_cameraOutput;
  CIContext *_frameContext;
  uint64_t _cameraQueueGeneration;
  BOOL _cameraQueueFront, _cameraFront;
  CFTimeInterval _lastFrame;
  AVCaptureSession *_visibleSession;
  AVCaptureVideoOrientation _orientation;
  RCTPromiseResolveBlock _cameraResolve;
  RCTPromiseRejectBlock _cameraReject;
}

#if CUTIT_LIVE_REGISTER
RCT_EXPORT_MODULE(CuTitLiveMedia)
#endif
+ (BOOL)requiresMainQueueSetup { return YES; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

- (instancetype)init {
  if ((self = [super init])) {
    _micGate = [CuTitLiveGeneration new];
    _cameraGate = [CuTitLiveGeneration new];
    _playGate = [CuTitLiveGeneration new];
    _micQueue = dispatch_queue_create("vn.edu.uit.becutit.live.mic", DISPATCH_QUEUE_SERIAL);
    _cameraQueue = dispatch_queue_create("vn.edu.uit.becutit.live.camera", DISPATCH_QUEUE_SERIAL);
    _orientation = AVCaptureVideoOrientationPortrait;
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    [center addObserver:self selector:@selector(onBackground:) name:UIApplicationDidEnterBackgroundNotification object:nil];
    [center addObserver:self selector:@selector(onAudioInterruption:) name:AVAudioSessionInterruptionNotification object:nil];
    [center addObserver:self selector:@selector(onAudioReset:) name:AVAudioSessionMediaServicesWereResetNotification object:nil];
    [center addObserver:self selector:@selector(onAudioConfiguration:) name:AVAudioEngineConfigurationChangeNotification object:nil];
    [center addObserver:self selector:@selector(onCameraInterruption:) name:AVCaptureSessionWasInterruptedNotification object:nil];
    [center addObserver:self selector:@selector(onCameraInterruption:) name:AVCaptureSessionRuntimeErrorNotification object:nil];
  }
  return self;
}
- (NSArray<NSString *> *)supportedEvents {
  return @[@"liveAudioChunk", @"liveVideoFrame", @"liveCameraError", @"livePlaybackState", @"liveAudioError"];
}
- (BOOL)ready {
  return !_closed && _observing && ActiveModule == self &&
      UIApplication.sharedApplication.applicationState == UIApplicationStateActive;
}
- (void)startObserving {
  if (_closed) return;
  CuTitLiveMedia *previous = ActiveModule;
  if (previous && previous != self) {
    previous->_observing = NO;
    [previous haltHardware]; // old bridge cannot continue or later detach new owner's preview
  }
  ActiveModule = self; _observing = YES;
}
- (void)stopObserving {
  [_micGate stop]; [_cameraGate stop]; [_playGate stop];
  void (^stop)(void) = ^{ self->_observing = NO; [self haltHardware]; };
  if (NSThread.isMainThread) stop(); else dispatch_async(dispatch_get_main_queue(), stop);
}
- (void)emit:(NSString *)event body:(NSDictionary *)body {
  if ([self ready]) [self sendEventWithName:event body:body];
}
- (void)setPlaying:(BOOL)value {
  if (_playing == value) return;
  _playing = value;
  [self emit:@"livePlaybackState" body:@{@"playing":@(value)}];
}
- (void)haltHardware {
  [self stopMicInternal];
  [self stopCameraInternal:NO];
  [self disposePlayerInternal];
}
- (void)audioFailure:(uint64_t)generation {
  if (_closed || (generation && ![_micGate isCurrent:generation])) return;
  BOOL wasLive = _tapInstalled || _playerPrepared || _engine != nil;
  [self haltHardware];
  if (wasLive) [self emit:@"liveAudioError" body:@{}];
}
- (void)onBackground:(NSNotification *)note {
  [_micGate stop]; [_cameraGate stop]; [_playGate stop];
  if (NSThread.isMainThread) [self haltHardware];
  else dispatch_async(dispatch_get_main_queue(), ^{ [self haltHardware]; });
}
- (void)onAudioInterruption:(NSNotification *)note {
  if ([note.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] != AVAudioSessionInterruptionTypeBegan) return;
  [_micGate stop]; [_cameraGate stop]; [_playGate stop];
  if (NSThread.isMainThread) [self audioFailure:0];
  else dispatch_async(dispatch_get_main_queue(), ^{ [self audioFailure:0]; });
}
- (void)onAudioReset:(NSNotification *)note {
  [_micGate stop]; [_cameraGate stop]; [_playGate stop];
  if (NSThread.isMainThread) [self audioFailure:0];
  else dispatch_async(dispatch_get_main_queue(), ^{ [self audioFailure:0]; });
}
- (void)onAudioConfiguration:(NSNotification *)note {
  AVAudioEngine *changed = note.object;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->_engine != changed || self->_startingAudio) return;
    if (!changed.isRunning || (self->_tapInstalled &&
        ![[changed.inputNode outputFormatForBus:0] isEqual:self->_micFormat])) [self audioFailure:0];
  });
}
- (void)onCameraInterruption:(NSNotification *)note {
  AVCaptureSession *session = note.object;
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->_visibleSession == session) [self stopCameraInternal:YES];
  });
}

// OS authorization is independent of the JS account/consent gate. Permission only;
// this method never opens a camera/mic, allocates a provider session, or sends data.
RCT_EXPORT_METHOD(requestPermission:(NSString *)kind resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  if (![self ready] || !([kind isEqual:@"mic"] || [kind isEqual:@"camera"])) { resolve(@NO); return; }
  AVMediaType type = [kind isEqual:@"mic"] ? AVMediaTypeAudio : AVMediaTypeVideo;
  AVAuthorizationStatus status = [AVCaptureDevice authorizationStatusForMediaType:type];
  if (status != AVAuthorizationStatusNotDetermined) {
    resolve(@(status == AVAuthorizationStatusAuthorized)); return;
  }
  [AVCaptureDevice requestAccessForMediaType:type completionHandler:^(BOOL granted) {
    dispatch_async(dispatch_get_main_queue(), ^{
      resolve(@(granted && !self->_closed && self->_observing &&
                [AVCaptureDevice authorizationStatusForMediaType:type] == AVAuthorizationStatusAuthorized));
    });
  }];
}

- (BOOL)openAudio {
  if (_engine) return _engine.isRunning;
  AVAudioSession *session = AVAudioSession.sharedInstance;
  _previousCategory = session.category; _previousMode = session.mode; _previousOptions = session.categoryOptions;
  NSError *error = nil;
  if (![session setCategory:AVAudioSessionCategoryPlayAndRecord mode:AVAudioSessionModeVoiceChat
                    options:AVAudioSessionCategoryOptionDefaultToSpeaker | AVAudioSessionCategoryOptionAllowBluetooth
                      error:&error]) return NO;
  _ownsAudioSession = YES;
  if (![session setActive:YES error:&error]) { [self closeAudio]; return NO; }
  AVAudioEngine *engine = [AVAudioEngine new];
  @try {
    // Real voice-processing I/O for duplex speech/echo cancellation, no synthetic fallback.
    if (![engine.inputNode setVoiceProcessingEnabled:YES error:&error]) { [self closeAudio]; return NO; }
    AVAudioPlayerNode *player = [AVAudioPlayerNode new];
    AVAudioFormat *format = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:24000 channels:1];
    [engine attachNode:player];
    [engine connect:player to:engine.mainMixerNode format:format];
    _engine = engine; _player = player;
    [engine prepare];
  } @catch (__unused NSException *exception) { [self closeAudio]; return NO; }
  return YES;
}
- (void)closeAudio {
  AVAudioEngine *engine = _engine;
  _engine = nil;
  _player = nil;
  @try { [engine stop]; } @catch (__unused NSException *exception) { }
  if (_ownsAudioSession) {
    _ownsAudioSession = NO;
    AVAudioSession *session = AVAudioSession.sharedInstance;
    // Other app audio modules can take over; don't deactivate/reconfigure a different category.
    if ([session.category isEqual:AVAudioSessionCategoryPlayAndRecord] &&
        [session.mode isEqual:AVAudioSessionModeVoiceChat]) {
      [session setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];
      if (_previousCategory && _previousMode) {
        [session setCategory:_previousCategory mode:_previousMode options:_previousOptions error:nil];
      }
    }
  }
  _previousCategory = nil; _previousMode = nil;
}

RCT_EXPORT_METHOD(preparePlayer) {
  // Defer audio-session activation until the mic's actual authorization/foreground is checked.
  if ([self ready]) _playerPrepared = YES;
}

RCT_EXPORT_METHOD(startMic:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (![self ready] || [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio] != AVAuthorizationStatusAuthorized) {
    reject(@"E_MIC_PERMISSION", @"Microphone not authorized or inactive", nil); return;
  }
  if (_tapInstalled && _engine.isRunning && [_micGate isCurrent:_micGeneration]) { resolve(@YES); return; }
  if (_tapInstalled) {
    [self haltHardware];
    reject(@"E_MIC_CANCELLED", @"Microphone stopped", nil); return;
  }
  _startingAudio = YES;
  if (!_engine && ![self openAudio]) {
    _startingAudio = NO; reject(@"E_MIC_UNSUPPORTED", @"Actual duplex audio unavailable", nil); return;
  }
  AVAudioInputNode *input = nil;
  AVAudioFormat *inputFormat = nil;
  CuTitLiveMicConverter *converter = nil;
  CuTitLiveInputPool *pool = nil;
  @try {
    input = _engine.inputNode;
    inputFormat = [input outputFormatForBus:0];
    converter = [[CuTitLiveMicConverter alloc] initWithInputFormat:inputFormat];
    pool = converter ? [[CuTitLiveInputPool alloc] initWithFormat:inputFormat] : nil;
  } @catch (__unused NSException *exception) { }

  if (!pool || !_engine) {
    [self disposePlayerInternal]; _startingAudio = NO;
    reject(@"E_MIC_UNSUPPORTED", @"Actual audio input format unavailable", nil); return;
  }
  CuTitLiveGeneration *gate = _micGate;
  uint64_t generation = [gate begin];
  _micGeneration = generation; _micFormat = inputFormat;
  dispatch_queue_t workQueue = _micQueue;
  __weak CuTitLiveMedia *weakSelf = self;
  AVAudioFrameCount frames = (AVAudioFrameCount)MIN(MicCapacity, MAX(512, lround(inputFormat.sampleRate * 0.064)));
  @try {
    [input installTapOnBus:0 bufferSize:frames format:inputFormat block:^(AVAudioPCMBuffer *buffer, AVAudioTime *when) {
      if (![gate reserve:generation limit:MicSlots]) return;
      AVAudioPCMBuffer *copy = [pool take];
      if (!copy) { [gate finish:generation]; return; }
      if (!CuTitLiveCopyPCMFrames(buffer, 0, buffer.frameLength, copy)) {
        [pool putBack:copy]; [gate finish:generation];
        dispatch_async(dispatch_get_main_queue(), ^{ [weakSelf audioFailure:generation]; });
        return;
      }
      dispatch_async(workQueue, ^{
        @autoreleasepool {
          if (![gate isCurrent:generation]) { [pool putBack:copy]; [gate finish:generation]; return; }
          double rms = 0; NSError *error = nil;
          NSData *pcm = [converter convert:copy rms:&rms error:&error];
          [pool putBack:copy];
          NSString *data = pcm.length ? [pcm base64EncodedStringWithOptions:0] : nil;
          if (error || !pcm) {
            [gate finish:generation];
            dispatch_async(dispatch_get_main_queue(), ^{ [weakSelf audioFailure:generation]; });
          } else if (data.length) {
            dispatch_async(dispatch_get_main_queue(), ^{
              if ([gate isCurrent:generation]) [weakSelf emit:@"liveAudioChunk" body:@{@"data":data, @"rms":@(rms)}];
              [gate finish:generation];
            });
          } else [gate finish:generation];
        }
      });
    }];
    _tapInstalled = YES;
    NSError *error = nil;
    if (!_engine.isRunning && ![_engine startAndReturnError:&error]) {
      [self haltHardware]; _startingAudio = NO;
      reject(@"E_MIC_FAILED", @"Actual microphone start failed", nil); return;
    }
  } @catch (__unused NSException *exception) {
    [self haltHardware]; _startingAudio = NO;
    reject(@"E_MIC_FAILED", @"Actual microphone start failed", nil); return;
  }
  _startingAudio = NO;
  if (![self ready] || !_engine.isRunning || ![gate isCurrent:generation]) {
    [self haltHardware]; reject(@"E_MIC_CANCELLED", @"Microphone stopped", nil); return;
  }
  resolve(@YES);
}

- (void)stopMicInternal {
  [_micGate stop]; _micGeneration = 0; _micFormat = nil;
  if (_tapInstalled) {
    _tapInstalled = NO;
    @try { [_engine.inputNode removeTapOnBus:0]; }
    @catch (__unused NSException *exception) { [self closeAudio]; }
  }
  if (!_playerPrepared) [self closeAudio];
}
RCT_EXPORT_METHOD(stopMic) { [self stopMicInternal]; }

RCT_EXPORT_METHOD(enqueuePcm:(NSString *)base64) {
  if (![self ready] || !_playerPrepared || !_engine.isRunning || !_player) return;
  AVAudioPCMBuffer *buffer = CuTitLivePlaybackBuffer(base64);
  if (!buffer || buffer.frameLength > PlaybackFrameLimit - MIN(_queuedFrames, PlaybackFrameLimit)) {
    [self audioFailure:0]; return;
  }
  if (!_queuedFrames) _playGeneration = [_playGate begin];
  uint64_t generation = _playGeneration;
  AVAudioFrameCount frames = buffer.frameLength;
  AVAudioPlayerNode *player = _player;
  _queuedFrames += frames;
  __weak CuTitLiveMedia *weakSelf = self;
  __weak AVAudioPlayerNode *weakPlayer = player;
  @try {
    [player scheduleBuffer:buffer atTime:nil options:0 completionCallbackType:AVAudioPlayerNodeCompletionDataPlayedBack
        completionHandler:^(__unused AVAudioPlayerNodeCompletionCallbackType type) {
      dispatch_async(dispatch_get_main_queue(), ^{
        CuTitLiveMedia *strongSelf = weakSelf;
        if (!strongSelf || ![strongSelf->_playGate isCurrent:generation] || strongSelf->_player != weakPlayer) return;
        strongSelf->_queuedFrames -= MIN(strongSelf->_queuedFrames, frames);
        if (!strongSelf->_queuedFrames) {
          [strongSelf->_playGate stop];
          [strongSelf setPlaying:NO];
        }
      });
    }];
    if (!player.isPlaying) [player play];
    [self setPlaying:player.isPlaying];
    if (!player.isPlaying) [self audioFailure:0];
  } @catch (__unused NSException *exception) { [self audioFailure:0]; }
}
- (void)stopPlaybackInternal {
  [_playGate stop]; _playGeneration = 0; _queuedFrames = 0;
  @try { [_player stop]; }
  @catch (__unused NSException *exception) { [self closeAudio]; }
  [self setPlaying:NO];
}
RCT_EXPORT_METHOD(stopPlayback) { [self stopPlaybackInternal]; }
- (void)disposePlayerInternal {
  [self stopPlaybackInternal];
  _playerPrepared = NO;
  if (!_tapInstalled) [self closeAudio];
}
RCT_EXPORT_METHOD(disposePlayer) { [self disposePlayerInternal]; }

- (AVCaptureVideoOrientation)previewOrientation:(CuTitLiveCameraPreview *)preview {
  switch (preview.window.windowScene.interfaceOrientation) {
    case UIInterfaceOrientationLandscapeLeft: return AVCaptureVideoOrientationLandscapeLeft;
    case UIInterfaceOrientationLandscapeRight: return AVCaptureVideoOrientationLandscapeRight;
    case UIInterfaceOrientationPortraitUpsideDown: return AVCaptureVideoOrientationPortraitUpsideDown;
    default: return AVCaptureVideoOrientationPortrait;
  }
}
- (void)previewChanged:(CuTitLiveCameraPreview *)preview {
  if (_closed || !_cameraGeneration || ActiveModule != self) return;
  if (!ActivePreview.window) {
    if (_visibleSession) [self stopCameraInternal:YES];
    return;
  }
  if (preview != ActivePreview) return;
  AVCaptureVideoOrientation orientation = [self previewOrientation:preview];
  AVCaptureVideoPreviewLayer *layer = preview.preview;
  if (layer.session != _visibleSession) layer.session = _visibleSession;
  AVCaptureConnection *connection = layer.connection;
  if (connection.isVideoOrientationSupported) connection.videoOrientation = orientation;
  if (connection.isVideoMirroringSupported) {
    connection.automaticallyAdjustsVideoMirroring = NO;
    connection.videoMirrored = _cameraFront;
  }
  if (_orientation != orientation) {
    _orientation = orientation;
    uint64_t generation = _cameraGeneration;
    dispatch_async(_cameraQueue, ^{
      if (![self->_cameraGate isCurrent:generation] || self->_cameraQueueGeneration != generation) return;
      AVCaptureConnection *outputConnection = [self->_cameraOutput connectionWithMediaType:AVMediaTypeVideo];
      if (outputConnection.isVideoOrientationSupported) outputConnection.videoOrientation = orientation;
    });
  }
}
- (void)closeCameraQueue {
  [_cameraOutput setSampleBufferDelegate:nil queue:NULL];
  @try { [_cameraSession stopRunning]; } @catch (__unused NSException *exception) { }
  _cameraOutput = nil; _cameraSession = nil; _frameContext = nil;
  _cameraQueueGeneration = 0; _lastFrame = 0;
}
- (void)stopCameraInternal:(BOOL)notify {
  [_cameraGate stop]; _cameraGeneration = 0;
  RCTPromiseRejectBlock reject = _cameraReject;
  _cameraReject = nil; _cameraResolve = nil;
  if (_visibleSession && ActivePreview.preview.session == _visibleSession) ActivePreview.preview.session = nil;
  _visibleSession = nil;
  if (reject) reject(@"E_CAMERA_CANCELLED", @"Camera stopped", nil);
  dispatch_async(_cameraQueue, ^{ [self closeCameraQueue]; });
  if (notify) [self emit:@"liveCameraError" body:@{}];
}
RCT_EXPORT_METHOD(stopCamera) { [self stopCameraInternal:NO]; }

- (void)cameraFailed:(uint64_t)generation {
  if (![_cameraGate isCurrent:generation]) return;
  RCTPromiseRejectBlock reject = _cameraReject;
  _cameraReject = nil; _cameraResolve = nil;
  [self stopCameraInternal:reject == nil];
  if (reject) reject(@"E_CAMERA_FAILED", @"Actual camera unavailable", nil);
}
- (void)awaitPreview:(uint64_t)generation front:(BOOL)front remaining:(NSUInteger)remaining {
  if (![_cameraGate isCurrent:generation]) return;
  if (![self ready]) { [self cameraFailed:generation]; return; }
  if (!ActivePreview.window) {
    if (!remaining) { [self cameraFailed:generation]; return; }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 30 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
      [self awaitPreview:generation front:front remaining:remaining-1];
    });
    return;
  }
  AVCaptureVideoOrientation orientation = [self previewOrientation:ActivePreview];
  _orientation = orientation;
  dispatch_async(_cameraQueue, ^{ [self openCameraQueue:generation front:front orientation:orientation]; });
}
RCT_EXPORT_METHOD(startCamera:(BOOL)front resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  if (![self ready] || [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeVideo] != AVAuthorizationStatusAuthorized) {
    reject(@"E_CAMERA_PERMISSION", @"Camera not authorized or inactive", nil); return;
  }
  [self stopCameraInternal:NO];
  uint64_t generation = [_cameraGate begin]; _cameraGeneration = generation;
  _cameraFront = front; _cameraResolve = [resolve copy]; _cameraReject = [reject copy];
  // Do not capture an invisible camera: allow a bounded actual React preview mount.
  [self awaitPreview:generation front:front remaining:20];
}
- (void)openCameraQueue:(uint64_t)generation front:(BOOL)front orientation:(AVCaptureVideoOrientation)orientation {
  [self closeCameraQueue];
  if (![_cameraGate isCurrent:generation]) return;
  @try {
  AVCaptureDevicePosition position = front ? AVCaptureDevicePositionFront : AVCaptureDevicePositionBack;
  AVCaptureDevice *device = [AVCaptureDevice defaultDeviceWithDeviceType:AVCaptureDeviceTypeBuiltInWideAngleCamera
                                                                  mediaType:AVMediaTypeVideo position:position];
  NSError *error = nil;
  AVCaptureDeviceInput *input = device ? [AVCaptureDeviceInput deviceInputWithDevice:device error:&error] : nil;
  AVCaptureSession *session = [AVCaptureSession new];
  AVCaptureVideoDataOutput *output = [AVCaptureVideoDataOutput new];
  if (!input || error || ![session canAddInput:input]) {
    dispatch_async(dispatch_get_main_queue(), ^{ [self cameraFailed:generation]; }); return;
  }
  [session beginConfiguration];
  if ([session canSetSessionPreset:AVCaptureSessionPreset640x480]) session.sessionPreset = AVCaptureSessionPreset640x480;
  [session addInput:input];
  if (![session canAddOutput:output]) {
    [session commitConfiguration];
    dispatch_async(dispatch_get_main_queue(), ^{ [self cameraFailed:generation]; }); return;
  }
  [session addOutput:output];
  output.alwaysDiscardsLateVideoFrames = YES;
  if (![output.availableVideoCVPixelFormatTypes containsObject:@(kCVPixelFormatType_32BGRA)]) {
    [session commitConfiguration];
    dispatch_async(dispatch_get_main_queue(), ^{ [self cameraFailed:generation]; }); return;
  }
  output.videoSettings = @{(NSString *)kCVPixelBufferPixelFormatTypeKey:@(kCVPixelFormatType_32BGRA)};
  AVCaptureConnection *connection = [output connectionWithMediaType:AVMediaTypeVideo];
  if (!connection || !connection.isVideoOrientationSupported) {
    [session commitConfiguration];
    dispatch_async(dispatch_get_main_queue(), ^{ [self cameraFailed:generation]; }); return;
  }
  connection.videoOrientation = orientation;
  // Captured frames are physically oriented by AVCaptureVideoDataOutput. Front mirror
  // is performed exactly once by the shared JPEG helper; preview mirrors separately.
  if (connection.isVideoMirroringSupported) {
    connection.automaticallyAdjustsVideoMirroring = NO; connection.videoMirrored = NO;
  }
  [output setSampleBufferDelegate:self queue:_cameraQueue];
  [session commitConfiguration];
  _cameraSession = session; _cameraOutput = output; _frameContext = [CIContext contextWithOptions:nil];
  _cameraQueueGeneration = generation; _cameraQueueFront = front; _lastFrame = 0;
  if ([_cameraGate isCurrent:generation]) [session startRunning];
  if (!session.isRunning || ![_cameraGate isCurrent:generation]) {
    [self closeCameraQueue];
    dispatch_async(dispatch_get_main_queue(), ^{ [self cameraFailed:generation]; }); return;
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    if (![self->_cameraGate isCurrent:generation]) return;
    if (![self ready] || !session.isRunning || !ActivePreview.window || !self->_cameraResolve) {
      [self cameraFailed:generation]; return;
    }
    self->_visibleSession = session;
    [self previewChanged:ActivePreview];
    RCTPromiseResolveBlock resolve = self->_cameraResolve;
    self->_cameraResolve = nil; self->_cameraReject = nil;
    if (ActivePreview.preview.session != session) { [self stopCameraInternal:YES]; resolve(@NO); return; }
    resolve(@YES);
  });
  } @catch (__unused NSException *exception) {
    [self closeCameraQueue];
    dispatch_async(dispatch_get_main_queue(), ^{ [self cameraFailed:generation]; });
  }
}

- (void)captureOutput:(AVCaptureOutput *)output didOutputSampleBuffer:(CMSampleBufferRef)sampleBuffer
       fromConnection:(AVCaptureConnection *)connection {
  uint64_t generation = _cameraQueueGeneration;
  if (output != _cameraOutput || ![_cameraGate isCurrent:generation]) return;
  CFTimeInterval now = CACurrentMediaTime();
  if (now - _lastFrame < 0.95 || ![_cameraGate reserve:generation limit:1]) return;
  _lastFrame = now;
  @autoreleasepool {
    CVPixelBufferRef pixels = CMSampleBufferGetImageBuffer(sampleBuffer);
    NSData *jpeg = pixels ? CuTitLiveJPEG(pixels, _cameraQueueFront, _frameContext) : nil;
    NSString *data = jpeg.length ? [jpeg base64EncodedStringWithOptions:0] : nil;
    if (!data.length) { [_cameraGate finish:generation]; return; }
    dispatch_async(dispatch_get_main_queue(), ^{
      if ([self->_cameraGate isCurrent:generation] && self->_visibleSession &&
          ActivePreview.window && ActivePreview.preview.session == self->_visibleSession)
        [self emit:@"liveVideoFrame" body:@{@"data":data}];
      [self->_cameraGate finish:generation];
    });
  }
}

- (void)invalidate {
  // Immediately fence captured work even when bridge invalidation originates off main.
  [_micGate stop]; [_cameraGate stop]; [_playGate stop];
  void (^clean)(void) = ^{
    self->_closed = YES; self->_observing = NO;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [self haltHardware];
    if (ActiveModule == self) ActiveModule = nil;
  };
  if (NSThread.isMainThread) clean(); else dispatch_async(dispatch_get_main_queue(), clean);
  [super invalidate];
}
@end
