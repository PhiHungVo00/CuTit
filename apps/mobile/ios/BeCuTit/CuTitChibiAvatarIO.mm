#import "CuTitChibiAvatarIO.h"
#import <ImageIO/ImageIO.h>
#import <CoreGraphics/CoreGraphics.h>
#include <unordered_map>
#include "CuTitChibiRaster.hpp"

using cutit::avatar::Image;
using cutit::avatar::Pixel;
namespace raster = cutit::avatar;

namespace {
Image loadRGBA(NSURL *url) {
  CGImageSourceRef src = CGImageSourceCreateWithURL((__bridge CFURLRef)url, nullptr);
  if (!src) throw std::runtime_error("avatar_asset_missing");
  CGImageRef original = CGImageSourceCreateImageAtIndex(src,0,nullptr);
  CFRelease(src);
  if (!original) throw std::runtime_error("avatar_asset_decode");
  const size_t width=CGImageGetWidth(original),height=CGImageGetHeight(original);
  if (!width||!height||width>2048||height>2048) {
    CGImageRelease(original); throw std::runtime_error("avatar_asset_dimensions");
  }
  Image image((int)width,(int)height);
  CGColorSpaceRef space=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef context=space?CGBitmapContextCreate(image.pixels.data(),width,height,8,width*4,space,
    static_cast<CGBitmapInfo>(kCGImageAlphaPremultipliedLast|kCGBitmapByteOrder32Big)):nullptr;
  if (space) CGColorSpaceRelease(space);
  if (!context) {CGImageRelease(original);throw std::runtime_error("avatar_bitmap");}
  // At original dimensions, no resampling. The image returned by a Quartz
  // bitmap context preserves the CGImage row order, unlike a flipped UIKit view.
  CGContextSetBlendMode(context,kCGBlendModeCopy);
  CGContextDrawImage(context,CGRectMake(0,0,width,height),original);
  CGContextRelease(context);
  CGImageRelease(original);
  for(auto& p:image.pixels){
    if(!p.a) {p={};continue;}
    p.r=raster::byte(p.r*255.0/p.a);
    p.g=raster::byte(p.g*255.0/p.a);
    p.b=raster::byte(p.b*255.0/p.a);
  }
  return image;
}

CGImageRef makeCGImage(const Image& image) {
  std::vector<Pixel> premult=image.pixels;
  for(auto& p:premult){
    p.r=raster::byte(p.r*p.a/255.0);p.g=raster::byte(p.g*p.a/255.0);p.b=raster::byte(p.b*p.a/255.0);
  }
  NSData *rgba=[NSData dataWithBytes:premult.data() length:premult.size()*sizeof(Pixel)];
  CGDataProviderRef provider=CGDataProviderCreateWithCFData((__bridge CFDataRef)rgba);
  CGColorSpaceRef space=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGImageRef result=provider&&space?CGImageCreate(image.w,image.h,8,32,image.w*4,space,
      static_cast<CGBitmapInfo>(kCGImageAlphaPremultipliedLast|kCGBitmapByteOrder32Big),provider,nullptr,false,kCGRenderingIntentDefault):nullptr;
  if(provider)CGDataProviderRelease(provider);
  if(space)CGColorSpaceRelease(space);
  return result;
}
NSData *encode(CGImageRef image, CFStringRef uti, NSNumber *quality) {
  NSMutableData *data=[NSMutableData data];
  CGImageDestinationRef dest=CGImageDestinationCreateWithData((__bridge CFMutableDataRef)data,uti,1,nullptr);
  if(!dest)return nil;
  NSDictionary *props=quality?@{(__bridge NSString *)kCGImageDestinationLossyCompressionQuality:quality}:@{};
  CGImageDestinationAddImage(dest,image,(__bridge CFDictionaryRef)props);
  bool ok=CGImageDestinationFinalize(dest);
  CFRelease(dest);
  return ok?data:nil;
}
} // namespace

@implementation CuTitChibiAvatarRenderer {
  NSURL *_directory;
  std::unordered_map<std::string,Image> _assets;
}

- (instancetype)initWithAssetDirectory:(NSURL *)directory {
  if((self=[super init])) _directory=[directory copy];
  return self;
}

- (NSData *)renderRecipe:(NSString *)immutable opaque:(BOOL)opaque error:(NSError **)error {
  try {
    const char *utf8=immutable.UTF8String;
    if(!utf8)throw std::runtime_error("invalid_chibi");
    const std::string recipe(utf8);
    // Reject embedded NUL/non-ASCII inputs rather than accidentally accepting a prefix.
    if(immutable.length!=8 || recipe.size()!=8)throw std::runtime_error("invalid_chibi");
    raster::parse(recipe);
    Image image=raster::render(recipe,opaque,[self](const std::string& name){
      const auto found=self->_assets.find(name);
      if(found!=self->_assets.end())return found->second;
      NSURL *asset=self->_directory;
      // Only the portable recipe's fixed, closed asset names reach this callback.
      NSString *relative=[NSString stringWithUTF8String:name.c_str()];
      for(NSString *part in [relative componentsSeparatedByString:@"/"])
        asset=[asset URLByAppendingPathComponent:part];
      Image pixels=loadRGBA(asset);
      // Shared input inventory is finite (37 files); bound this cache defensively.
      if(self->_assets.size()<37)self->_assets.emplace(name,pixels);
      return pixels;
    });
    CGImageRef cg=makeCGImage(image);
    if(!cg)throw std::runtime_error("avatar_export_failed");
    NSData *bytes=nil;
    if(opaque){
      for(NSNumber *quality in @[@0.85,@0.70,@0.55,@0.40,@0.30]){
        NSData *candidate=encode(cg,CFSTR("public.jpeg"),quality);
        if(candidate.length>0&&candidate.length<=raster::MaxBytes){bytes=candidate;break;}
      }
    }else bytes=encode(cg,CFSTR("public.png"),nil);
    CGImageRelease(cg);
    if(!bytes.length)throw std::runtime_error("avatar_export_failed");
    return bytes;
  }catch(const std::exception& ex){
    const bool invalid=std::string(ex.what())=="invalid_chibi";
    if(error)*error=[NSError errorWithDomain:@"CuTitChibiAvatar" code:invalid?1:2
                                    userInfo:@{NSLocalizedDescriptionKey:invalid?@"Invalid avatar recipe":@"Could not render avatar"}];
    return nil;
  }catch(...){
    if(error)*error=[NSError errorWithDomain:@"CuTitChibiAvatar" code:2
                                    userInfo:@{NSLocalizedDescriptionKey:@"Could not render avatar"}];
    return nil;
  }
}
- (NSData *)previewForRecipe:(NSString *)recipe error:(NSError **)error {
  return [self renderRecipe:recipe opaque:NO error:error];
}
- (NSData *)jpegForRecipe:(NSString *)recipe error:(NSError **)error {
  return [self renderRecipe:recipe opaque:YES error:error];
}
- (void)clearAssets { _assets.clear(); }
@end
