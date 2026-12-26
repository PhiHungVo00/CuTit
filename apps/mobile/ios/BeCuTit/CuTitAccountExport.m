#import <UIKit/UIKit.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>

@interface CuTitAccountExport : NSObject <RCTBridgeModule, NSURLSessionTaskDelegate>
@end

@implementation CuTitAccountExport

RCT_EXPORT_MODULE()
+ (BOOL)requiresMainQueueSetup { return NO; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }

- (NSURL *)root {
  return [[NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask]
          .firstObject URLByAppendingPathComponent:@"account-exports" isDirectory:YES];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
    completionHandler:(void (^)(NSURLRequest *))completionHandler {
  completionHandler(nil);
}

RCT_EXPORT_METHOD(download:(NSString *)base bearer:(NSString *)bearer
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSURL *url = [NSURL URLWithString:[base stringByAppendingString:@"/v1/me/export"]];
  BOOL validScheme = [url.scheme.lowercaseString isEqualToString:@"https"];
#if DEBUG
  validScheme = validScheme || [url.scheme.lowercaseString isEqualToString:@"http"];
#endif
  if (!validScheme || !url.host.length || url.user || url.password || url.query || url.fragment) {
    reject(@"E_EXPORT", @"Invalid export URL", nil);
    return;
  }
  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
  [request setValue:@"application/json" forHTTPHeaderField:@"Accept"];
  [request setValue:[@"Bearer " stringByAppendingString:bearer] forHTTPHeaderField:@"Authorization"];
  NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  config.URLCache = nil;
  config.HTTPCookieStorage = nil;
  config.timeoutIntervalForRequest = 60;
  config.timeoutIntervalForResource = 300;
  NSURLSession *session = [NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:nil];
  [[session downloadTaskWithRequest:request completionHandler:
    ^(NSURL *temporary, NSURLResponse *response, NSError *error) {
      [session finishTasksAndInvalidate];
      if (error) {
        reject([error.domain isEqualToString:NSURLErrorDomain] ? @"E_EXPORT_NETWORK" : @"E_EXPORT",
               @"Could not download data", error);
        return;
      }
      NSInteger status = [(NSHTTPURLResponse *)response statusCode];
      if (status != 200) {
        resolve(@{@"status": @(status)});
        return;
      }

      NSFileManager *files = NSFileManager.defaultManager;
      NSString *identifier = NSUUID.UUID.UUIDString;
      NSURL *folder = [[self root] URLByAppendingPathComponent:identifier isDirectory:YES];
      NSDateFormatter *formatter = [NSDateFormatter new];
      formatter.locale = [[NSLocale alloc] initWithLocaleIdentifier:@"en_US_POSIX"];
      formatter.dateFormat = @"yyyy-MM-dd";
      NSString *name = [NSString stringWithFormat:@"becutit-du-lieu-%@.json", [formatter stringFromDate:NSDate.date]];
      NSURL *file = [folder URLByAppendingPathComponent:name];
      NSError *fileError = nil;
      if (!temporary || ![files createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:&fileError] ||
          ![files moveItemAtURL:temporary toURL:file error:&fileError]) {
        [files removeItemAtURL:folder error:nil];
        reject(@"E_EXPORT", @"Could not save data file", fileError);
        return;
      }
      resolve(@{@"status": @200, @"id": identifier});
    }] resume];
}

RCT_EXPORT_METHOD(share:(NSString *)identifier resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  NSUUID *uuid = [[NSUUID alloc] initWithUUIDString:identifier];
  if (![uuid.UUIDString isEqualToString:identifier]) {
    reject(@"E_EXPORT", @"Invalid export file", nil);
    return;
  }
  NSURL *folder = [[self root] URLByAppendingPathComponent:identifier isDirectory:YES];
  NSFileManager *files = NSFileManager.defaultManager;
  NSArray<NSURL *> *items = [files contentsOfDirectoryAtURL:folder includingPropertiesForKeys:nil options:0 error:nil];
  UIViewController *presenter = RCTPresentedViewController();
  if (items.count != 1 || !presenter.view.window) {
    reject(@"E_EXPORT", @"Export file or share sheet unavailable", nil);
    return;
  }
  UIActivityViewController *sheet = [[UIActivityViewController alloc] initWithActivityItems:items applicationActivities:nil];
  sheet.popoverPresentationController.sourceView = presenter.view;
  sheet.popoverPresentationController.sourceRect = presenter.view.bounds;
  sheet.completionWithItemsHandler = ^(UIActivityType activity, BOOL completed, NSArray *returned, NSError *error) {
    [files removeItemAtURL:folder error:nil];
  };
  [presenter presentViewController:sheet animated:YES completion:^{ resolve(nil); }];
}

RCT_EXPORT_METHOD(clear:(BOOL)includeLocalMedia resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  NSFileManager *files = NSFileManager.defaultManager;
  NSError *error = nil;
  if (![files removeItemAtURL:[self root] error:&error] &&
      !([error.domain isEqualToString:NSCocoaErrorDomain] && error.code == NSFileNoSuchFileError)) {
    reject(@"E_EXPORT", @"Could not remove exported files", error);
    return;
  }
  if (!includeLocalMedia) {
    resolve(nil);
    return;
  }
  NSArray<NSString *> *temporary = [files contentsOfDirectoryAtPath:NSTemporaryDirectory() error:&error];
  for (NSString *name in temporary) {
    if ([name hasPrefix:@"cutit-record-"] && ![files removeItemAtPath:
          [NSTemporaryDirectory() stringByAppendingPathComponent:name] error:&error]) {
      if ([error.domain isEqualToString:NSCocoaErrorDomain] && error.code == NSFileNoSuchFileError) continue;
      reject(@"E_EXPORT", @"Could not remove recorded file", error);
      return;
    }
  }
  resolve(nil);
}

@end
