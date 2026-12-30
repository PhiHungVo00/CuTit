#import "CuTitLiveMediaIO.h"
#import <UIKit/UIKit.h>
#import <ImageIO/ImageIO.h>
#import <math.h>
#import <string.h>

static const NSUInteger MaxPCMBase64 = 512000;
static const NSUInteger MaxJPEGBytes = 192 * 1024;
static const AVAudioFrameCount MaxInputFrames = 8192;

@implementation CuTitLiveGeneration {
  NSLock *_lock;
  uint64_t _generation;
  NSUInteger _pending;
  BOOL _active;
}
- (instancetype)init {
  if ((self = [super init])) _lock = [NSLock new];
  return self;
}
- (uint64_t)begin {
  [_lock lock]; _generation++; _active = YES; _pending = 0;
  uint64_t result = _generation;
  [_lock unlock]; return result;
}
- (void)stop {
  [_lock lock]; _generation++; _active = NO; _pending = 0; [_lock unlock];
}
- (BOOL)isCurrent:(uint64_t)generation {
  [_lock lock]; BOOL current = _active && _generation == generation; [_lock unlock]; return current;
}
- (BOOL)reserve:(uint64_t)generation limit:(NSUInteger)limit {
  // Real audio tap should not wait for bookkeeping.
  if (![_lock tryLock]) return NO;
  BOOL accepted = _active && _generation == generation && _pending < limit;
  if (accepted) _pending++;
  [_lock unlock]; return accepted;
}
- (void)finish:(uint64_t)generation {
  [_lock lock]; if (_active && _generation == generation && _pending) _pending--; [_lock unlock];
}
@end

BOOL CuTitLiveCopyPCMFrames(AVAudioPCMBuffer *source, AVAudioFramePosition offset,
                            AVAudioFrameCount count, AVAudioPCMBuffer *destination) {
  if (!source || !destination || ![source.format isEqual:destination.format] ||
      offset < 0 || offset > source.frameLength || !count ||
      count > source.frameLength - offset || count > destination.frameCapacity) return NO;
  UInt32 stride = source.format.streamDescription->mBytesPerFrame;
  if (!stride || stride > 64) return NO;
  const AudioBufferList *src = source.audioBufferList;
  destination.frameLength = count;
  AudioBufferList *dst = destination.mutableAudioBufferList;
  if (src->mNumberBuffers != dst->mNumberBuffers || !src->mNumberBuffers ||
      src->mNumberBuffers > 8) return NO;
  size_t begin = (size_t)offset * stride, length = (size_t)count * stride;
  for (UInt32 i = 0; i < src->mNumberBuffers; i++) {
    AudioBuffer a = src->mBuffers[i], b = dst->mBuffers[i];
    if (!a.mData || !b.mData || begin > a.mDataByteSize ||
        length > a.mDataByteSize - begin || length > b.mDataByteSize) return NO;
    memcpy(b.mData, (const uint8_t *)a.mData + begin, length);
  }
  return YES;
}

static NSError *ConversionError(void) {
  return [NSError errorWithDomain:@"CuTitLiveMedia" code:1 userInfo:nil];
}
@implementation CuTitLiveMicConverter {
  AVAudioFormat *_input, *_output;
  AVAudioConverter *_converter;
}
- (instancetype)initWithInputFormat:(AVAudioFormat *)format {
  if (!format || !isfinite(format.sampleRate) || format.sampleRate < 8000 ||
      format.sampleRate > 192000 || format.channelCount < 1 || format.channelCount > 8 ||
      !format.streamDescription->mBytesPerFrame) return nil;
  if ((self = [super init])) {
    _input = format;
    _output = [[AVAudioFormat alloc] initWithCommonFormat:AVAudioPCMFormatInt16
                                               sampleRate:16000 channels:1 interleaved:YES];
    _converter = [[AVAudioConverter alloc] initFromFormat:_input toFormat:_output];
    if (!_converter) return nil;
    _converter.primeMethod = AVAudioConverterPrimeMethod_None;
  }
  return self;
}
- (NSData *)convert:(AVAudioPCMBuffer *)input rms:(double *)rms error:(NSError **)error {
  if (!rms || !input || ![input.format isEqual:_input] || !input.frameLength ||
      input.frameLength > MaxInputFrames) {
    if (error) *error = ConversionError(); return nil;
  }
  *rms = 0;
  AVAudioFrameCount capacity = (AVAudioFrameCount)ceil(input.frameLength * 16000.0 / _input.sampleRate) + 256;
  if (capacity > 32768) { if (error) *error = ConversionError(); return nil; }
  AVAudioPCMBuffer *output = [[AVAudioPCMBuffer alloc] initWithPCMFormat:_output frameCapacity:capacity];
  if (!output) { if (error) *error = ConversionError(); return nil; }
  __block AVAudioFramePosition consumed = 0;
  __block BOOL invalid = NO;
  // Respect requested packet count; NoDataNow maintains rate-converter state between hardware callbacks.
  AVAudioConverterInputBlock provider = ^AVAudioBuffer *(AVAudioPacketCount requested,
                                                         AVAudioConverterInputStatus *status) {
    AVAudioFrameCount remaining = (AVAudioFrameCount)(input.frameLength - consumed);
    if (!remaining || !requested) { *status = AVAudioConverterInputStatus_NoDataNow; return nil; }
    AVAudioFrameCount count = MIN(remaining, requested);
    AVAudioPCMBuffer *slice = input;
    if (consumed || count != input.frameLength) {
      slice = [[AVAudioPCMBuffer alloc] initWithPCMFormat:self->_input frameCapacity:count];
      if (!slice || !CuTitLiveCopyPCMFrames(input, consumed, count, slice)) {
        invalid = YES; *status = AVAudioConverterInputStatus_NoDataNow; return nil;
      }
    }
    consumed += count; *status = AVAudioConverterInputStatus_HaveData; return slice;
  };
  NSError *conversionError = nil;
  AVAudioConverterOutputStatus result = [_converter convertToBuffer:output error:&conversionError
                                               withInputFromBlock:provider];
  if (invalid || conversionError || result == AVAudioConverterOutputStatus_Error ||
      consumed != input.frameLength) { if (error) *error = ConversionError(); return nil; }
  if (!output.frameLength) return [NSData data]; // real converter latency, not invented silence
  const AudioBufferList *buffers = output.audioBufferList;
  if (buffers->mNumberBuffers != 1 || buffers->mBuffers[0].mNumberChannels != 1 ||
      !buffers->mBuffers[0].mData ||
      buffers->mBuffers[0].mDataByteSize < output.frameLength * sizeof(int16_t)) {
    if (error) *error = ConversionError(); return nil;
  }
  const int16_t *samples = (const int16_t *)buffers->mBuffers[0].mData;
  NSMutableData *pcm = [NSMutableData dataWithLength:output.frameLength * 2];
  uint8_t *bytes = pcm.mutableBytes; double sum = 0;
  for (AVAudioFrameCount i = 0; i < output.frameLength; i++) {
    uint16_t bits = (uint16_t)samples[i];
    bytes[i * 2] = (uint8_t)(bits & 255); bytes[i * 2 + 1] = (uint8_t)(bits >> 8);
    double normalized = samples[i] / 32768.0; sum += normalized * normalized;
  }
  *rms = sqrt(sum / output.frameLength);
  return pcm;
}
@end

AVAudioPCMBuffer *CuTitLivePlaybackBuffer(NSString *base64) {
  if (![base64 isKindOfClass:NSString.class] || !base64.length || base64.length > MaxPCMBase64) return nil;
  NSData *pcm = [[NSData alloc] initWithBase64EncodedString:base64 options:0];
  if (!pcm.length || (pcm.length & 1) || pcm.length > 384000) return nil;
  AVAudioFormat *format = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:24000 channels:1];
  AVAudioFrameCount frames = (AVAudioFrameCount)(pcm.length / 2);
  AVAudioPCMBuffer *buffer = [[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:frames];
  if (!buffer || !buffer.floatChannelData) return nil;
  buffer.frameLength = frames;
  const uint8_t *bytes = pcm.bytes;
  for (AVAudioFrameCount i = 0; i < frames; i++) {
    uint16_t bits = (uint16_t)bytes[i * 2] | ((uint16_t)bytes[i * 2 + 1] << 8);
    buffer.floatChannelData[0][i] = ((int16_t)bits) / 32768.0f;
  }
  return buffer;
}

NSData *CuTitLiveJPEG(CVPixelBufferRef buffer, BOOL mirrored, CIContext *context) {
  if (!buffer || !context) return nil;
  size_t w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer);
  if (!w || !h || w > 4096 || h > 4096) return nil;
  CIImage *image = [CIImage imageWithCVPixelBuffer:buffer];
  if (mirrored) image = [image imageByApplyingOrientation:kCGImagePropertyOrientationUpMirrored];
  CGRect extent = image.extent;
  if (CGRectIsEmpty(extent) || CGRectIsInfinite(extent) || !isfinite(extent.size.width) ||
      !isfinite(extent.size.height)) return nil;
  image = [image imageByApplyingTransform:CGAffineTransformMakeTranslation(-extent.origin.x, -extent.origin.y)];
  CGFloat scale = MIN(1.0, 640.0 / MAX(extent.size.width, extent.size.height));
  if (scale < 1) image = [image imageByApplyingTransform:CGAffineTransformMakeScale(scale, scale)];
  CGRect bounds = CGRectMake(0, 0, MAX(1, floor(extent.size.width * scale)),
                              MAX(1, floor(extent.size.height * scale)));
  CGImageRef cg = [context createCGImage:image fromRect:bounds];
  if (!cg) return nil;
  UIImage *frame = [UIImage imageWithCGImage:cg scale:1 orientation:UIImageOrientationUp];
  CGImageRelease(cg);
  NSData *jpeg = UIImageJPEGRepresentation(frame, 0.65);
  if (jpeg.length > MaxJPEGBytes) jpeg = UIImageJPEGRepresentation(frame, 0.45);
  return jpeg.length && jpeg.length <= MaxJPEGBytes ? jpeg : nil;
}
