#import <Foundation/Foundation.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreImage/CoreImage.h>
#import <CoreVideo/CoreVideo.h>

NS_ASSUME_NONNULL_BEGIN
/// A stopped generation cannot reserve work or change a newer generation's budget.
@interface CuTitLiveGeneration : NSObject
- (uint64_t)begin;
- (void)stop;
- (BOOL)isCurrent:(uint64_t)generation;
- (BOOL)reserve:(uint64_t)generation limit:(NSUInteger)limit;
- (void)finish:(uint64_t)generation;
@end

BOOL CuTitLiveCopyPCMFrames(AVAudioPCMBuffer *source, AVAudioFramePosition offset,
                            AVAudioFrameCount count, AVAudioPCMBuffer *destination);

/// Actual hardware-rate PCM -> mono little-endian 16 kHz PCM16, one converter per mic generation.
@interface CuTitLiveMicConverter : NSObject
- (nullable instancetype)initWithInputFormat:(AVAudioFormat *)format;
- (nullable NSData *)convert:(AVAudioPCMBuffer *)input rms:(double *)rms
                         error:(NSError * _Nullable * _Nullable)error;
@end

/// Actual interleaved PCM16 LE 24 kHz -> float32 mono AVAudioPlayerNode buffer.
AVAudioPCMBuffer * _Nullable CuTitLivePlaybackBuffer(NSString *base64);

/// Actual oriented pixel buffer -> bounded JPEG, mirrored for front camera like preview.
NSData * _Nullable CuTitLiveJPEG(CVPixelBufferRef buffer, BOOL mirrored, CIContext *context);
NS_ASSUME_NONNULL_END
