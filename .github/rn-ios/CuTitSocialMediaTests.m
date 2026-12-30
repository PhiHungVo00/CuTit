// Standalone XCTest policy/real-file fixture for a hosted iOS unit-test target.
// Compile CuTitSocialMediaFiles.m into this fixture target; no production JS
// hooks, actual user data, network or external audio recording is involved.
#import <XCTest/XCTest.h>
#import <UIKit/UIKit.h>
#import <AVFoundation/AVFoundation.h>
#import <math.h>
#import <CommonCrypto/CommonDigest.h>
#import "../../apps/mobile/ios/BeCuTit/CuTitSocialMediaFiles.h"

static NSString *const OwnerA=@"11111111-1111-4111-8111-111111111111", *const OwnerB=@"22222222-2222-4222-8222-222222222222";
static NSString *const CID=@"33333333-3333-4333-8333-333333333333", *const Message=@"44444444-4444-4444-8444-444444444444";
static NSString *const Op=@"55555555-5555-4555-8555-555555555555", *const OtherMessage=@"66666666-6666-4666-8666-666666666666";

@interface CuTitSocialMediaTests : XCTestCase
@property(nonatomic,strong) NSURL *root;
@property(nonatomic,strong) CuTitSocialMediaFiles *files;
@property(nonatomic,strong) NSData *jpeg;
@end
@implementation CuTitSocialMediaTests
- (void)setUp {
  [super setUp]; self.root=[NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:[@"cutit-social-fixture-" stringByAppendingString:NSUUID.UUID.UUIDString]] isDirectory:YES];
  NSFileManager *fm=NSFileManager.defaultManager;
  XCTAssertTrue([fm createDirectoryAtURL:self.root withIntermediateDirectories:NO attributes:nil error:nil]);
  NSURL *m=[self.root URLByAppendingPathComponent:@"managed"],*p=[self.root URLByAppendingPathComponent:@"picker"];
  XCTAssertTrue([fm createDirectoryAtURL:m withIntermediateDirectories:NO attributes:nil error:nil]); XCTAssertTrue([fm createDirectoryAtURL:p withIntermediateDirectories:NO attributes:nil error:nil]);
  self.files=[[CuTitSocialMediaFiles alloc] initWithManagedBase:m pickerBase:p];
  UIGraphicsImageRenderer *renderer=[[UIGraphicsImageRenderer alloc] initWithSize:CGSizeMake(16,16)];
  UIImage *image=[renderer imageWithActions:^(UIGraphicsImageRendererContext *ctx){ [UIColor.orangeColor setFill]; [ctx fillRect:CGRectMake(0,0,16,16)]; }]; self.jpeg=UIImageJPEGRepresentation(image,0.8); XCTAssertEqualObjects(CuTitSocialSniff(self.jpeg),@"image/jpeg");
}
- (void)tearDown { if(self.root)[NSFileManager.defaultManager removeItemAtURL:self.root error:nil]; [super tearDown]; }
- (NSURL *)photo:(NSString *)owner {
  NSURL *source=[self.files newPickerURLForOwner:owner mime:@"image/jpeg"];
  [self.files savePickerData:self.jpeg URL:source owner:owner mime:@"image/jpeg"];return source;
}
- (NSDictionary *)stage:(NSString *)owner source:(NSURL *)source message:(NSString *)message {
  return [self.files stageOwner:owner cid:CID message:message source:source mime:@"image/jpeg" size:self.jpeg.length name:@"photo.jpg"];
}
- (NSDictionary *)resolve:(NSString *)owner message:(NSString *)message meta:(NSDictionary *)meta {
  return [self.files resolveOwner:owner cid:CID message:message ref:meta[@"ref"] digest:meta[@"sha256"] size:[meta[@"size"] unsignedIntegerValue] mime:meta[@"type"]];
}
- (void)testRealJPEGOwnerAndCrashSafeExactReopen {
  NSURL *source=[self photo:OwnerA]; NSDictionary *meta=[self stage:OwnerA source:source message:Message];
  XCTAssertTrue([meta[@"ref"] hasPrefix:@"v1_"]);XCTAssertEqual([meta[@"sha256"] length],64u);
  unsigned char hash[CC_SHA256_DIGEST_LENGTH]; CC_SHA256(self.jpeg.bytes,(CC_LONG)self.jpeg.length,hash); NSMutableString *hex=[NSMutableString string]; for(NSUInteger i=0;i<sizeof(hash);i++)[hex appendFormat:@"%02x",hash[i]];
  XCTAssertEqualObjects(meta[@"sha256"],hex);
  const unichar nul=0; NSString *sep=[NSString stringWithCharacters:&nul length:1]; NSString *material=[@[OwnerA,CID,Message,hex,[NSString stringWithFormat:@"%lu",(unsigned long)self.jpeg.length],@"image/jpeg"] componentsJoinedByString:sep]; NSData *bytes=[material dataUsingEncoding:NSUTF8StringEncoding]; CC_SHA256(bytes.bytes,(CC_LONG)bytes.length,hash);
  NSMutableString *ref=[NSMutableString stringWithString:@"v1_"]; for(NSUInteger i=0;i<sizeof(hash);i++)[ref appendFormat:@"%02x",hash[i]]; XCTAssertEqualObjects(meta[@"ref"],ref);
  XCTAssertEqualObjects([self stage:OwnerA source:source message:Message],meta);
  XCTAssertThrows([self stage:OwnerB source:source message:Message]); XCTAssertThrows([self resolve:OwnerB message:Message meta:meta]); XCTAssertThrows([self resolve:OwnerA message:OtherMessage meta:meta]);
  [self.files cleanupPickerURL:source owner:OwnerA]; XCTAssertFalse([NSFileManager.defaultManager fileExistsAtPath:source.path]);
  CuTitSocialMediaFiles *reopened=[[CuTitSocialMediaFiles alloc] initWithManagedBase:[self.root URLByAppendingPathComponent:@"managed"] pickerBase:[self.root URLByAppendingPathComponent:@"picker"]]; self.files=reopened;
  NSDictionary *resolved=[self resolve:OwnerA message:Message meta:meta];NSURL *url=[NSURL URLWithString:resolved[@"uri"]];
  XCTAssertEqualObjects([NSData dataWithContentsOfURL:url],self.jpeg); id excluded=nil; XCTAssertTrue([url getResourceValue:&excluded forKey:NSURLIsExcludedFromBackupKey error:nil]); XCTAssertEqualObjects(excluded,@YES);
  [self.files removeOwner:OwnerB cid:CID message:Message ref:meta[@"ref"]]; XCTAssertNotNil([self resolve:OwnerA message:Message meta:meta]); // absent foreign path is idempotent, no effect on A
  [self.files removeOwner:OwnerA cid:CID message:Message ref:meta[@"ref"]]; [self.files removeOwner:OwnerA cid:CID message:Message ref:meta[@"ref"]]; XCTAssertThrows([self resolve:OwnerA message:Message meta:meta]);
}
- (void)testStrictFileIdentityAndContent {
  NSURL *source=[self photo:OwnerA]; NSDictionary *meta=[self stage:OwnerA source:source message:Message];
  XCTAssertThrows([self.files stageOwner:OwnerA cid:CID message:OtherMessage source:source mime:@"image/jpeg" size:self.jpeg.length+1 name:@"photo.jpg"]);
  XCTAssertThrows([self.files stageOwner:OwnerA cid:CID message:OtherMessage source:source mime:@"audio/mp4" size:self.jpeg.length name:@"voice.m4a"]);
  NSURL *other=[self.root URLByAppendingPathComponent:@"outside.jpg"]; XCTAssertTrue([self.jpeg writeToURL:other atomically:YES]);
  XCTAssertThrows([self stage:OwnerA source:other message:OtherMessage]);
  NSURL *link=[self.files newPickerURLForOwner:OwnerA mime:@"image/jpeg"];
  XCTAssertTrue([NSFileManager.defaultManager createSymbolicLinkAtURL:link withDestinationURL:other error:nil]); XCTAssertThrows([self stage:OwnerA source:link message:OtherMessage]); XCTAssertThrows([self.files cleanupPickerURL:link owner:OwnerA]);
  NSURL *payload=[NSURL URLWithString:[self resolve:OwnerA message:Message meta:meta][@"uri"]];
  NSMutableData *changed=[self.jpeg mutableCopy]; uint8_t *bytes=changed.mutableBytes;bytes[changed.length-1]^=1; XCTAssertTrue([changed writeToURL:payload atomically:YES]); XCTAssertThrows([self resolve:OwnerA message:Message meta:meta]);
  XCTAssertTrue([NSFileManager.defaultManager fileExistsAtPath:other.path]);
}
- (void)testRealAACPickedFileAndReceiptIsBoundAndIdempotent {
  NSURL *voice=[self.files newPickerURLForOwner:OwnerA mime:@"audio/mp4"];
  AVAudioFormat *format=[[AVAudioFormat alloc] initStandardFormatWithSampleRate:16000 channels:1]; AVAudioPCMBuffer *buffer=[[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:16000]; buffer.frameLength=16000;
  for(AVAudioFrameCount i=0;i<buffer.frameLength;i++)buffer.floatChannelData[0][i]=0.05f*sinf((float)i*0.13f);
  @autoreleasepool { NSError *error=nil; AVAudioFile *file=[[AVAudioFile alloc] initForWriting:voice settings:@{AVFormatIDKey:@(kAudioFormatMPEG4AAC),AVSampleRateKey:@16000,AVNumberOfChannelsKey:@1,AVEncoderBitRateKey:@32000} error:&error]; XCTAssertNotNil(file); XCTAssertTrue([file writeFromBuffer:buffer error:&error]); }
  NSData *voiceBytes=[NSData dataWithContentsOfURL:voice]; XCTAssertGreaterThan(voiceBytes.length,0u); XCTAssertEqualObjects(CuTitSocialSniff(voiceBytes),@"audio/mp4");
  AVAudioPlayer *actual=[[AVAudioPlayer alloc] initWithContentsOfURL:voice error:nil]; XCTAssertNotNil(actual); XCTAssertGreaterThan(actual.duration,0.4); XCTAssertLessThan(actual.duration,2.0);
  NSDictionary *media=[self.files stageOwner:OwnerA cid:CID message:Message source:voice mime:@"audio/mp4" size:voiceBytes.length name:@"voice.m4a"];
  XCTAssertEqualObjects([NSData dataWithContentsOfURL:[NSURL URLWithString:[self resolve:OwnerA message:Message meta:media][@"uri"]]],voiceBytes);
  NSDictionary *other=[self stage:OwnerB source:[self photo:OwnerB] message:Message];
  [self.files prepareDeletionOwner:OwnerA operation:Op]; XCTAssertThrows([self.files finishDeletionOwner:OwnerA operation:Op]); XCTAssertThrows([self.files confirmDeletionOwner:OwnerB operation:Op]); XCTAssertNotNil([self resolve:OwnerA message:Message meta:media]);
  [self.files confirmDeletionOwner:OwnerA operation:Op]; XCTAssertTrue([self.files ownerHasConfirmedDeletion:OwnerA]); XCTAssertThrows([self photo:OwnerA]); XCTAssertThrows([self.files finishDeletionOwner:OwnerB operation:Op]);
  [self.files finishDeletionOwner:OwnerA operation:Op]; XCTAssertThrows([self resolve:OwnerA message:Message meta:media]); XCTAssertFalse([NSFileManager.defaultManager fileExistsAtPath:voice.path]); XCTAssertNotNil([self resolve:OwnerB message:Message meta:other]);
  NSDictionary *newMessage=[self stage:OwnerA source:[self photo:OwnerA] message:OtherMessage]; [self.files finishDeletionOwner:OwnerA operation:Op]; XCTAssertNotNil([self resolve:OwnerA message:OtherMessage meta:newMessage]);
}
@end
