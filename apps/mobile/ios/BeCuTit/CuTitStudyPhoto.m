#import <UIKit/UIKit.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>

@interface CuTitStudyPhoto : NSObject <RCTBridgeModule, UIImagePickerControllerDelegate, UINavigationControllerDelegate>
@property(nonatomic, copy) RCTPromiseResolveBlock resolvePhoto;
@property(nonatomic, copy) RCTPromiseRejectBlock rejectPhoto;
@end

@implementation CuTitStudyPhoto

RCT_EXPORT_MODULE()
+ (BOOL)requiresMainQueueSetup { return NO; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

RCT_EXPORT_METHOD(pickStudyPhoto:(BOOL)camera resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  UIImagePickerControllerSourceType source = camera ? UIImagePickerControllerSourceTypeCamera :
                                                      UIImagePickerControllerSourceTypePhotoLibrary;
  UIViewController *presenter = RCTPresentedViewController();
  if (self.resolvePhoto || !presenter.view.window || ![UIImagePickerController isSourceTypeAvailable:source]) {
    reject(@"E_PICK_FAILED", @"Photo source unavailable", nil);
    return;
  }
  self.resolvePhoto = resolve;
  self.rejectPhoto = reject;
  UIImagePickerController *picker = [UIImagePickerController new];
  picker.sourceType = source;
  picker.delegate = self;
  picker.modalPresentationStyle = UIModalPresentationFullScreen;
  [presenter presentViewController:picker animated:YES completion:nil];
}

- (void)imagePickerControllerDidCancel:(UIImagePickerController *)picker {
  RCTPromiseResolveBlock resolve = self.resolvePhoto;
  self.resolvePhoto = nil;
  self.rejectPhoto = nil;
  [picker dismissViewControllerAnimated:YES completion:^{ if (resolve) resolve(nil); }];
}

- (void)imagePickerController:(UIImagePickerController *)picker
    didFinishPickingMediaWithInfo:(NSDictionary<UIImagePickerControllerInfoKey,id> *)info {
  RCTPromiseResolveBlock resolve = self.resolvePhoto;
  RCTPromiseRejectBlock reject = self.rejectPhoto;
  self.resolvePhoto = nil;
  self.rejectPhoto = nil;

  UIImage *image = info[UIImagePickerControllerOriginalImage];
  NSData *data = nil;
  if (image.size.width > 0 && image.size.height > 0) {
    CGFloat scale = MIN(1.0, 640.0 / MAX(image.size.width, image.size.height));
    CGSize size = CGSizeMake(MAX(1, floor(image.size.width * scale)), MAX(1, floor(image.size.height * scale)));
    UIGraphicsImageRendererFormat *format = [UIGraphicsImageRendererFormat defaultFormat];
    format.scale = 1;
    format.opaque = YES;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:size format:format];
    UIImage *resized = [renderer imageWithActions:^(UIGraphicsImageRendererContext *context) {
      [image drawInRect:(CGRect){CGPointZero, size}];
    }];
    for (CGFloat quality = 0.85; quality >= 0.24; quality -= 0.1) {
      data = UIImageJPEGRepresentation(resized, quality);
      if (data.length <= 153600) break;
    }
  }
  [picker dismissViewControllerAnimated:YES completion:^{
    if (data.length > 0 && data.length <= 153600 && resolve) {
      resolve(@{@"base64": [data base64EncodedStringWithOptions:0]});
    } else if (reject) {
      reject(@"E_PICK_FAILED", @"Could not prepare photo", nil);
    }
  }];
}

@end
