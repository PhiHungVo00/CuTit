#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

// Internal native-only, no raw session content exported. Both this and the
// existing CuTitSecureStorage get/set/remove execute on the main queue.
FOUNDATION_EXPORT NSString * _Nullable CuTitSocialCurrentAccount(void);
FOUNDATION_EXPORT NSString * _Nullable CuTitSocialMime(NSString *raw);
FOUNDATION_EXPORT NSString * _Nullable CuTitSocialSniff(NSData *data);
FOUNDATION_EXPORT NSUInteger CuTitSocialLimit(NSString *mime);
FOUNDATION_EXPORT BOOL CuTitSocialUUID(NSString *value);
FOUNDATION_EXPORT NSString *CuTitSocialSafeName(NSString *raw, NSString *mime);

// Exceptions are local fixed-code validation/storage failures; callers catch and
// reject the promise with a generic error. No arbitrary external paths accepted.
@interface CuTitSocialMediaFiles : NSObject
+ (instancetype)shared;
- (instancetype)initWithManagedBase:(NSURL *)managedBase pickerBase:(NSURL *)pickerBase;
- (BOOL)ownerHasConfirmedDeletion:(NSString *)owner;
- (NSURL *)newPickerURLForOwner:(NSString *)owner mime:(NSString *)mime;
- (void)savePickerData:(NSData *)data URL:(NSURL *)url owner:(NSString *)owner mime:(NSString *)mime;
- (NSData *)readPickerURL:(NSURL *)url owner:(NSString *)owner mime:(NSString *)mime expectedSize:(NSUInteger)size;
- (void)cleanupPickerURL:(NSURL *)url owner:(NSString *)owner;
- (NSDictionary *)stageOwner:(NSString *)owner cid:(NSString *)cid message:(NSString *)message
                      source:(NSURL *)source mime:(NSString *)mime size:(NSUInteger)size name:(NSString *)name;
- (NSDictionary *)resolveOwner:(NSString *)owner cid:(NSString *)cid message:(NSString *)message
                            ref:(NSString *)ref digest:(NSString *)digest size:(NSUInteger)size mime:(NSString *)mime;
- (void)removeOwner:(NSString *)owner cid:(NSString *)cid message:(NSString *)message ref:(NSString *)ref;
- (void)clearManagedOwner:(NSString *)owner;
- (void)prepareDeletionOwner:(NSString *)owner operation:(NSString *)operation;
- (void)confirmDeletionOwner:(NSString *)owner operation:(NSString *)operation;
- (void)finishDeletionOwner:(NSString *)owner operation:(NSString *)operation;
@end

NS_ASSUME_NONNULL_END
