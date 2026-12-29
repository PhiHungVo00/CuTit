#import <Foundation/Foundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTInvalidating.h>
#import "CuTitChibiAvatarIO.h"
#include <atomic>

// Native React Native bridge only. The Android module and this bridge expose
// the same two functions and consume the same checked-in WebP artwork.
@interface CuTitChibiAvatar : NSObject <RCTBridgeModule,RCTInvalidating>
@end

@implementation CuTitChibiAvatar {
  dispatch_queue_t _queue;
  std::atomic_bool _invalid;
  CuTitChibiAvatarRenderer *_renderer;
  NSCache<NSString *,NSString *> *_previews;
}
RCT_EXPORT_MODULE(CuTitChibiAvatar)
+ (BOOL)requiresMainQueueSetup { return NO; }

- (instancetype)init {
  if((self=[super init])){
    _invalid.store(false);
    _queue=dispatch_queue_create("vn.edu.uit.becutit.chibi",DISPATCH_QUEUE_SERIAL);
    NSURL *directory=[[[NSBundle mainBundle] resourceURL] URLByAppendingPathComponent:@"avatar" isDirectory:YES];
    _renderer=[[CuTitChibiAvatarRenderer alloc] initWithAssetDirectory:directory];
    _previews=[NSCache new];
    _previews.countLimit=96;
    _previews.totalCostLimit=18*1024*1024;
  }
  return self;
}

- (void)renderCode:(NSString *)code opaque:(BOOL)opaque resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject {
  if(_invalid.load()){reject(@"E_CANCELLED",@"Module invalidated",nil);return;}
  NSString *immutable=[code copy];
  dispatch_async(_queue,^{
    @autoreleasepool {
      if(self->_invalid.load()){reject(@"E_CANCELLED",@"Module invalidated",nil);return;}
      // A cached preview key excludes only backdrop. Validate the full recipe first.
      NSRegularExpression *grammar=[NSRegularExpression regularExpressionWithPattern:@"^[0-7][0-3][0-4][0-2][0-3][01]{3}$" options:0 error:nil];
      if(immutable.length!=8||![grammar numberOfMatchesInString:immutable options:0 range:NSMakeRange(0,immutable.length)]){
        reject(@"E_INVALID_CHIBI",@"Invalid avatar recipe",nil);return;
      }
      NSString *key=[NSString stringWithFormat:@"%@%@",[immutable substringToIndex:4],[immutable substringFromIndex:5]];
      if(!opaque){
        NSString *cached=[self->_previews objectForKey:key];
        if(cached&&!self->_invalid.load()){resolve(cached);return;}
      }
      NSError *error=nil;
      NSData *bytes=opaque?[self->_renderer jpegForRecipe:immutable error:&error]:[self->_renderer previewForRecipe:immutable error:&error];
      if(!bytes.length){
        reject(error.code==1?@"E_INVALID_CHIBI":opaque?@"E_EXPORT_FAILED":@"E_RENDER_FAILED",
          error.localizedDescription?:@"Could not render avatar",nil);return;
      }
      if(self->_invalid.load()){reject(@"E_CANCELLED",@"Module invalidated",nil);return;}
      NSString *base64=[bytes base64EncodedStringWithOptions:0];
      if(opaque)resolve(base64);
      else {
        NSString *uri=[@"data:image/png;base64," stringByAppendingString:base64];
        [self->_previews setObject:uri forKey:key cost:uri.length];
        resolve(uri);
      }
    }
  });
}
RCT_EXPORT_METHOD(renderPreview:(NSString *)code resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self renderCode:code opaque:NO resolve:resolve reject:reject];
}
RCT_EXPORT_METHOD(exportJpeg:(NSString *)code resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self renderCode:code opaque:YES resolve:resolve reject:reject];
}
- (void)invalidate {
  _invalid.store(true);
  [_previews removeAllObjects];
  dispatch_async(_queue,^{ [self->_renderer clearAssets]; });
}
@end
