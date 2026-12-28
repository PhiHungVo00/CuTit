#import <XCTest/XCTest.h>
#import "../../apps/mobile/ios/BeCuTit/CuTitLiveMediaIO.h"
#import <UIKit/UIKit.h>
#import <math.h>

@interface CuTitLiveMediaTests : XCTestCase
@end
@implementation CuTitLiveMediaTests
- (void)testGenerationFenceAndBoundedWork {
  CuTitLiveGeneration *gate = [CuTitLiveGeneration new];
  uint64_t first = [gate begin];
  XCTAssertTrue([gate reserve:first limit:2]);
  XCTAssertTrue([gate reserve:first limit:2]);
  XCTAssertFalse([gate reserve:first limit:2]);
  [gate finish:first];
  XCTAssertTrue([gate reserve:first limit:2]);
  [gate stop];
  XCTAssertFalse([gate isCurrent:first]);
  XCTAssertFalse([gate reserve:first limit:2]);
  uint64_t next = [gate begin];
  XCTAssertNotEqual(first, next);
  XCTAssertTrue([gate reserve:next limit:1]);
  [gate finish:first]; // stale work cannot free a fresh generation's budget
  XCTAssertFalse([gate reserve:next limit:1]);
  [gate finish:next];
  XCTAssertTrue([gate reserve:next limit:1]);
}

- (void)testActualStereo48kConverterProduces16kMonoPCMAndRMS {
  AVAudioFormat *format = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:48000 channels:2];
  CuTitLiveMicConverter *converter = [[CuTitLiveMicConverter alloc] initWithInputFormat:format];
  XCTAssertNotNil(converter);
  if (!converter) return;
  NSUInteger total = 0;
  for (NSUInteger part = 0; part < 4; part++) {
    AVAudioPCMBuffer *buffer = [[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:3072];
    buffer.frameLength = 3072;
    for (AVAudioFrameCount i = 0; i < buffer.frameLength; i++) {
      double sample = 0.45 * sin(2 * M_PI * 440 * (part * 3072 + i) / 48000.0);
      buffer.floatChannelData[0][i] = sample;
      buffer.floatChannelData[1][i] = sample;
    }
    double rms = 0; NSError *error = nil;
    NSData *pcm = [converter convert:buffer rms:&rms error:&error];
    XCTAssertNil(error); XCTAssertNotNil(pcm); XCTAssertEqual(pcm.length % 2, 0);
    if (!pcm.length) continue; // actual converter may prime on its first hardware buffer
    const uint8_t *bytes = pcm.bytes;
    NSUInteger frames = pcm.length / 2; total += frames;
    double sum = 0;
    for (NSUInteger i = 0; i < frames; i++) {
      int16_t s = (int16_t)((uint16_t)bytes[2*i] | ((uint16_t)bytes[2*i+1] << 8));
      double v = s / 32768.0; sum += v*v;
    }
    XCTAssertGreaterThan(rms, 0.05);
    XCTAssertLessThan(rms, 0.8);
    XCTAssertEqualWithAccuracy(rms, sqrt(sum/frames), 0.00001);
  }
  // Actual 12,288 input frames / 3 = 4,096 output, allowing converter filter latency only.
  XCTAssertGreaterThan(total, 3840);
  XCTAssertLessThan(total, 4352);
}

- (void)testActualPCMFrameCopyHonorsOffsetAndBounds {
  AVAudioFormat *format = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:48000 channels:2];
  AVAudioPCMBuffer *src = [[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:16];
  AVAudioPCMBuffer *dst = [[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:4];
  src.frameLength = 16;
  for (int i=0;i<16;i++) {
    src.floatChannelData[0][i] = (float)i/32;
    src.floatChannelData[1][i] = -(float)i/32;
  }
  XCTAssertTrue(CuTitLiveCopyPCMFrames(src, 5, 4, dst));
  XCTAssertEqual(dst.frameLength, 4);
  XCTAssertEqualWithAccuracy(dst.floatChannelData[0][0], 5.0/32, 0.0001);
  XCTAssertEqualWithAccuracy(dst.floatChannelData[1][3], -8.0/32, 0.0001);
  XCTAssertFalse(CuTitLiveCopyPCMFrames(src, 15, 2, dst));
  XCTAssertFalse(CuTitLiveCopyPCMFrames(src, 0, 5, dst));
}

- (void)testActual24kPlayerNodeOfflineRenderingAndMalformedPCM {
  NSMutableData *pcm = [NSMutableData dataWithLength:4800 * 2];
  uint8_t *bytes = pcm.mutableBytes;
  for (NSUInteger i = 0; i < 4800; i++) {
    int16_t x = (int16_t)(12000 * sin(2 * M_PI * 330 * i / 24000.0));
    bytes[2*i] = (uint8_t)((uint16_t)x & 255); bytes[2*i+1] = (uint8_t)((uint16_t)x >> 8);
  }
  AVAudioPCMBuffer *input = CuTitLivePlaybackBuffer([pcm base64EncodedStringWithOptions:0]);
  XCTAssertNotNil(input); if (!input) return;
  XCTAssertEqual(input.frameLength, 4800);
  XCTAssertEqual(input.format.channelCount, 1);
  XCTAssertEqualWithAccuracy(input.format.sampleRate, 24000, 0.001);
  XCTAssertNil(CuTitLivePlaybackBuffer(@"not-valid-!"));
  XCTAssertNil(CuTitLivePlaybackBuffer(@"AA==")); // odd byte
  XCTAssertNil(CuTitLivePlaybackBuffer(@""));
  XCTAssertNil(CuTitLivePlaybackBuffer([@"a" stringByPaddingToLength:512001 withString:@"a" startingAtIndex:0]));
  AVAudioEngine *engine = [AVAudioEngine new];
  AVAudioPlayerNode *player = [AVAudioPlayerNode new];
  [engine attachNode:player];
  [engine connect:player to:engine.mainMixerNode format:input.format];
  NSError *error = nil;
  BOOL enabled = [engine enableManualRenderingMode:AVAudioEngineManualRenderingModeOffline
                                             format:input.format maximumFrameCount:1024 error:&error];
  XCTAssertTrue(enabled); XCTAssertNil(error); if (!enabled) return;
  BOOL started = [engine startAndReturnError:&error];
  XCTAssertTrue(started); XCTAssertNil(error); if (!started) return;
  [player scheduleBuffer:input completionHandler:nil];
  [player play];
  AVAudioPCMBuffer *output = [[AVAudioPCMBuffer alloc] initWithPCMFormat:engine.manualRenderingFormat frameCapacity:1024];
  NSUInteger rendered = 0; double sum = 0;
  for (NSUInteger i = 0; i < 5; i++) {
    AVAudioFrameCount count = (AVAudioFrameCount)MIN(1024, 4800-rendered);
    AVAudioEngineManualRenderingStatus status = [engine renderOffline:count toBuffer:output error:&error];
    XCTAssertEqual(status, AVAudioEngineManualRenderingStatusSuccess);
    XCTAssertNil(error);
    if (status != AVAudioEngineManualRenderingStatusSuccess) break;
    XCTAssertEqual(output.frameLength, count);
    for (AVAudioFrameCount j=0;j<output.frameLength;j++) {
      double v = output.floatChannelData[0][j]; sum += v*v;
    }
    rendered += output.frameLength;
  }
  [player stop]; [engine stop]; [engine disableManualRenderingMode];
  XCTAssertEqual(rendered, 4800);
  XCTAssertGreaterThan(sqrt(sum/MAX(rendered,1)), 0.05);
  // Offline render tests the real player graph; no claim about physical speaker/microphone.
}

static void readPixel(CGImageRef image, size_t x, size_t y, uint8_t pixel[4]) {
  CGImageRef cropped = CGImageCreateWithImageInRect(image, CGRectMake(x,y,1,1));
  if (!cropped) return;
  CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
  CGContextRef context = CGBitmapContextCreate(pixel, 1, 1, 8, 4, cs,
      kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
  if (context) {
    CGContextDrawImage(context, CGRectMake(0,0,1,1), cropped);
    CGContextRelease(context);
  }
  CGColorSpaceRelease(cs);
  CGImageRelease(cropped);
}
- (void)testActualPixelBufferJPEGScaledAndFrontMirror {
  CVPixelBufferRef pixels = NULL;
  CVReturn status = CVPixelBufferCreate(kCFAllocatorDefault, 1280, 720, kCVPixelFormatType_32BGRA,
      (__bridge CFDictionaryRef)@{(NSString *)kCVPixelBufferIOSurfacePropertiesKey:@{}}, &pixels);
  XCTAssertEqual(status, kCVReturnSuccess); XCTAssertNotEqual(pixels, NULL); if (!pixels) return;
  CVPixelBufferLockBaseAddress(pixels, 0);
  uint8_t *base = CVPixelBufferGetBaseAddress(pixels);
  size_t stride = CVPixelBufferGetBytesPerRow(pixels);
  for (size_t y=0;y<720;y++) for (size_t x=0;x<1280;x++) {
    uint8_t *p = base + y*stride + x*4;
    p[0] = x < 640 ? 15 : 230; p[1] = 25; p[2] = x < 640 ? 230 : 15; p[3] = 255;
  }
  CVPixelBufferUnlockBaseAddress(pixels, 0);
  CIContext *context = [CIContext contextWithOptions:nil];
  NSData *plain = CuTitLiveJPEG(pixels, NO, context);
  NSData *mirror = CuTitLiveJPEG(pixels, YES, context);
  CVPixelBufferRelease(pixels);
  XCTAssertNotNil(plain); XCTAssertNotNil(mirror);
  XCTAssertGreaterThan(plain.length, 0); XCTAssertLessThanOrEqual(plain.length, 192*1024);
  XCTAssertGreaterThan(mirror.length, 0); XCTAssertLessThanOrEqual(mirror.length, 192*1024);
  UIImage *a = [UIImage imageWithData:plain], *b = [UIImage imageWithData:mirror];
  XCTAssertNotNil(a); XCTAssertNotNil(b);
  if (!a.CGImage || !b.CGImage) return;
  XCTAssertEqual(CGImageGetWidth(a.CGImage), 640); XCTAssertEqual(CGImageGetHeight(a.CGImage), 360);
  XCTAssertEqual(CGImageGetWidth(b.CGImage), 640); XCTAssertEqual(CGImageGetHeight(b.CGImage), 360);
  uint8_t aPixel[4] = {0}, bPixel[4] = {0};
  readPixel(a.CGImage, 80, 100, aPixel); readPixel(b.CGImage, 80, 100, bPixel);
  XCTAssertGreaterThan(aPixel[0], aPixel[2] + 100);
  XCTAssertGreaterThan(bPixel[2], bPixel[0] + 100);
}
@end
