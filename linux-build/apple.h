/* The few system classes and methods this app calls, declared by hand so it can
 * be compiled without Xcode. Classes are looked up by name when the app runs. */
#import <stdbool.h>
#ifndef HOST_TEST
typedef bool BOOL;
#define YES ((BOOL)1)
#define NO ((BOOL)0)
#define nil ((id)0)
typedef long NSInteger;
typedef unsigned long NSUInteger;
typedef unsigned short unichar;
typedef double NSTimeInterval;
typedef double CGFloat;
typedef struct { CGFloat x, y; } CGPoint;
typedef struct { CGFloat width, height; } CGSize;
typedef struct { CGPoint origin; CGSize size; } CGRect;

@protocol NSObject
- (BOOL)isEqual:(id)other;
- (BOOL)isKindOfClass:(Class)c;
- (id)retain;
- (oneway void)release;
- (id)autorelease;
@end
__attribute__((objc_root_class)) @interface NSObject <NSObject> { Class isa; }
+ (id)alloc;
+ (id)new;
- (id)init;
- (void)performSelector:(SEL)s withObject:(id)o afterDelay:(NSTimeInterval)t;
+ (void)cancelPreviousPerformRequestsWithTarget:(id)t selector:(SEL)s object:(id)o;
@end
@interface NSString : NSObject
- (id)initWithData:(id)d encoding:(NSUInteger)e;
- (NSUInteger)length;
- (unichar)characterAtIndex:(NSUInteger)i;
- (NSString *)stringByAppendingString:(NSString *)s;
- (BOOL)isEqualToString:(NSString *)s;
@end
@interface NSObject (Used)
+ (id)dictionary;
+ (id)dictionaryWithObjects:(const id[])o forKeys:(const id[])k count:(NSUInteger)n;
+ (id)dictionaryWithDictionary:(id)d;
+ (id)array;
+ (id)arrayWithObject:(id)o;
+ (id)arrayWithObjects:(const id[])o count:(NSUInteger)n;
- (id)objectForKey:(id)k;
- (void)setObject:(id)o forKey:(id)k;
- (NSUInteger)count;
- (id)objectAtIndex:(NSUInteger)i;
+ (id)dataWithBytes:(const void *)b length:(NSUInteger)n;
- (const void *)bytes;
+ (id)numberWithInt:(int)i;
- (int)intValue;
+ (id)stringWithUTF8String:(const char *)s;
+ (id)standardUserDefaults;
- (id)dictionaryForKey:(id)k;
+ (id)dataWithJSONObject:(id)o options:(NSUInteger)f error:(id *)e;
+ (id)mainBundle;
- (id)URLForResource:(id)n withExtension:(id)e;
- (id)URLByAppendingPathComponent:(id)c;
- (id)initWithUUIDString:(id)s;
- (id)UUIDString;
@end
#else
#import <Foundation/Foundation.h>
#import <objc/runtime.h>
typedef NSRect CGRect;
#endif

@interface NSObject (Apple)
// UIKit
+ (id)sharedApplication;
- (void)setIdleTimerDisabled:(BOOL)b;
+ (id)mainScreen;
- (CGRect)bounds;
- (id)initWithFrame:(CGRect)r;
- (void)setRootViewController:(id)c;
- (void)makeKeyAndVisible;
- (void)setView:(id)v;
- (void)setOverrideUserInterfaceStyle:(NSInteger)s;
- (void)setBackgroundColor:(id)c;
- (void)setOpaque:(BOOL)b;
+ (id)colorWithRed:(CGFloat)r green:(CGFloat)g blue:(CGFloat)b alpha:(CGFloat)a;
- (id)scrollView;
- (void)setBounces:(BOOL)b;
- (void)setContentInsetAdjustmentBehavior:(NSInteger)b;
// WebKit
- (void)addScriptMessageHandler:(id)h name:(id)n;
- (void)addUserScript:(id)s;
- (id)initWithSource:(id)s injectionTime:(NSInteger)t forMainFrameOnly:(BOOL)m;
- (void)setUserContentController:(id)c;
- (id)initWithFrame:(CGRect)r configuration:(id)c;
- (void)setAllowsLinkPreview:(BOOL)b;
- (id)loadFileURL:(id)u allowingReadAccessToURL:(id)f;
- (void)evaluateJavaScript:(id)s completionHandler:(id)h;
- (id)body;
// CoreBluetooth
- (id)initWithDelegate:(id)d queue:(id)q;
- (NSInteger)state;
- (id)retrieveConnectedPeripheralsWithServices:(id)s;
- (id)retrievePeripheralsWithIdentifiers:(id)s;
- (void)scanForPeripheralsWithServices:(id)s options:(id)o;
- (void)stopScan;
- (void)connectPeripheral:(id)p options:(id)o;
- (void)cancelPeripheralConnection:(id)p;
+ (id)UUIDWithString:(id)s;
- (id)UUID;
- (id)identifier;
- (id)name;
- (void)setDelegate:(id)d;
- (id)services;
- (id)characteristics;
- (BOOL)isNotifying;
- (id)value;
- (void)discoverServices:(id)s;
- (void)discoverCharacteristics:(id)c forService:(id)s;
- (void)setNotifyValue:(BOOL)b forCharacteristic:(id)c;
- (void)writeValue:(id)d forCharacteristic:(id)c type:(NSInteger)t;
@end

@protocol Characteristic
- (NSUInteger)properties;
@end

@protocol UIApplicationDelegate <NSObject>
@end
@protocol WKScriptMessageHandler <NSObject>
- (void)userContentController:(id)c didReceiveScriptMessage:(id)m;
@end
@protocol CBCentralManagerDelegate <NSObject>
- (void)centralManagerDidUpdateState:(id)c;
@end
@protocol CBPeripheralDelegate <NSObject>
@end

#ifndef HOST_TEST
extern id objc_getClass(const char *name);
#endif
extern int UIApplicationMain(int argc, char *argv[], NSString *principal, NSString *delegate);
#define CLS(n) ((id)objc_getClass(#n))
