#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN
// Native-only offline renderer. Both RN bridge and Simulator XCTest use this
// actual ImageIO implementation with the same checked-in asset folder.
@interface CuTitChibiAvatarRenderer : NSObject
- (instancetype)initWithAssetDirectory:(NSURL *)directory;
- (nullable NSData *)previewForRecipe:(NSString *)recipe error:(NSError ** _Nullable)error;
- (nullable NSData *)jpegForRecipe:(NSString *)recipe error:(NSError ** _Nullable)error;
- (void)clearAssets;
@end
NS_ASSUME_NONNULL_END
