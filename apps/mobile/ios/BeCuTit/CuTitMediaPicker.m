#import <UIKit/UIKit.h>
#import <PhotosUI/PhotosUI.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <ImageIO/ImageIO.h>
#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>
#import <React/RCTInvalidating.h>
#import "CuTitSocialMediaFiles.h"
#import <math.h>

static NSDictionary *PrepareImage(NSURL *input, NSInteger maxEdge) {
  if (!input.isFileURL) return nil;
  // Bound original encoded size and dimensions before decoding. ImageIO
  // downsampling respects orientation and never exports source EXIF metadata.
  id originalSize=nil;
  if (![input getResourceValue:&originalSize forKey:NSURLFileSizeKey error:nil] || ![originalSize isKindOfClass:NSNumber.class] || [originalSize unsignedLongLongValue]==0 || [originalSize unsignedLongLongValue]>64ull*1024*1024) return nil;
  CGImageSourceRef source=CGImageSourceCreateWithURL((__bridge CFURLRef)input,(__bridge CFDictionaryRef)@{(__bridge id)kCGImageSourceShouldCache:@NO});
  if(!source)return nil;
  NSDictionary *properties=CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source,0,NULL));
  NSUInteger w=[properties[(__bridge id)kCGImagePropertyPixelWidth] unsignedIntegerValue], h=[properties[(__bridge id)kCGImagePropertyPixelHeight] unsignedIntegerValue];
  if(!w||!h||w>16384||h>16384){ CFRelease(source); return nil; }
  NSDictionary *options=@{(__bridge id)kCGImageSourceCreateThumbnailFromImageAlways:@YES,(__bridge id)kCGImageSourceCreateThumbnailWithTransform:@YES,(__bridge id)kCGImageSourceThumbnailMaxPixelSize:@(MIN((NSUInteger)maxEdge,MAX(w,h))),(__bridge id)kCGImageSourceShouldCacheImmediately:@YES};
  CGImageRef thumbnail=CGImageSourceCreateThumbnailAtIndex(source,0,(__bridge CFDictionaryRef)options); CFRelease(source);
  if(!thumbnail)return nil;
  NSUInteger width=CGImageGetWidth(thumbnail), height=CGImageGetHeight(thumbnail); NSData *jpeg=nil;
  for(CGFloat q=0.85;q>=0.24;q-=0.10) {
    NSMutableData *output=[NSMutableData data]; CGImageDestinationRef dest=CGImageDestinationCreateWithData((__bridge CFMutableDataRef)output,(__bridge CFStringRef)UTTypeJPEG.identifier,1,NULL);
    if(!dest)break; CGImageDestinationAddImage(dest,thumbnail,(__bridge CFDictionaryRef)@{(__bridge id)kCGImageDestinationLossyCompressionQuality:@(q)});
    BOOL ok=CGImageDestinationFinalize(dest); CFRelease(dest);
    if(ok&&output.length&&output.length<=CuTitSocialLimit(@"image/jpeg")){ jpeg=[output copy]; break; }
  }
  CGImageRelease(thumbnail); return jpeg&&width&&height&&width<=maxEdge&&height<=maxEdge ? @{@"data":jpeg,@"width":@(width),@"height":@(height)} : nil;
}
static NSData *ReadSelectedAudio(NSURL *url) {
  if(!url.isFileURL)return nil;
  NSFileHandle *file=[NSFileHandle fileHandleForReadingFromURL:url error:nil]; if(!file)return nil;
  NSMutableData *data=[NSMutableData data]; NSUInteger limit=3*1024*1024;
  @try { while(data.length<=limit) { NSData *part=[file readDataOfLength:MIN((NSUInteger)65536,limit+1-data.length)]; if(!part.length)break; [data appendData:part]; } }
  @catch (__unused NSException *e) { data=nil; }
  @finally { [file closeFile]; }
  return data.length&&data.length<=limit?data:nil;
}
static NSArray<NSNumber *> *Waveform(NSArray<NSNumber *> *samples) {
  if(!samples.count)return @[];
  NSUInteger count=MIN((NSUInteger)48,samples.count); NSMutableArray *result=[NSMutableArray arrayWithCapacity:count];
  for(NSUInteger i=0;i<count;i++){ NSUInteger start=i*samples.count/count,end=(i+1)*samples.count/count; NSInteger peak=0; for(NSUInteger j=start;j<end;j++)peak=MAX(peak,samples[j].integerValue); [result addObject:@(MIN(255,peak))]; } return result;
}

@interface CuTitMediaPicker : NSObject <RCTBridgeModule, RCTInvalidating, PHPickerViewControllerDelegate, UIDocumentPickerDelegate, AVAudioRecorderDelegate>
@end
@implementation CuTitMediaPicker {
  RCTPromiseResolveBlock _pickerResolve, _startResolve;
  RCTPromiseRejectBlock _pickerReject, _startReject;
  NSString *_pickerOwner, *_pickerID, *_recordOwner, *_recordID;
  UIViewController *_picker;
  NSInteger _imageMax;
  AVAudioRecorder *_recorder;
  NSURL *_recordURL;
  NSTimer *_meter;
  NSMutableArray<NSNumber *> *_amplitudes;
  BOOL _recordFinished, _recordOK, _invalid, _ownsAudioSession;
}
RCT_EXPORT_MODULE()
+ (BOOL)requiresMainQueueSetup { return NO; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }
- (instancetype)init {
  if ((self=[super init])) {
    NSNotificationCenter *center=NSNotificationCenter.defaultCenter;
    [center addObserver:self selector:@selector(background:) name:UIApplicationDidEnterBackgroundNotification object:nil];
    [center addObserver:self selector:@selector(interruption:) name:AVAudioSessionInterruptionNotification object:nil];
  } return self;
}
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; [_meter invalidate]; }
- (BOOL)current:(NSString *)owner { return !_invalid && owner.length && [CuTitSocialCurrentAccount() isEqual:owner]; }
- (BOOL)currentPicker:(NSString *)identifier owner:(NSString *)owner {
  __block BOOL valid=NO;
  void (^check)(void)=^{ valid=[self->_pickerID isEqual:identifier]&&[self current:owner]; };
  if(NSThread.isMainThread)check();else dispatch_sync(dispatch_get_main_queue(),check);
  return valid;
}
- (void)cleanup:(NSURL *)url owner:(NSString *)owner {
  // Internal captured-owner cleanup for the specific locally generated file only.
  if (url && owner.length) @try { [CuTitSocialMediaFiles.shared cleanupPickerURL:url owner:owner]; } @catch (__unused NSException *error) {}
}
- (void)finishPick:(NSString *)identifier result:(NSDictionary *)result error:(NSString *)error {
  if (![_pickerID isEqual:identifier]) return;
  RCTPromiseResolveBlock resolve=_pickerResolve; RCTPromiseRejectBlock reject=_pickerReject;
  _picker=nil; _pickerResolve=nil; _pickerReject=nil; _pickerID=nil; _pickerOwner=nil;
  if (error) { if(reject) reject(error,@"Could not prepare attachment",nil); } else if(resolve) resolve(result);
}
- (void)cancelPicker {
  if (!_pickerID) return;
  NSString *identifier=_pickerID;
  if ([_picker isKindOfClass:PHPickerViewController.class]) ((PHPickerViewController *)_picker).delegate=nil;
  if ([_picker isKindOfClass:UIDocumentPickerViewController.class]) ((UIDocumentPickerViewController *)_picker).delegate=nil;
  [_picker dismissViewControllerAnimated:NO completion:nil]; [self finishPick:identifier result:nil error:nil];
}
- (BOOL)beginPicker:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  NSString *owner=CuTitSocialCurrentAccount();
  @try {
    if (!_invalid && !_pickerID && !_recordID && owner && ![CuTitSocialMediaFiles.shared ownerHasConfirmedDeletion:owner] && RCTPresentedViewController().view.window) {
      _pickerOwner=owner; _pickerID=NSUUID.UUID.UUIDString; _pickerResolve=resolve; _pickerReject=reject; return YES;
    }
  } @catch (__unused NSException *e) {}
  reject(@"E_PICK_FAILED",@"Attachment picker unavailable",nil); return NO;
}
RCT_EXPORT_METHOD(pickImage:(NSInteger)maxEdge resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (![self beginPicker:resolve reject:reject]) return;
  _imageMax=MAX(320,MIN(1280,maxEdge));
  PHPickerConfiguration *configuration=[[PHPickerConfiguration alloc] init];
  configuration.filter=PHPickerFilter.imagesFilter; configuration.selectionLimit=1;
  // Only user-selected photo representation, no library-wide permission/read.
  configuration.preferredAssetRepresentationMode=PHPickerConfigurationAssetRepresentationModeCompatible;
  PHPickerViewController *picker=[[PHPickerViewController alloc] initWithConfiguration:configuration];
  picker.delegate=self; _picker=picker;
  [RCTPresentedViewController() presentViewController:picker animated:YES completion:nil];
}
- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)results {
  if(_picker!=picker||!_pickerID){ [picker dismissViewControllerAnimated:YES completion:nil]; return; }
  NSString *owner=_pickerOwner, *identifier=_pickerID; NSInteger maxEdge=_imageMax;
  [picker dismissViewControllerAnimated:YES completion:nil];
  if(!results.count){ [self finishPick:identifier result:nil error:nil]; return; }
  NSItemProvider *item=results.firstObject.itemProvider;
  if(![item hasItemConformingToTypeIdentifier:UTTypeImage.identifier]){ [self finishPick:identifier result:nil error:@"E_PICK_FAILED"]; return; }
  // The representation URL is valid only within this completion. Downsample
  // immediately into bounded JPEG data; no original copy persists in our cache.
  [item loadFileRepresentationForTypeIdentifier:UTTypeImage.identifier completionHandler:^(NSURL *url,NSError *error){
    NSDictionary *photo=nil;
    @autoreleasepool { if(!error&&url&&[self currentPicker:identifier owner:owner]) @try { photo=PrepareImage(url,maxEdge); } @catch (__unused NSException *e) {} }
    dispatch_async(dispatch_get_main_queue(),^{
      if (![self->_pickerID isEqual:identifier])return;
      if (![self current:owner]) { [self finishPick:identifier result:nil error:nil]; return; }
      if (!photo) { [self finishPick:identifier result:nil error:@"E_PICK_FAILED"]; return; }
      NSURL *target=nil;
      @try { target=[CuTitSocialMediaFiles.shared newPickerURLForOwner:owner mime:@"image/jpeg"]; NSData *data=photo[@"data"];
        [CuTitSocialMediaFiles.shared savePickerData:data URL:target owner:owner mime:@"image/jpeg"];
        [self finishPick:identifier result:@{@"uri":target.absoluteString,@"name":@"photo.jpg",@"type":@"image/jpeg",@"width":photo[@"width"],@"height":photo[@"height"],@"size":@(data.length)} error:nil];
      } @catch (__unused NSException *e) { [self cleanup:target owner:owner]; [self finishPick:identifier result:nil error:@"E_PICK_FAILED"]; }
    });
  }];
}
RCT_EXPORT_METHOD(pickVoiceFile:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if (![self beginPicker:resolve reject:reject]) return;
  UIDocumentPickerViewController *picker=[[UIDocumentPickerViewController alloc] initForOpeningContentTypes:@[UTTypeAudio] asCopy:YES];
  picker.delegate=self; picker.allowsMultipleSelection=NO; _picker=picker;
  [RCTPresentedViewController() presentViewController:picker animated:YES completion:nil];
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller { if(_picker==controller) [self finishPick:_pickerID result:nil error:nil]; }
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
  if (_picker!=controller||!_pickerID)return;
  NSString *identifier=_pickerID,*owner=_pickerOwner; NSURL *chosen=urls.firstObject;
  if (![self current:owner]||!chosen){ [self finishPick:identifier result:nil error:nil]; return; }
  // asCopy:YES returns the selected copy, not permission to enumerate any folder.
  // If a Files provider still requires a security-scoped handle, balance it once.
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
    BOOL access=NO; NSData *data=nil;
    if([self currentPicker:identifier owner:owner]) { access=[chosen startAccessingSecurityScopedResource]; @try { data=ReadSelectedAudio(chosen); } @finally { if(access)[chosen stopAccessingSecurityScopedResource]; } }
    dispatch_async(dispatch_get_main_queue(),^{
      if(![self->_pickerID isEqual:identifier])return;
      if(![self current:owner]){[self finishPick:identifier result:nil error:nil];return;}
      NSString *mime=data?CuTitSocialSniff(data):nil; NSURL *target=nil;
      @try {
        // iOS has real native M4A decoding/duration. Do not claim support for a
        // browser codec this native player can't verify, or relabel arbitrary bytes.
        if(![mime isEqual:@"audio/mp4"]){ [self finishPick:identifier result:nil error:@"E_PICK_UNSUPPORTED"]; return; }
        target=[CuTitSocialMediaFiles.shared newPickerURLForOwner:owner mime:mime];
        [CuTitSocialMediaFiles.shared savePickerData:data URL:target owner:owner mime:mime];
        AVURLAsset *asset=[AVURLAsset URLAssetWithURL:target options:@{AVURLAssetPreferPreciseDurationAndTimingKey:@YES}];
        [asset loadValuesAsynchronouslyForKeys:@[@"duration",@"tracks"] completionHandler:^{
          dispatch_async(dispatch_get_main_queue(),^{
            if(![self->_pickerID isEqual:identifier]||![self current:owner]){ [self cleanup:target owner:owner]; if([self->_pickerID isEqual:identifier])[self finishPick:identifier result:nil error:nil]; return; }
            BOOL loaded=[asset statusOfValueForKey:@"duration" error:nil]==AVKeyValueStatusLoaded&&[asset statusOfValueForKey:@"tracks" error:nil]==AVKeyValueStatusLoaded;
            double duration=loaded?CMTimeGetSeconds(asset.duration):0;
            BOOL valid=loaded&&isfinite(duration)&&duration>0&&duration<=120.0&&[asset tracksWithMediaType:AVMediaTypeAudio].count>0&&[asset tracksWithMediaType:AVMediaTypeVideo].count==0;
            if(!valid){[self cleanup:target owner:owner];[self finishPick:identifier result:nil error:@"E_PICK_FAILED"];return;}
            [self finishPick:identifier result:@{@"uri":target.absoluteString,@"name":CuTitSocialSafeName(chosen.lastPathComponent,mime),@"type":mime,@"size":@(data.length),@"durationMs":@((NSInteger)llround(duration*1000))} error:nil];
          });
        }];
      } @catch (__unused NSException *e) { [self cleanup:target owner:owner]; [self finishPick:identifier result:nil error:@"E_PICK_FAILED"]; }
    });
  });
}
- (void)releaseRecorderSession {
  [_meter invalidate]; _meter=nil;
  if(_ownsAudioSession){_ownsAudioSession=NO;[[AVAudioSession sharedInstance] setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];}
}
- (void)cancelRecord {
  if(!_recordID)return;
  RCTPromiseResolveBlock started=_startResolve; _startResolve=nil; _startReject=nil;
  NSString *owner=_recordOwner; NSURL *url=_recordURL;
  _recorder.delegate=nil; [_recorder stop]; _recorder=nil; [self releaseRecorderSession];
  _recordID=nil; _recordOwner=nil; _recordURL=nil; _amplitudes=nil; _recordFinished=NO; _recordOK=NO;
  [self cleanup:url owner:owner]; if(started)started(@NO);
}
- (void)failStart:(NSString *)code {
  RCTPromiseRejectBlock reject=_startReject; _startResolve=nil; _startReject=nil;
  [self cancelRecord]; if(reject)reject(code,@"Could not record voice",nil);
}
RCT_EXPORT_METHOD(startVoiceRecording:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSString *owner=CuTitSocialCurrentAccount();
  @try { if(_invalid||_recordID||_pickerID||!owner||[CuTitSocialMediaFiles.shared ownerHasConfirmedDeletion:owner]) { reject(@"E_RECORD_BUSY",@"Recorder unavailable",nil); return; } }
  @catch (__unused NSException *e){ reject(@"E_RECORD_FAILED",@"Recorder unavailable",nil); return; }
  _recordOwner=owner; _recordID=NSUUID.UUID.UUIDString; _startResolve=resolve; _startReject=reject;
  NSString *identifier=_recordID; AVAudioSession *audio=AVAudioSession.sharedInstance;
  [audio requestRecordPermission:^(BOOL granted){ dispatch_async(dispatch_get_main_queue(),^{
    if(![self->_recordID isEqual:identifier])return;
    if(!granted){[self failStart:@"E_RECORD_PERMISSION"];return;}
    if(![self current:owner]){[self cancelRecord];return;}
    @try {
      self->_recordURL=[CuTitSocialMediaFiles.shared newPickerURLForOwner:owner mime:@"audio/mp4"];
      NSError *error=nil;
      if(![audio setCategory:AVAudioSessionCategoryPlayAndRecord mode:AVAudioSessionModeDefault options:AVAudioSessionCategoryOptionDefaultToSpeaker error:&error]||![audio setActive:YES error:&error]) @throw [NSException exceptionWithName:@"Recorder" reason:@"Audio session unavailable" userInfo:nil];
      self->_ownsAudioSession=YES;
      self->_recorder=[[AVAudioRecorder alloc] initWithURL:self->_recordURL settings:@{AVFormatIDKey:@(kAudioFormatMPEG4AAC),AVSampleRateKey:@16000,AVNumberOfChannelsKey:@1,AVEncoderBitRateKey:@32000} error:&error];
      self->_recorder.delegate=self; self->_recorder.meteringEnabled=YES;
      self->_amplitudes=[NSMutableArray array];self->_recordFinished=NO;self->_recordOK=NO;
      if(!self->_recorder||![self->_recorder recordForDuration:120.0]) @throw [NSException exceptionWithName:@"Recorder" reason:@"Recorder unavailable" userInfo:nil];
      self->_meter=[NSTimer scheduledTimerWithTimeInterval:0.15 target:self selector:@selector(sampleMeter:) userInfo:nil repeats:YES];
      RCTPromiseResolveBlock done=self->_startResolve; self->_startResolve=nil;self->_startReject=nil; if(done)done(@YES);
    } @catch (__unused NSException *e) { [self failStart:@"E_RECORD_FAILED"]; }
  }); }];
}
- (void)sampleMeter:(NSTimer *)timer {
  if(!_recorder||!_recorder.isRecording)return;
  if(![self current:_recordOwner]){[self cancelRecord];return;}
  [_recorder updateMeters]; float db=[_recorder averagePowerForChannel:0];
  if(isfinite(db)&&_amplitudes.count<900) [_amplitudes addObject:@((NSInteger)llround(MAX(0.0,MIN(1.0,pow(10.0,db/20.0)))*255))];
}
- (void)audioRecorderDidFinishRecording:(AVAudioRecorder *)recorder successfully:(BOOL)flag {
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self audioRecorderDidFinishRecording:recorder successfully:flag];});return;}
  if(_recorder!=recorder)return; _recordFinished=YES;_recordOK=flag;[self releaseRecorderSession];
}
- (void)audioRecorderEncodeErrorDidOccur:(AVAudioRecorder *)recorder error:(NSError *)error {
  if(!NSThread.isMainThread){dispatch_async(dispatch_get_main_queue(),^{[self audioRecorderEncodeErrorDidOccur:recorder error:error];});return;}
  if(_recorder==recorder)[self cancelRecord];
}
RCT_EXPORT_METHOD(stopVoiceRecording:(BOOL)cancel resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  if(cancel){[self cancelRecord];resolve(nil);return;}
  if(!_recordID||!_recorder||![self current:_recordOwner]){[self cancelRecord];reject(@"E_NOT_RECORDING",@"Recorder unavailable",nil);return;}
  NSString *owner=_recordOwner; NSURL *url=_recordURL;
  if(!_recordFinished) { [_recorder stop]; } // AVAudioRecorder stop closes/flushes file; verify real bytes below.
  BOOL ok=!_recordFinished||_recordOK;
  NSArray *wave=Waveform(_amplitudes); _recorder.delegate=nil;_recorder=nil;[self releaseRecorderSession];
  _recordID=nil;_recordOwner=nil;_recordURL=nil;_amplitudes=nil;_recordFinished=NO;_recordOK=NO;
  @try {
    NSData *data=[CuTitSocialMediaFiles.shared readPickerURL:url owner:owner mime:@"audio/mp4" expectedSize:0];
    // AVAudioPlayer verifies actual playable file and duration, not elapsed UI timer.
    AVAudioPlayer *audio=[[AVAudioPlayer alloc] initWithContentsOfURL:url error:nil];double duration=audio.duration;
    if(!ok||!audio||!isfinite(duration)||duration<0.4||duration>120.0||![self current:owner]) @throw [NSException exceptionWithName:@"Recorder" reason:@"Invalid recording" userInfo:nil];
    resolve(@{@"uri":url.absoluteString,@"name":@"voice.m4a",@"type":@"audio/mp4",@"size":@(data.length),@"durationMs":@((NSInteger)llround(duration*1000)),@"waveform":wave});
  } @catch (__unused NSException *e) { [self cleanup:url owner:owner];reject(@"E_RECORD_SHORT",@"Recording unavailable",nil); }
}
RCT_EXPORT_METHOD(cleanup:(NSString *)uri) { NSString *owner=CuTitSocialCurrentAccount(); if(owner) [self cleanup:[NSURL URLWithString:uri] owner:owner]; }
- (void)background:(NSNotification *)notification { dispatch_async(dispatch_get_main_queue(),^{[self cancelPicker];[self cancelRecord];}); }
- (void)interruption:(NSNotification *)notification { if([notification.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue]==AVAudioSessionInterruptionTypeBegan) dispatch_async(dispatch_get_main_queue(),^{[self cancelRecord];}); }
- (void)invalidate {
  dispatch_async(dispatch_get_main_queue(),^{self->_invalid=YES;[self cancelPicker];[self cancelRecord];[NSNotificationCenter.defaultCenter removeObserver:self];});
}
@end
