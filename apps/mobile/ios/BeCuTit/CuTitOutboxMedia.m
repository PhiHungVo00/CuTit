#import <React/RCTBridgeModule.h>
#import "CuTitSocialMediaFiles.h"
#import <math.h>

@interface CuTitOutboxMedia : NSObject <RCTBridgeModule>
@end
@implementation CuTitOutboxMedia
RCT_EXPORT_MODULE()
+ (BOOL)requiresMainQueueSetup { return NO; }
// The existing CuTitSecureStorage uses precisely this queue. Account verification
// and each bounded file operation are synchronous here, not a check-then-async
// race with Keychain get/set/remove or a new account.
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }
- (void)runOwner:(NSString *)owner resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
       operation:(id (^)(CuTitSocialMediaFiles *))operation {
  @try {
    if (!CuTitSocialUUID(owner) || ![CuTitSocialCurrentAccount() isEqual:owner]) {
      reject(@"E_OUTBOX_OWNER",@"Attachment owner unavailable",nil); return;
    }
    resolve(operation(CuTitSocialMediaFiles.shared));
  } @catch (__unused NSException *exception) { reject(@"E_OUTBOX_MEDIA",@"Managed attachment unavailable",nil); }
}
- (NSUInteger)validSize:(double)size mime:(NSString *)mime {
  if (!isfinite(size) || floor(size)!=size || size<=0 || size>(double)CuTitSocialLimit(mime))
    @throw [NSException exceptionWithName:@"CuTitSocialSize" reason:@"Invalid attachment size" userInfo:nil];
  return (NSUInteger)size;
}
RCT_EXPORT_METHOD(stagePickedOutboxMedia:(NSString *)ownerId cid:(NSString *)cid clientMsgId:(NSString *)clientMsgId
                  sourceUri:(NSString *)sourceUri type:(NSString *)type size:(double)size name:(NSString *)name
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self runOwner:ownerId resolve:resolve reject:reject operation:^id(CuTitSocialMediaFiles *files){
    return [files stageOwner:ownerId cid:cid message:clientMsgId source:[NSURL URLWithString:sourceUri] mime:type size:[self validSize:size mime:type] name:name];
  }];
}
RCT_EXPORT_METHOD(resolveOutboxMedia:(NSString *)ownerId cid:(NSString *)cid clientMsgId:(NSString *)clientMsgId
                  ref:(NSString *)ref sha256:(NSString *)sha256 size:(double)size type:(NSString *)type
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self runOwner:ownerId resolve:resolve reject:reject operation:^id(CuTitSocialMediaFiles *files){
    return [files resolveOwner:ownerId cid:cid message:clientMsgId ref:ref digest:sha256 size:[self validSize:size mime:type] mime:type];
  }];
}
RCT_EXPORT_METHOD(removeOutboxMedia:(NSString *)ownerId cid:(NSString *)cid clientMsgId:(NSString *)clientMsgId ref:(NSString *)ref
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self runOwner:ownerId resolve:resolve reject:reject operation:^id(CuTitSocialMediaFiles *files){ [files removeOwner:ownerId cid:cid message:clientMsgId ref:ref]; return nil; }];
}
RCT_EXPORT_METHOD(clearOutboxOwner:(NSString *)ownerId resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self runOwner:ownerId resolve:resolve reject:reject operation:^id(CuTitSocialMediaFiles *files){ [files clearManagedOwner:ownerId]; return nil; }];
}
// Same durable receipt contract as Android. PREPARED never clears; confirmation
// is only called from the existing verified server-ACK account deletion hook.
RCT_EXPORT_METHOD(prepareOutboxOwnerDeletion:(NSString *)ownerId operationId:(NSString *)operationId
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self runOwner:ownerId resolve:resolve reject:reject operation:^id(CuTitSocialMediaFiles *files){ [files prepareDeletionOwner:ownerId operation:operationId]; return nil; }];
}
RCT_EXPORT_METHOD(confirmOutboxOwnerDeletion:(NSString *)ownerId operationId:(NSString *)operationId
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  [self runOwner:ownerId resolve:resolve reject:reject operation:^id(CuTitSocialMediaFiles *files){ [files confirmDeletionOwner:ownerId operation:operationId]; return nil; }];
}
RCT_EXPORT_METHOD(finishOutboxOwnerDeletion:(NSString *)ownerId operationId:(NSString *)operationId
                  resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject) {
  // Auth may now be revoked. Immutable confirmed receipt is the only authority,
  // scoped to this exact owner+operation. Completed is an idempotent tombstone.
  @try { [CuTitSocialMediaFiles.shared finishDeletionOwner:ownerId operation:operationId]; resolve(nil); }
  @catch (__unused NSException *exception) { reject(@"E_OUTBOX_MEDIA",@"Deletion receipt unavailable",nil); }
}
@end
