#import "CuTitSocialMediaFiles.h"
#import <CommonCrypto/CommonDigest.h>
#import <Security/Security.h>
#import <sys/stat.h>
#import <fcntl.h>
#import <unistd.h>
#import <errno.h>
#import <string.h>
#import <math.h>

static const NSUInteger kOwnerRows = 200, kReceipts = 256, kReserve = 32 * 1024 * 1024;
static NSString *const kPayload = @"payload.bin", *const kMeta = @"meta.json";
static NSString *const kScope = @"managed-social-outbox-v1";
static void Require(BOOL ok) { if (!ok) @throw [NSException exceptionWithName:@"CuTitSocialMediaError" reason:@"Invalid or unavailable media" userInfo:nil]; }
static BOOL Match(NSString *value, NSString *regex) {
  if (![value isKindOfClass:NSString.class]) return NO;
  NSRange range = [value rangeOfString:regex options:NSRegularExpressionSearch];
  return range.location == 0 && range.length == value.length;
}
BOOL CuTitSocialUUID(NSString *value) { return Match(value, @"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"); }
static BOOL Hex(NSString *value) { return Match(value,@"[0-9a-f]{64}"); }
static BOOL Ref(NSString *value) { return Match(value,@"v1_[0-9a-f]{64}"); }
static BOOL TempRow(NSString *name) { return [name hasPrefix:@"pending-"] && CuTitSocialUUID([name substringFromIndex:8]); }
static BOOL TempFile(NSString *name) { return [name hasPrefix:@"ct-write-"] && [name hasSuffix:@".part"] && name.length==9+36+5 && CuTitSocialUUID([name substringWithRange:NSMakeRange(9,36)]); }
static NSString *Digest(NSData *data) {
  unsigned char result[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes, (CC_LONG)data.length, result);
  NSMutableString *hex = [NSMutableString stringWithCapacity:64];
  for (NSUInteger i=0;i<sizeof(result);i++) [hex appendFormat:@"%02x",result[i]];
  return hex;
}
static NSString *Hash(NSString *value) { return Digest([value dataUsingEncoding:NSUTF8StringEncoding]); }
static NSString *Join(NSArray<NSString *> *values) { const unichar zero=0; return [values componentsJoinedByString:[NSString stringWithCharacters:&zero length:1]]; }
NSString *CuTitSocialCurrentAccount(void) {
  if (!NSThread.isMainThread) return nil;
  NSString *service = [[NSBundle mainBundle].bundleIdentifier stringByAppendingString:@".session"];
  if (!service.length) return nil;
  NSDictionary *query = @{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService:service, (__bridge id)kSecAttrAccount:@"becutit.auth",
    (__bridge id)kSecReturnData:@YES, (__bridge id)kSecMatchLimit:(__bridge id)kSecMatchLimitOne};
  CFTypeRef item = NULL;
  OSStatus status=SecItemCopyMatching((__bridge CFDictionaryRef)query,&item);
  if (status!=errSecSuccess || !item) { if (item) CFRelease(item); return nil; }
  id raw=CFBridgingRelease(item);
  if (![raw isKindOfClass:NSData.class] || [raw length]>65536) return nil;
  id auth=[NSJSONSerialization JSONObjectWithData:raw options:0 error:nil];
  if (![auth isKindOfClass:NSDictionary.class]) return nil;
  id owner=auth[@"userId"], refresh=auth[@"refreshToken"];
  if (![auth[@"kind"] isEqual:@"account"] || !CuTitSocialUUID(owner) || ![refresh isKindOfClass:NSString.class] || [refresh length]<20 || [refresh length]>200) return nil;
  return [owner copy]; // No credential, JSON, or Keychain status passed to JS/logs.
}
NSString *CuTitSocialMime(NSString *raw) {
  if (![raw isKindOfClass:NSString.class]) return nil;
  NSString *v=[[[raw componentsSeparatedByString:@";"] firstObject] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].lowercaseString;
  if ([v isEqual:@"audio/m4a"] || [v isEqual:@"audio/x-m4a"]) return @"audio/mp4";
  return [@[@"image/jpeg",@"image/png",@"image/webp",@"audio/mp4",@"audio/ogg",@"audio/webm"] containsObject:v] ? v : nil;
}
NSUInteger CuTitSocialLimit(NSString *mime) { NSString *v=CuTitSocialMime(mime); return v ? ([v hasPrefix:@"image/"] ? 2 : 3)*1024*1024 : 0; }
static NSString *Text(NSData *data, NSUInteger start, NSUInteger end) {
  if (end>data.length || start>end) return @"";
  return [[NSString alloc] initWithData:[data subdataWithRange:NSMakeRange(start,end-start)] encoding:NSISOLatin1StringEncoding] ?: @"";
}
NSString *CuTitSocialSniff(NSData *data) {
  const uint8_t *b=data.bytes; NSUInteger n=data.length;
  if ([Text(data,0,4) isEqual:@"OggS"]) return @"audio/ogg";
  if (n>=8 && !memcmp(b,"\x89PNG\r\n\x1a\n",8)) return @"image/png";
  if (n>=3 && b[0]==0xff && b[1]==0xd8 && b[2]==0xff) return @"image/jpeg";
  if ([Text(data,0,4) isEqual:@"RIFF"] && [Text(data,8,12) isEqual:@"WEBP"]) return @"image/webp";
  NSArray *brands=@[@"isom",@"iso2",@"iso3",@"iso4",@"iso5",@"iso6",@"iso7",@"iso8",@"iso9",@"mp41",@"mp42",@"mp71",@"avc1",@"M4V ",@"M4VH",@"M4VP",@"dash",@"MSNV",@"f4v ",@"3gp4",@"3gp5",@"3gp6",@"3gp7",@"3g2a",@"M4A "];
  if ([Text(data,4,8) isEqual:@"ftyp"] && [brands containsObject:Text(data,8,12)]) return @"audio/mp4";
  if (n>=4 && b[0]==0x1a && b[1]==0x45 && b[2]==0xdf && b[3]==0xa3 && [Text(data,0,MIN(n,64)) containsString:@"webm"]) return @"audio/webm";
  return nil;
}
static NSString *Ext(NSString *mime) { return @{@"image/jpeg":@"jpg",@"image/png":@"png",@"image/webp":@"webp",@"audio/mp4":@"m4a",@"audio/ogg":@"ogg",@"audio/webm":@"webm"}[mime]; }
NSString *CuTitSocialSafeName(NSString *raw, NSString *mime) {
  NSString *name=[raw isKindOfClass:NSString.class] ? [raw stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet] : @"";
  NSMutableCharacterSet *bad=[NSCharacterSet.controlCharacterSet mutableCopy]; [bad addCharactersInString:@"/\\\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069"];
  if (name.length && name.length<=120 && ![name isEqual:@"."] && ![name isEqual:@".."] && [name rangeOfCharacterFromSet:bad].location==NSNotFound) {
    name=[name stringByReplacingOccurrencesOfString:@"[^A-Za-z0-9_.-]" withString:@"_" options:NSRegularExpressionSearch range:NSMakeRange(0,name.length)];
    if (name.length && ![name isEqual:@"."] && ![name isEqual:@".."]) return name;
  }
  return [NSString stringWithFormat:@"%@.%@",[mime hasPrefix:@"image/"]?@"photo":@"voice",Ext(mime) ?: @"m4a"];
}
static BOOL PickName(NSString *name, NSString *mime) {
  NSString *ext=Ext(mime), *prefix=[mime isEqual:@"image/jpeg"]?@"cutit-upload-":@"cutit-voice-";
  if (![mime isEqual:@"image/jpeg"] && ![mime hasPrefix:@"audio/"]) return NO;
  NSString *suffix=[@"." stringByAppendingString:ext ?: @"invalid"];
  return [name hasPrefix:prefix] && [name hasSuffix:suffix] && name.length==prefix.length+36+suffix.length && CuTitSocialUUID([name substringWithRange:NSMakeRange(prefix.length,36)]);
}
static BOOL Exists(NSURL *url) { struct stat st; int r=lstat(url.fileSystemRepresentation,&st); Require(r==0 || errno==ENOENT); return r==0; }
static BOOL Kind(NSURL *url, BOOL dir) { struct stat st; return lstat(url.fileSystemRepresentation,&st)==0 && (dir?S_ISDIR(st.st_mode):S_ISREG(st.st_mode)); }
static NSURL *Canonical(NSURL *url) { return url.URLByStandardizingPath.URLByResolvingSymlinksInPath; }
static NSURL *Child(NSURL *parent, NSString *name) {
  Require(name.length && ![name isEqual:@"."] && ![name isEqual:@".."] && [name rangeOfString:@"/"].location==NSNotFound && [name rangeOfString:@"\\"].location==NSNotFound);
  NSURL *url=[parent URLByAppendingPathComponent:name];
  Require([url.URLByDeletingLastPathComponent.path isEqual:parent.path] && [url.path isEqual:Canonical(url).path]);
  return url;
}
static void Protect(NSURL *url) {
  Require([[NSFileManager defaultManager] setAttributes:@{NSFileProtectionKey:NSFileProtectionCompleteUntilFirstUserAuthentication} ofItemAtPath:url.path error:nil]);
  Require([url setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil]);
}
static NSURL *Folder(NSURL *parent, NSString *name, BOOL create) {
  NSURL *dir=Child(parent,name);
  if (!Exists(dir) && create) {
    Require(Kind(parent,YES));
    Require([[NSFileManager defaultManager] createDirectoryAtURL:dir withIntermediateDirectories:NO attributes:@{NSFileProtectionKey:NSFileProtectionCompleteUntilFirstUserAuthentication} error:nil]);
    Protect(dir);
  }
  if (Exists(dir)) Require(Kind(dir,YES));
  return dir;
}
static NSArray<NSString *> *Names(NSURL *dir) { if (!Exists(dir)) return @[]; Require(Kind(dir,YES)); NSArray *v=[[NSFileManager defaultManager] contentsOfDirectoryAtPath:dir.path error:nil]; Require(v!=nil); return v; }
static void UnlinkFile(NSURL *url) { if (!Exists(url)) return; Require(Kind(url,NO)); Require(unlink(url.fileSystemRepresentation)==0); }
static void EmptyDir(NSURL *url) { if (!Exists(url)) return; Require(Kind(url,YES) && Names(url).count==0); Require(rmdir(url.fileSystemRepresentation)==0); }
static NSData *Read(NSURL *url, NSUInteger max, NSUInteger expected) {
  Require(max>0 && [url.path isEqual:Canonical(url).path]);
  int fd=open(url.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW|O_CLOEXEC); Require(fd>=0);
  @try {
    struct stat info; Require(fstat(fd,&info)==0 && S_ISREG(info.st_mode) && info.st_size>0 && (uint64_t)info.st_size<=max && (!expected || info.st_size==(off_t)expected));
    NSMutableData *data=[NSMutableData dataWithLength:(NSUInteger)info.st_size];
    uint8_t *p=data.mutableBytes; NSUInteger offset=0;
    while(offset<data.length) { ssize_t n=read(fd,p+offset,data.length-offset); if(n<0 && errno==EINTR)continue; Require(n>0); offset+=(NSUInteger)n; }
    uint8_t extra; ssize_t n; do { n=read(fd,&extra,1); } while(n<0&&errno==EINTR); Require(n==0);
    return data;
  } @finally { close(fd); }
}
static void Write(NSURL *url, NSData *data) {
  Require(data.length && [url.path isEqual:Canonical(url).path] && (!Exists(url)||Kind(url,NO)));
  NSURL *tmp=Child(url.URLByDeletingLastPathComponent,[NSString stringWithFormat:@"ct-write-%@.part",NSUUID.UUID.UUIDString.lowercaseString]);
  int fd=open(tmp.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC,0600); Require(fd>=0);
  @try {
    Protect(tmp); const uint8_t *bytes=data.bytes; NSUInteger offset=0;
    while(offset<data.length) { ssize_t written=write(fd,bytes+offset,data.length-offset); if(written<0&&errno==EINTR)continue; Require(written>0); offset+=(NSUInteger)written; }
    Require(fsync(fd)==0); int closed=close(fd); fd=-1; Require(closed==0);
    // Same-directory atomic commit, with an exact known temporary filename.
    Require(rename(tmp.fileSystemRepresentation,url.fileSystemRepresentation)==0); Protect(url);
  } @finally { if(fd>=0)close(fd); if(Exists(tmp))UnlinkFile(tmp); }
}
static NSDictionary *JSON(NSURL *url, NSUInteger limit) { id obj=[NSJSONSerialization JSONObjectWithData:Read(url,limit,0) options:0 error:nil]; Require([obj isKindOfClass:NSDictionary.class]); return obj; }
static void WriteJSON(NSURL *url, NSDictionary *object) { NSData *data=[NSJSONSerialization dataWithJSONObject:object options:0 error:nil]; Require(data!=nil); Write(url,data); }
static NSString *Reference(NSString *owner, NSString *cid, NSString *message, NSString *sha, NSUInteger size, NSString *mime) {
  return [@"v1_" stringByAppendingString:Hash(Join(@[owner,cid,message,sha,[NSString stringWithFormat:@"%lu",(unsigned long)size],mime]))];
}

@interface CuTitSocialMediaFiles ()
@property(nonatomic,strong) NSURL *managedBase;
@property(nonatomic,strong) NSURL *pickerBase;
@end
@implementation CuTitSocialMediaFiles
+ (instancetype)shared {
  static CuTitSocialMediaFiles *files; Require(NSThread.isMainThread);
  if (!files) {
    NSFileManager *fm=NSFileManager.defaultManager;
    NSURL *support=[fm URLForDirectory:NSApplicationSupportDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:YES error:nil];
    NSURL *cache=[fm URLForDirectory:NSCachesDirectory inDomain:NSUserDomainMask appropriateForURL:nil create:YES error:nil];
    Require(support && cache); files=[[self alloc] initWithManagedBase:support pickerBase:cache];
  } return files;
}
- (instancetype)initWithManagedBase:(NSURL *)managedBase pickerBase:(NSURL *)pickerBase {
  if ((self=[super init])) { _managedBase=Canonical(managedBase); _pickerBase=Canonical(pickerBase); Require(Kind(_managedBase,YES)&&Kind(_pickerBase,YES)); } return self;
}
- (NSURL *)pickerOwner:(NSString *)owner create:(BOOL)create { Require(CuTitSocialUUID(owner)); return Folder(Folder(self.pickerBase,@"cutit-social-picker-v1",create),Hash(owner),create); }
- (NSURL *)managedOwner:(NSString *)owner create:(BOOL)create { Require(CuTitSocialUUID(owner)); return Folder(Folder(self.managedBase,@"cutit-social-outbox-media-v1",create),Hash(owner),create); }
- (NSURL *)rowOwner:(NSString *)owner cid:(NSString *)cid message:(NSString *)message create:(BOOL)create { Require(CuTitSocialUUID(cid)&&CuTitSocialUUID(message)); return Folder([self managedOwner:owner create:create],Hash(Join(@[cid,message])),NO); }
- (NSURL *)receiptRoot:(BOOL)create { return Folder(self.managedBase,@"cutit-social-outbox-receipts-v1",create); }
- (NSDictionary *)readReceiptURL:(NSURL *)url {
  NSDictionary *r=JSON(url,8192);
  Require(r.count==4 && [r[@"scope"] isEqual:kScope] && Hex(r[@"owner"]) && Hex(r[@"operation"]) && [@[@"PREPARED",@"CONFIRMED",@"COMPLETED"] containsObject:r[@"phase"]]);
  Require([url.lastPathComponent isEqual:[r[@"operation"] stringByAppendingString:@".json"]]); return r;
}
- (BOOL)ownerHasConfirmedDeletion:(NSString *)owner {
  Require(CuTitSocialUUID(owner)); NSURL *dir=[self receiptRoot:NO];
  for (NSString *name in Names(dir)) { if(TempFile(name)){Require(Kind(Child(dir,name),NO));continue;} Require([name hasSuffix:@".json"]&&Hex([name stringByDeletingPathExtension])); NSDictionary *r=[self readReceiptURL:Child(dir,name)]; if ([r[@"owner"] isEqual:Hash(owner)]&&[r[@"phase"] isEqual:@"CONFIRMED"]) return YES; }
  return NO;
}
- (NSURL *)newPickerURLForOwner:(NSString *)owner mime:(NSString *)mime {
  mime=CuTitSocialMime(mime); Require(mime!=nil && ![self ownerHasConfirmedDeletion:owner]);
  NSString *ext=Ext(mime), *prefix=[mime isEqual:@"image/jpeg"]?@"cutit-upload-":@"cutit-voice-";
  NSString *name=[NSString stringWithFormat:@"%@%@.%@",prefix,NSUUID.UUID.UUIDString.lowercaseString,ext]; Require(PickName(name,mime));
  NSURL *url=Child([self pickerOwner:owner create:YES],name); Require(!Exists(url)); return url;
}
- (NSURL *)checkedPicker:(NSURL *)url owner:(NSString *)owner mime:(NSString *)mime {
  Require(url.isFileURL && !url.host.length && !url.query.length && !url.fragment.length && PickName(url.lastPathComponent,mime));
  NSURL *target=Child([self pickerOwner:owner create:NO],url.lastPathComponent); Require([url.path isEqual:target.path]); return target;
}
- (void)savePickerData:(NSData *)data URL:(NSURL *)url owner:(NSString *)owner mime:(NSString *)mime {
  NSURL *target=[self checkedPicker:url owner:owner mime:mime]; Require(!Exists(target) && data.length<=CuTitSocialLimit(mime) && [CuTitSocialSniff(data) isEqual:mime]); Write(target,data);
}
- (NSData *)readPickerURL:(NSURL *)url owner:(NSString *)owner mime:(NSString *)mime expectedSize:(NSUInteger)size {
  Require(mime!=nil); NSURL *target=[self checkedPicker:url owner:owner mime:mime]; NSData *data=Read(target,CuTitSocialLimit(mime),size); Require([CuTitSocialSniff(data) isEqual:mime]); Protect(target); return data;
}
- (void)cleanupPickerURL:(NSURL *)url owner:(NSString *)owner {
  for (NSString *mime in @[@"image/jpeg",@"audio/mp4",@"audio/ogg",@"audio/webm"]) if (PickName(url.lastPathComponent,mime)) { UnlinkFile([self checkedPicker:url owner:owner mime:mime]); return; }
  Require(NO);
}
- (NSDictionary *)metadataOwner:(NSString *)owner cid:(NSString *)cid message:(NSString *)message row:(NSURL *)row {
  NSDictionary *meta=JSON(Child(row,kMeta),8192);
  Require(meta.count==5 && Ref(meta[@"ref"]) && Hex(meta[@"sha256"]) && [meta[@"size"] isKindOfClass:NSNumber.class] && [meta[@"type"] isKindOfClass:NSString.class] && [meta[@"name"] isKindOfClass:NSString.class]);
  double raw=[meta[@"size"] doubleValue]; Require(isfinite(raw)&&raw>0&&floor(raw)==raw&&raw<=3*1024*1024); NSUInteger size=(NSUInteger)raw; NSString *mime=meta[@"type"];
  Require(size>0&&size<=CuTitSocialLimit(mime)&&[CuTitSocialMime(mime) isEqual:mime]&&[meta[@"name"] isEqual:CuTitSocialSafeName(meta[@"name"],mime)]&&[meta[@"ref"] isEqual:Reference(owner,cid,message,meta[@"sha256"],size,mime)]);
  NSData *data=Read(Child(row,kPayload),CuTitSocialLimit(mime),size); Require([CuTitSocialSniff(data) isEqual:mime]&&[Digest(data) isEqual:meta[@"sha256"]]); return meta;
}
- (NSDictionary *)stageOwner:(NSString *)owner cid:(NSString *)cid message:(NSString *)message source:(NSURL *)source mime:(NSString *)mime size:(NSUInteger)size name:(NSString *)name {
  mime=CuTitSocialMime(mime); Require(CuTitSocialUUID(owner)&&CuTitSocialUUID(cid)&&CuTitSocialUUID(message)&&mime!=nil&&size>0&&size<=CuTitSocialLimit(mime)&&![self ownerHasConfirmedDeletion:owner]);
  NSData *data=[self readPickerURL:source owner:owner mime:mime expectedSize:size]; NSString *sha=Digest(data);
  NSDictionary *meta=@{@"ref":Reference(owner,cid,message,sha,size,mime),@"sha256":sha,@"size":@(size),@"type":mime,@"name":CuTitSocialSafeName(name,mime)};
  NSURL *row=[self rowOwner:owner cid:cid message:message create:YES];
  if (Exists(row)) { Require([[self metadataOwner:owner cid:cid message:message row:row] isEqual:meta]); return meta; }
  NSURL *dir=[self managedOwner:owner create:YES]; Require(Names(dir).count<kOwnerRows);
  id space=nil; Require([dir getResourceValue:&space forKey:NSURLVolumeAvailableCapacityKey error:nil] && [space isKindOfClass:NSNumber.class] && [space unsignedLongLongValue]>size+kReserve);
  NSURL *temp=Folder(dir,[ @"pending-" stringByAppendingString:NSUUID.UUID.UUIDString.lowercaseString],YES);
  @try {
    Write(Child(temp,kPayload),data); WriteJSON(Child(temp,kMeta),meta);
    Require([[self metadataOwner:owner cid:cid message:message row:temp] isEqual:meta]);
    Require(!Exists(row)&&[[NSFileManager defaultManager] moveItemAtURL:temp toURL:row error:nil]); Protect(row);
    Require([[self metadataOwner:owner cid:cid message:message row:row] isEqual:meta]);
    return meta;
  } @finally { if (Exists(temp)) { UnlinkFile(Child(temp,kPayload)); UnlinkFile(Child(temp,kMeta)); EmptyDir(temp); } }
}
- (NSDictionary *)resolveOwner:(NSString *)owner cid:(NSString *)cid message:(NSString *)message ref:(NSString *)ref digest:(NSString *)digest size:(NSUInteger)size mime:(NSString *)mime {
  Require(Ref(ref)&&Hex(digest)&&![self ownerHasConfirmedDeletion:owner]); mime=CuTitSocialMime(mime); Require(mime!=nil);
  NSURL *row=[self rowOwner:owner cid:cid message:message create:NO]; NSDictionary *meta=[self metadataOwner:owner cid:cid message:message row:row];
  Require([meta[@"ref"] isEqual:ref]&&[meta[@"sha256"] isEqual:digest]&&[meta[@"size"] unsignedIntegerValue]==size&&[meta[@"type"] isEqual:mime]);
  return @{@"uri":Child(row,kPayload).absoluteString,@"name":meta[@"name"],@"type":mime,@"size":@(size)};
}
- (void)removeOwner:(NSString *)owner cid:(NSString *)cid message:(NSString *)message ref:(NSString *)ref {
  Require(Ref(ref)); NSURL *row=[self rowOwner:owner cid:cid message:message create:NO]; if(!Exists(row))return; if(!Names(row).count){ EmptyDir(row);return; }
  // A partial remove after crash may have metadata only; authorize exact ref
  // against immutable metadata and verify payload whenever it still exists.
  NSDictionary *m=JSON(Child(row,kMeta),8192); Require([m[@"ref"] isEqual:ref]&&Hex(m[@"sha256"])&&[m[@"type"] isKindOfClass:NSString.class]&&[m[@"size"] isKindOfClass:NSNumber.class]);
  Require([ref isEqual:Reference(owner,cid,message,m[@"sha256"],[m[@"size"] unsignedIntegerValue],m[@"type"])]);
  NSURL *payload=Child(row,kPayload); if(Exists(payload)) [self metadataOwner:owner cid:cid message:message row:row];
  for(NSString *n in Names(row)) Require([n isEqual:kPayload]||[n isEqual:kMeta]);
  UnlinkFile(payload); UnlinkFile(Child(row,kMeta)); EmptyDir(row);
}
- (void)clearManagedOwner:(NSString *)owner {
  NSURL *dir=[self managedOwner:owner create:NO], *picker=[self pickerOwner:owner create:NO];
  NSArray *rows=Names(dir), *picked=Names(picker);
  for(NSString *name in picked) {
    BOOL known=TempFile(name); for(NSString *mime in @[@"image/jpeg",@"audio/mp4",@"audio/ogg",@"audio/webm"]) if(PickName(name,mime))known=YES;
    Require(known&&Kind(Child(picker,name),NO));
  }
  // Full preflight before any deletion; symlinks/unknown names stay untouched.
  for(NSString *row in rows) { Require(Hex(row)||TempRow(row)); NSURL *r=Child(dir,row); Require(Kind(r,YES)); for(NSString *name in Names(r)) { Require(([name isEqual:kMeta]||[name isEqual:kPayload]||TempFile(name))&&Kind(Child(r,name),NO)); } }
  for(NSString *row in rows) { NSURL *r=Child(dir,row); for(NSString *name in Names(r)) UnlinkFile(Child(r,name)); EmptyDir(r); } EmptyDir(dir);
  for(NSString *name in picked) UnlinkFile(Child(picker,name)); EmptyDir(picker);
}
- (NSURL *)receiptForOwner:(NSString *)owner operation:(NSString *)operation create:(BOOL)create { Require(CuTitSocialUUID(owner)&&CuTitSocialUUID(operation)); return Child([self receiptRoot:create],[Hash(operation) stringByAppendingString:@".json"]); }
- (NSDictionary *)exactReceipt:(NSURL *)url owner:(NSString *)owner operation:(NSString *)operation {
  NSDictionary *r=[self readReceiptURL:url]; Require([r[@"owner"] isEqual:Hash(owner)]&&[r[@"operation"] isEqual:Hash(operation)]); return r;
}
- (void)prepareDeletionOwner:(NSString *)owner operation:(NSString *)operation {
  NSURL *url=[self receiptForOwner:owner operation:operation create:YES]; if(Exists(url)) { [self exactReceipt:url owner:owner operation:operation]; return; }
  Require(Names([self receiptRoot:NO]).count<kReceipts); WriteJSON(url,@{@"scope":kScope,@"owner":Hash(owner),@"operation":Hash(operation),@"phase":@"PREPARED"});
}
- (void)confirmDeletionOwner:(NSString *)owner operation:(NSString *)operation {
  NSURL *url=[self receiptForOwner:owner operation:operation create:NO]; NSMutableDictionary *r=[[self exactReceipt:url owner:owner operation:operation] mutableCopy];
  if ([r[@"phase"] isEqual:@"PREPARED"]) { r[@"phase"]=@"CONFIRMED"; WriteJSON(url,r); Require([[[self exactReceipt:url owner:owner operation:operation] objectForKey:@"phase"] isEqual:@"CONFIRMED"]); }
}
- (void)finishDeletionOwner:(NSString *)owner operation:(NSString *)operation {
  NSURL *url=[self receiptForOwner:owner operation:operation create:NO]; NSMutableDictionary *r=[[self exactReceipt:url owner:owner operation:operation] mutableCopy];
  Require(![r[@"phase"] isEqual:@"PREPARED"]); if([r[@"phase"] isEqual:@"COMPLETED"])return;
  [self clearManagedOwner:owner]; r[@"phase"]=@"COMPLETED"; WriteJSON(url,r); Require([[[self exactReceipt:url owner:owner operation:operation] objectForKey:@"phase"] isEqual:@"COMPLETED"]);
}
@end
