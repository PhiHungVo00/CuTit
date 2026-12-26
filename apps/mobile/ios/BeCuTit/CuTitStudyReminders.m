#import <React/RCTBridgeModule.h>
#import <UserNotifications/UserNotifications.h>

@interface CuTitStudyReminders : NSObject <RCTBridgeModule>
@end

@implementation CuTitStudyReminders

RCT_EXPORT_MODULE()
+ (BOOL)requiresMainQueueSetup { return NO; }

RCT_EXPORT_METHOD(notificationsAllowed:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [UNUserNotificationCenter.currentNotificationCenter requestAuthorizationWithOptions:
     UNAuthorizationOptionAlert | UNAuthorizationOptionSound
    completionHandler:^(BOOL granted, NSError *error) {
      if (error) reject(@"E_REMINDER", @"Notification permission unavailable", error);
      else resolve(@(granted));
    }];
}

RCT_EXPORT_METHOD(schedule:(NSArray<NSDictionary *> *)entries resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject) {
  UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
  NSMutableArray<NSString *> *identifiers = [NSMutableArray array];
  for (NSUInteger index = 1; index <= 7; index++) {
    [identifiers addObject:[NSString stringWithFormat:@"study-reminder-%lu", (unsigned long)index]];
  }
  [center removePendingNotificationRequestsWithIdentifiers:identifiers];
  [center removeDeliveredNotificationsWithIdentifiers:identifiers];

  dispatch_group_t requests = dispatch_group_create();
  __block NSError *failure;
  NSObject *lock = [NSObject new];
  for (NSUInteger index = 0; index < MIN(entries.count, identifiers.count); index++) {
    NSDictionary *entry = entries[index];
    NSDate *date = [NSDate dateWithTimeIntervalSince1970:[entry[@"at"] doubleValue] / 1000];
    NSTimeInterval interval = [date timeIntervalSinceNow];
    if (interval < 1) continue;
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = entry[@"title"];
    content.body = entry[@"body"];
    content.sound = UNNotificationSound.defaultSound;
    UNTimeIntervalNotificationTrigger *trigger = [UNTimeIntervalNotificationTrigger triggerWithTimeInterval:interval repeats:NO];
    UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:identifiers[index] content:content trigger:trigger];
    dispatch_group_enter(requests);
    [center addNotificationRequest:request withCompletionHandler:^(NSError *error) {
      if (error) @synchronized(lock) { failure = error; }
      dispatch_group_leave(requests);
    }];
  }
  dispatch_group_notify(requests, dispatch_get_main_queue(), ^{
    if (failure) reject(@"E_REMINDER", @"Could not schedule reminders", failure);
    else resolve(nil);
  });
}

@end
