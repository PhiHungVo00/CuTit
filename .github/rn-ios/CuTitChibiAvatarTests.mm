#import <XCTest/XCTest.h>
#import <ImageIO/ImageIO.h>
#import <CoreGraphics/CoreGraphics.h>
#import "../../apps/mobile/ios/BeCuTit/CuTitChibiAvatarIO.h"
#include <array>
#include <cstdint>
#include <cstring>

// Golden samples are actual Chromium Web chibiArt output for the same approved
// recipe/asset files. Three stable interior points cover head/face/clothing;
// alpha and background corner tests also catch upside-down image decoding.
struct Sample { int x,y; uint8_t png[4],jpeg[3]; };
struct RecipeCase { const char *code; Sample samples[3]; };
static constexpr RecipeCase Cases[] = {
  {"00000110",{{129,81,{57,53,50,255},{58,53,50}}, {119,150,{252,210,177,255},{253,210,176}}, {124,226,{151,94,68,255},{154,90,65}}}},
  {"50402000",{{133,74,{61,48,43,253},{63,49,46}}, {131,141,{250,204,176,253},{252,207,178}}, {137,220,{194,120,108,255},{196,119,109}}}},
  {"00100110",{{125,75,{61,54,52,253},{65,57,55}}, {129,155,{249,206,179,253},{252,208,183}}, {121,225,{123,132,75,253},{125,135,74}}}},
  {"00000111",{{129,81,{61,55,52,249},{67,59,56}}, {125,161,{251,210,183,253},{253,211,186}}, {129,225,{158,101,73,252},{159,102,72}}}},
  {"10000110",{{129,75,{59,50,49,253},{62,52,51}}, {123,149,{250,204,178,253},{252,207,178}}, {123,225,{157,98,71,253},{159,101,77}}}},
  {"20000110",{{126,81,{53,46,46,252},{55,50,47}}, {129,150,{249,208,179,253},{251,210,182}}, {122,226,{166,104,71,253},{169,106,73}}}},
  {"30000110",{{125,77,{55,47,45,253},{58,50,48}}, {126,150,{250,208,184,253},{252,210,186}}, {125,225,{154,95,68,252},{157,97,73}}}},
  {"40000110",{{132,79,{249,198,149,255},{252,199,149}}, {130,152,{252,205,177,255},{254,205,175}}, {139,229,{151,93,65,253},{154,94,66}}}},
  {"50000110",{{129,59,{250,201,151,255},{249,202,150}}, {128,148,{251,205,176,255},{250,205,176}}, {137,228,{155,95,65,253},{157,98,68}}}},
  {"60000110",{{130,59,{252,203,152,255},{251,204,152}}, {130,146,{250,206,185,255},{251,206,187}}, {134,222,{159,99,77,252},{164,101,83}}}},
  {"70000110",{{129,59,{252,203,152,255},{251,204,152}}, {128,150,{251,203,175,255},{252,202,175}}, {140,226,{151,91,62,253},{154,93,64}}}},
  {"01000110",{{129,81,{57,53,50,255},{58,53,50}}, {119,150,{252,210,177,255},{253,210,176}}, {124,226,{151,94,68,255},{154,90,65}}}},
  {"02000110",{{129,81,{57,53,50,255},{58,53,50}}, {129,146,{254,211,180,255},{251,212,179}}, {124,226,{151,94,68,255},{154,90,65}}}},
  {"03000110",{{129,81,{57,53,50,255},{58,53,50}}, {119,150,{252,210,177,255},{253,210,176}}, {124,226,{151,94,68,255},{154,90,65}}}},
  {"60100000",{{124,75,{77,59,56,253},{78,60,56}}, {131,141,{251,204,183,253},{254,205,188}}, {140,220,{121,114,72,252},{122,117,75}}}},
  {"60200000",{{124,75,{77,59,56,253},{78,60,56}}, {131,141,{251,204,183,253},{254,205,188}}, {119,217,{66,79,122,253},{69,80,125}}}},
  {"60300000",{{124,75,{77,59,56,253},{78,60,56}}, {131,141,{251,204,183,253},{254,205,188}}, {140,220,{202,132,67,252},{204,136,71}}}},
  {"60400000",{{124,75,{77,59,56,253},{78,60,56}}, {131,141,{251,204,183,253},{254,205,188}}, {137,220,{194,120,108,255},{196,119,109}}}},
  {"00010110",{{126,76,{57,51,49,253},{59,54,51}}, {129,150,{249,208,179,253},{251,210,182}}, {133,222,{161,100,73,253},{166,105,76}}}},
  {"53011010",{{133,74,{61,48,43,253},{63,49,46}}, {130,146,{249,203,175,252},{253,206,176}}, {139,217,{154,97,66,253},{158,99,69}}}},
  {"71012111",{{129,59,{252,203,152,255},{251,204,152}}, {126,161,{252,204,176,255},{249,205,176}}, {140,226,{151,91,62,253},{154,93,64}}}},
  {"00020110",{{127,81,{59,50,49,253},{62,52,51}}, {129,150,{249,206,179,253},{252,208,181}}, {126,225,{149,93,67,253},{155,95,69}}}},
  {"53021010",{{133,74,{61,48,43,253},{63,49,46}}, {130,146,{249,203,175,252},{253,206,176}}, {139,217,{154,97,66,253},{158,99,69}}}},
  {"71022111",{{129,59,{252,203,152,255},{251,204,152}}, {126,161,{252,204,176,255},{249,205,176}}, {140,226,{151,91,62,253},{154,93,64}}}},
  {"00001000",{{129,75,{62,54,50,251},{67,59,56}}, {129,140,{250,204,176,253},{252,207,178}}, {117,216,{148,91,66,252},{151,93,69}}}},
  {"00002000",{{129,75,{62,54,50,251},{67,59,56}}, {129,140,{250,204,176,253},{252,207,178}}, {117,216,{148,91,66,252},{151,93,69}}}},
  {"00003000",{{129,75,{62,54,50,251},{67,59,56}}, {129,140,{250,204,176,253},{252,207,178}}, {117,216,{148,91,66,252},{151,93,69}}}},
  {"21421000",{{126,76,{79,73,71,252},{82,77,74}}, {129,141,{250,209,180,253},{252,211,183}}, {137,220,{194,120,108,255},{196,119,109}}}},
  {"70423111",{{129,59,{252,203,152,255},{251,204,152}}, {126,161,{252,204,176,255},{249,205,176}}, {122,197,{253,200,173,255},{251,200,171}}}},
  {"33212011",{{129,65,{60,51,50,252},{63,55,52}}, {122,147,{249,207,183,252},{252,210,188}}, {137,220,{57,70,113,252},{60,73,117}}}},
  {"00000100",{{129,86,{61,52,50,255},{60,50,48}}, {129,152,{251,204,176,255},{251,204,174}}, {137,225,{147,89,67,252},{150,92,70}}}},
  {"00000010",{{129,75,{62,54,50,251},{67,59,56}}, {129,140,{250,204,176,253},{252,207,178}}, {140,217,{146,88,65,252},{149,91,69}}}},
  {"00000000",{{129,75,{62,54,50,251},{67,59,56}}, {129,140,{250,204,176,253},{252,207,178}}, {117,216,{148,91,66,252},{151,93,69}}}},
};

static CGImageRef Decode(NSData *bytes) {
  if(!bytes.length)return nullptr;
  CGImageSourceRef source=CGImageSourceCreateWithData((__bridge CFDataRef)bytes,nullptr);
  if(!source)return nullptr;
  CGImageRef result=CGImageSourceCreateImageAtIndex(source,0,nullptr);
  CFRelease(source);return result;
}

static std::array<uint8_t,4> PixelAt(CGImageRef image,int x,int y){
  std::array<uint8_t,4> pixel{};
  CGImageRef crop=CGImageCreateWithImageInRect(image,CGRectMake(x,y,1,1));
  if(!crop)return pixel;
  CGColorSpaceRef color=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef c=CGBitmapContextCreate(pixel.data(),1,1,8,4,color,
    static_cast<CGBitmapInfo>(kCGImageAlphaPremultipliedLast|kCGBitmapByteOrder32Big));
  if(c){CGContextSetBlendMode(c,kCGBlendModeCopy);CGContextDrawImage(c,CGRectMake(0,0,1,1),crop);CGContextRelease(c);}
  CGColorSpaceRelease(color);CGImageRelease(crop);return pixel;
}

@interface CuTitChibiAvatarTests : XCTestCase
@end
@implementation CuTitChibiAvatarTests
- (CuTitChibiAvatarRenderer *)renderer {
  NSURL *dir=[[[NSBundle bundleForClass:self.class] resourceURL] URLByAppendingPathComponent:@"avatar" isDirectory:YES];
  XCTAssertTrue([[NSFileManager defaultManager] fileExistsAtPath:[[dir URLByAppendingPathComponent:@"original.webp"] path]]);
  return [[CuTitChibiAvatarRenderer alloc] initWithAssetDirectory:dir];
}

- (void)testAll33ApprovedRecipesActualPNGsJpegsAndWebOrientation {
  CuTitChibiAvatarRenderer *renderer=[self renderer];
  constexpr uint8_t bg[4][3]={{230,238,224},{250,236,212},{236,232,243},{224,237,244}};
  const uint8_t pngMagic[]={137,80,78,71,13,10,26,10};
  for(const auto& c:Cases) @autoreleasepool {
    NSString *code=[NSString stringWithUTF8String:c.code];
    NSError *error=nil;
    NSData *preview=[renderer previewForRecipe:code error:&error];
    XCTAssertNil(error,@"%@",code); XCTAssertNotNil(preview,@"%@",code);
    if(preview.length<8){XCTFail(@"Missing preview %@",code);continue;}
    XCTAssertEqual(memcmp(preview.bytes,pngMagic,8),0,@"%@",code);
    CGImageRef png=Decode(preview);
    XCTAssertNotEqual(png,nullptr,@"%@",code);
    if(!png)continue;
    XCTAssertEqual(CGImageGetWidth(png),256u); XCTAssertEqual(CGImageGetHeight(png),256u);
    const auto corner=PixelAt(png,0,0);
    XCTAssertEqual(corner[3],0,@"Transparent preview %@",code);
    for(const auto& sample:c.samples){
      const auto actual=PixelAt(png,sample.x,sample.y);
      for(int k=0;k<4;k++)XCTAssertEqualWithAccuracy((int)actual[k],(int)sample.png[k],8,
        @"PNG %@ (%d,%d) channel %d",code,sample.x,sample.y,k);
    }
    CGImageRelease(png);
    error=nil;
    NSData *saved=[renderer jpegForRecipe:code error:&error];
    XCTAssertNil(error,@"%@",code);XCTAssertNotNil(saved,@"%@",code);
    if(saved.length<3){XCTFail(@"Missing JPEG %@",code);continue;}
    XCTAssertLessThanOrEqual(saved.length,36u*1024,@"%@",code);
    const uint8_t *raw=(const uint8_t *)saved.bytes;
    XCTAssertEqual(raw[0],0xFF);XCTAssertEqual(raw[1],0xD8);XCTAssertEqual(raw[2],0xFF);
    CGImageRef jpeg=Decode(saved);
    XCTAssertNotEqual(jpeg,nullptr,@"%@",code);if(!jpeg)continue;
    XCTAssertEqual(CGImageGetWidth(jpeg),256u);XCTAssertEqual(CGImageGetHeight(jpeg),256u);
    const auto opaque=PixelAt(jpeg,0,0);
    XCTAssertEqual(opaque[3],255);
    for(int k=0;k<3;k++)XCTAssertEqualWithAccuracy((int)opaque[k],(int)bg[c.code[4]-'0'][k],8,@"Backdrop %@",code);
    for(const auto& sample:c.samples){
      const auto actual=PixelAt(jpeg,sample.x,sample.y);
      for(int k=0;k<3;k++)XCTAssertEqualWithAccuracy((int)actual[k],(int)sample.jpeg[k],20,
        @"JPEG %@ (%d,%d) channel %d",code,sample.x,sample.y,k);
    }
    CGImageRelease(jpeg);
  }
  XCTAssertEqual(sizeof(Cases)/sizeof(Cases[0]),33u);
}

- (void)testInvalidRecipesNeverReturnAnImage {
  CuTitChibiAvatarRenderer *renderer=[self renderer];
  for(NSString *code in @[@"",@"0000011",@"80000110",@"04000110",@"00500110",@"00030110",
                           @"00004110",@"00000210",@"00000112",@"00000110x",@"00000a10"]){
    NSError *error=nil;
    XCTAssertNil([renderer previewForRecipe:code error:&error]);XCTAssertEqual(error.code,1);
    error=nil;XCTAssertNil([renderer jpegForRecipe:code error:&error]);XCTAssertEqual(error.code,1);
  }
}

- (void)testCustomImageAndChosenBackdropAreRealNotPresetSubstitutions {
  CuTitChibiAvatarRenderer *renderer=[self renderer];
  NSError *error=nil;
  NSData *preset=[renderer previewForRecipe:@"00000110" error:&error];XCTAssertNotNil(preset);
  NSData *custom=[renderer previewForRecipe:@"70423111" error:&error];XCTAssertNotNil(custom);
  XCTAssertNotEqualObjects(preset,custom);
  NSData *sameTransparent=[renderer previewForRecipe:@"70420111" error:&error];
  XCTAssertEqualObjects(custom,sameTransparent);
  NSData *blue=[renderer jpegForRecipe:@"70423111" error:&error];
  NSData *green=[renderer jpegForRecipe:@"70420111" error:&error];
  XCTAssertNotNil(blue);XCTAssertNotNil(green);XCTAssertNotEqualObjects(blue,green);
  [renderer clearAssets];
  XCTAssertEqualObjects(custom,[renderer previewForRecipe:@"70423111" error:&error]);
  XCTAssertNil(error);
}

- (void)testMissingBundledAssetFailsClosed {
  NSURL *missing=[[[NSBundle bundleForClass:self.class] resourceURL] URLByAppendingPathComponent:@"no-such-avatar-fixture" isDirectory:YES];
  CuTitChibiAvatarRenderer *renderer=[[CuTitChibiAvatarRenderer alloc] initWithAssetDirectory:missing];
  NSError *error=nil;
  XCTAssertNil([renderer previewForRecipe:@"00000110" error:&error]);XCTAssertNotNil(error);
  error=nil;XCTAssertNil([renderer jpegForRecipe:@"00000110" error:&error]);XCTAssertNotNil(error);
}
@end
