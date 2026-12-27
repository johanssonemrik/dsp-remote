/* A stand-in for the parts of iOS the shell uses, so main.m can be run and tested on Linux.
 * stdin:  "P <json>" a message from the page, "N <hex>" bytes from the DSP, "X" the DSP disappears, "O"/"F" Bluetooth on/off
 * stdout: "J <script>" sent to the page, "W <hex>" written to the DSP, "I <text>" things worth checking */
#import "../apple.h"
#include <poll.h>
#include <stdio.h>
#include <unistd.h>
static id gHandler, gManager; static NSInteger gState = 5;
static void out(NSString *s) { printf("%s\n", [s UTF8String]); fflush(stdout); }
@interface NSObject (Delegates)
- (BOOL)application:(id)a didFinishLaunchingWithOptions:(id)o;
- (void)centralManager:(id)c didDiscoverPeripheral:(id)p advertisementData:(id)ad RSSI:(id)r;
- (void)centralManager:(id)c didConnectPeripheral:(id)p;
- (void)centralManager:(id)c didDisconnectPeripheral:(id)p error:(id)e;
- (void)peripheral:(id)p didDiscoverServices:(id)e;
- (void)peripheral:(id)p didDiscoverCharacteristicsForService:(id)s error:(id)e;
- (void)peripheral:(id)p didUpdateNotificationStateForCharacteristic:(id)c error:(id)e;
- (void)peripheral:(id)p didUpdateValueForCharacteristic:(id)c error:(id)e;
@end
@interface CBUUID : NSObject { @public NSString *s; } @end
@implementation CBUUID
+ (id)UUIDWithString:(id)x { CBUUID *u = [[self new] autorelease]; u->s = [x copy]; return u; }
- (BOOL)isEqual:(id)o { return [o isKindOfClass:[CBUUID class]] && [((CBUUID *)o)->s isEqual:s]; }
- (NSUInteger)hash { return [s hash]; }
@end
@interface FakeChar : NSObject { @public CBUUID *u; NSUInteger props; BOOL on; id data; } @end
@implementation FakeChar
- (id)UUID { return u; } - (NSUInteger)properties { return props; } - (BOOL)isNotifying { return on; } - (id)value { return data; }
@end
@interface FakeService : NSObject { @public NSArray *chars; } @end
@implementation FakeService
- (id)UUID { return [CBUUID UUIDWithString:@"AE00"]; } - (id)characteristics { return chars; }
@end
@interface FakePeripheral : NSObject { @public id del; NSString *nm; id ident; FakeService *svc; FakeChar *rx; BOOL dsp, linked; } @end
@implementation FakePeripheral
+ (id)named:(NSString *)n dsp:(BOOL)d id:(NSString *)i {
  FakePeripheral *p = [self new]; p->nm = [n copy]; p->dsp = d; p->ident = [[NSUUID alloc] initWithUUIDString:i];
  FakeChar *tx = [FakeChar new]; tx->u = [[CBUUID UUIDWithString:@"AE01"] retain]; tx->props = 4;
  p->rx = [FakeChar new]; p->rx->u = [[CBUUID UUIDWithString:@"AE02"] retain]; p->rx->props = 16;
  p->svc = [FakeService new]; p->svc->chars = [[NSArray alloc] initWithObjects:tx, p->rx, nil]; return p; }
- (id)name { return nm; } - (id)identifier { return ident; } - (void)setDelegate:(id)d { del = d; }
- (id)services { return dsp ? [NSArray arrayWithObject:svc] : [NSArray array]; }
- (void)later:(SEL)s { [self performSelector:s withObject:nil afterDelay:0.01]; }
- (void)discoverServices:(id)s { [self later:@selector(d1)]; } - (void)d1 { [del peripheral:self didDiscoverServices:nil]; }
- (void)discoverCharacteristics:(id)c forService:(id)s { [self later:@selector(d2)]; } - (void)d2 { [del peripheral:self didDiscoverCharacteristicsForService:svc error:nil]; }
- (void)setNotifyValue:(BOOL)b forCharacteristic:(id)c { if (c != rx) out(@"I WRONG notify"); rx->on = b; [self later:@selector(d3)]; } - (void)d3 { [del peripheral:self didUpdateNotificationStateForCharacteristic:rx error:nil]; }
- (void)writeValue:(id)d forCharacteristic:(id)c type:(NSInteger)t {
  if (![[c UUID] isEqual:[CBUUID UUIDWithString:@"AE01"]] || t != 1) out(@"I WRONG write");
  NSMutableString *h = [NSMutableString string]; const unsigned char *b = [d bytes]; NSUInteger i; for (i = 0; i < [(NSData *)d length]; i++) [h appendFormat:@"%02x", b[i]]; out([@"W " stringByAppendingString:h]); }
- (void)feed:(NSData *)d { rx->data = d; if (linked) [del peripheral:self didUpdateValueForCharacteristic:rx error:nil]; }
@end
static FakePeripheral *gTV, *gDSP;
@interface CBCentralManager : NSObject { @public id del; } @end
@implementation CBCentralManager
- (id)initWithDelegate:(id)d queue:(id)q { self = [super init]; del = d; gManager = self; [self performSelector:@selector(up) withObject:nil afterDelay:0.01]; return self; }
- (void)up { [del centralManagerDidUpdateState:self]; } - (NSInteger)state { return gState; }
- (id)retrieveConnectedPeripheralsWithServices:(id)s { return [NSArray array]; }
- (id)retrievePeripheralsWithIdentifiers:(id)s { return [[s objectAtIndex:0] isEqual:[gDSP identifier]] ? [NSArray arrayWithObject:gDSP] : [NSArray array]; }
- (void)scanForPeripheralsWithServices:(id)s options:(id)o { [self performSelector:@selector(adv) withObject:nil afterDelay:0.01]; }
- (void)adv { NSNumber *r = [NSNumber numberWithInt:-55]; [del centralManager:self didDiscoverPeripheral:gTV advertisementData:[NSDictionary dictionary] RSSI:r];
  [del centralManager:self didDiscoverPeripheral:gDSP advertisementData:[NSDictionary dictionaryWithObject:@"XQ-48DSP" forKey:@"kCBAdvDataLocalName"] RSSI:r]; }
- (void)stopScan { out(@"I stopScan"); }
- (void)connectPeripheral:(id)p options:(id)o { if (((FakePeripheral *)p)->dsp && gState != 5) return; [self performSelector:@selector(did:) withObject:p afterDelay:0.02]; }
- (void)did:(id)p { ((FakePeripheral *)p)->linked = YES; [del centralManager:self didConnectPeripheral:p]; }
- (void)cancelPeripheralConnection:(id)p { ((FakePeripheral *)p)->linked = NO; out(@"I cancelled"); }
@end
@interface Any : NSObject @end
@implementation Any
+ (id)sharedApplication { static id a; if (!a) a = [self new]; return a; } + (id)mainScreen { return [[self new] autorelease]; }
- (CGRect)bounds { return NSMakeRect(0, 0, 390, 844); } - (id)initWithFrame:(CGRect)r { if (r.size.width != 390) out(@"I WRONG frame"); return [super init]; }
+ (id)colorWithRed:(CGFloat)r green:(CGFloat)g blue:(CGFloat)b alpha:(CGFloat)a { return [[self new] autorelease]; }
- (void)setIdleTimerDisabled:(BOOL)b { out(b ? @"I awake 1" : @"I awake 0"); }
- (void)setRootViewController:(id)c {} - (void)makeKeyAndVisible { out(@"I visible"); } - (void)setView:(id)v {} - (void)setOverrideUserInterfaceStyle:(NSInteger)s {}
- (void)setBackgroundColor:(id)c {} - (void)setOpaque:(BOOL)b {} - (id)scrollView { return [[Any new] autorelease]; } - (void)setBounces:(BOOL)b {} - (void)setContentInsetAdjustmentBehavior:(NSInteger)b { if (b != 2) out(@"I WRONG inset"); }
- (void)addScriptMessageHandler:(id)h name:(id)n { gHandler = h; out([@"I handler " stringByAppendingString:n]); } - (void)addUserScript:(id)s {}
- (id)initWithSource:(id)s injectionTime:(NSInteger)t forMainFrameOnly:(BOOL)m { out([@"I script " stringByAppendingString:s]); return [super init]; }
- (void)setUserContentController:(id)c {} - (id)initWithFrame:(CGRect)r configuration:(id)c { return [self initWithFrame:r]; } - (void)setAllowsLinkPreview:(BOOL)b {}
- (id)loadFileURL:(id)u allowingReadAccessToURL:(id)f { out([@"I load " stringByAppendingString:[u lastPathComponent]]); return nil; }
- (void)evaluateJavaScript:(id)s completionHandler:(id)h { out([@"J " stringByAppendingString:s]); }
@end
#define SAME(n) @interface n : Any @end @implementation n @end
SAME(UIApplication) SAME(UIScreen) SAME(UIColor) SAME(UIWindow) SAME(UIViewController) SAME(WKUserContentController) SAME(WKUserScript) SAME(WKWebViewConfiguration) SAME(WKWebView)
@interface Msg : NSObject { @public id b; } @end
@implementation Msg - (id)body { return b; } @end

int UIApplicationMain(int argc, char *argv[], NSString *p, NSString *d) {
  gTV = [FakePeripheral named:@"Living room TV" dsp:NO id:@"11111111-1111-1111-1111-111111111111"];
  gDSP = [FakePeripheral named:@"XQ-48DSP" dsp:YES id:@"22222222-2222-2222-2222-222222222222"];
  id app = [NSClassFromString(d) new];
  [app application:nil didFinishLaunchingWithOptions:nil];
  static char line[8192];
  for (;;) {
    NSAutoreleasePool *pool = [NSAutoreleasePool new];
    [[NSRunLoop currentRunLoop] runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.002]];
    struct pollfd f = { 0, POLLIN, 0 };
    while (poll(&f, 1, 2) > 0) {
      if (!fgets(line, sizeof line, stdin)) return 0;
      NSString *arg = [[NSString stringWithUTF8String:line + (line[1] == ' ' ? 2 : 1)] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
      if (line[0] == 'P') { Msg *m = [[Msg new] autorelease]; m->b = [NSJSONSerialization JSONObjectWithData:[arg dataUsingEncoding:4] options:0 error:0]; [gHandler userContentController:nil didReceiveScriptMessage:m]; }
      if (line[0] == 'N') { NSMutableData *x = [NSMutableData data]; NSUInteger i; for (i = 0; i + 1 < [arg length]; i += 2) { unsigned char b = strtoul([[arg substringWithRange:NSMakeRange(i, 2)] UTF8String], 0, 16); [x appendBytes:&b length:1]; } [gDSP feed:x]; }
      if (line[0] == 'X') { gDSP->linked = NO; [((CBCentralManager *)gManager)->del centralManager:gManager didDisconnectPeripheral:gDSP error:nil]; }
      if (line[0] == 'O' || line[0] == 'F') { gState = line[0] == 'O' ? 5 : 4; [((CBCentralManager *)gManager)->del centralManagerDidUpdateState:gManager]; }
    }
    [pool release];
  }
}
