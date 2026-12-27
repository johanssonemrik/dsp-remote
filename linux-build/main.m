/* The iPhone shell around www/. It does the same job as ios/Sources (Swift),
 * written so it can also be built on Linux. It only moves bytes between the
 * screens and Bluetooth; what they mean is decided in www/core.js. */
#import "apple.h"

static NSString *const kStore = @"dsp.store";

@interface DSPBridge : NSObject <WKScriptMessageHandler, CBCentralManagerDelegate, CBPeripheralDelegate> {
@public
    id web;
    id central, seen, current, writer;
    id service, writeID, notifyID;
    BOOL open;
}
@end

static id pair(id k1, id v1, id k2, id v2) {
    id keys[2] = { k1, k2 }, values[2] = { v1, v2 };
    return [CLS(NSDictionary) dictionaryWithObjects:values forKeys:keys count:k2 ? 2 : 1];
}

static NSString *json(id object) {
    id data = [CLS(NSJSONSerialization) dataWithJSONObject:object options:0 error:0];
    return data ? [[(NSString *)[CLS(NSString) alloc] initWithData:data encoding:4] autorelease] : @"{}";
}

static NSString *storeScript(void) {
    id all = [[CLS(NSUserDefaults) standardUserDefaults] dictionaryForKey:kStore];
    NSString *text = json(all ? all : [CLS(NSDictionary) dictionary]);
    return [[@"window.nativeStore = " stringByAppendingString:text] stringByAppendingString:@";"];
}

static int hexDigit(unichar c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    return -1;
}

@implementation DSPBridge

- (id)init {
    self = [super init];
    if (self) {
        seen = [[CLS(NSMutableDictionary) alloc] init];
        service = [[CLS(CBUUID) UUIDWithString:@"AE00"] retain];
        writeID = [[CLS(CBUUID) UUIDWithString:@"AE01"] retain];
        notifyID = [[CLS(CBUUID) UUIDWithString:@"AE02"] retain];
    }
    return self;
}

- (void)emit:(id)event {
    NSString *call = [[@"window.nativeEvent(" stringByAppendingString:json(event)] stringByAppendingString:@");"];
    [web evaluateJavaScript:call completionHandler:nil];
}

- (void)keepScreenOn:(BOOL)on { [[CLS(UIApplication) sharedApplication] setIdleTimerDisabled:on]; }

- (void)closed:(NSString *)reason {
    [self keepScreenOn:NO];
    [self emit:pair(@"t", @"close", @"reason", reason)];
}

/* Lets go of the processor without telling the screens. */
- (void)drop {
    [CLS(NSObject) cancelPreviousPerformRequestsWithTarget:self selector:@selector(timedOut) object:nil];
    open = NO;
    [writer release];
    writer = nil;
    if (current) {
        id old = current;
        current = nil;
        [old setDelegate:nil];
        [central cancelPeripheralConnection:old];
        [old autorelease];
    }
}

- (void)timedOut {
    if (open || !current) return;
    [self drop];
    [self closed:@"failed"];
}

// ---- Messages from the screens ----

- (void)userContentController:(id)controller didReceiveScriptMessage:(id)message {
    id body = [message body];
    if (![body isKindOfClass:CLS(NSDictionary)]) return;
    NSString *cmd = [body objectForKey:@"cmd"];
    if (![cmd isKindOfClass:CLS(NSString)]) return;
    if ([cmd isEqualToString:@"write"]) [self write:[body objectForKey:@"hex"]];
    else if ([cmd isEqualToString:@"hello"]) {
        // Creating the manager is what makes iOS ask for Bluetooth permission.
        if (central) [self reportState];
        else central = [[CLS(CBCentralManager) alloc] initWithDelegate:self queue:nil];
    }
    else if ([cmd isEqualToString:@"scan"]) [self scan];
    else if ([cmd isEqualToString:@"stopScan"]) { if ([central state] == 5) [central stopScan]; }
    else if ([cmd isEqualToString:@"connect"]) [self connectTo:[body objectForKey:@"id"]];
    else if ([cmd isEqualToString:@"disconnect"]) { [self drop]; [self keepScreenOn:NO]; }
    else if ([cmd isEqualToString:@"remember"]) {
        id key = [body objectForKey:@"key"], value = [body objectForKey:@"value"];
        if (![key isKindOfClass:CLS(NSString)] || ![value isKindOfClass:CLS(NSString)]) return;
        id defaults = [CLS(NSUserDefaults) standardUserDefaults], old = [defaults dictionaryForKey:kStore];
        id all = old ? [CLS(NSMutableDictionary) dictionaryWithDictionary:old] : [CLS(NSMutableDictionary) dictionary];
        [all setObject:value forKey:key];
        [defaults setObject:all forKey:kStore];
    }
}

- (void)reportState {
    NSInteger s = [central state];
    [self emit:pair(@"t", @"radio", @"v", s == 5 ? @"on" : s == 4 ? @"off" : s == 3 ? @"denied" : @"starting")];
}

- (void)found:(id)p name:(NSString *)name rssi:(int)rssi {
    if (![name isKindOfClass:CLS(NSString)] || ![name length]) return;
    NSString *ident = [[p identifier] UUIDString];
    [seen setObject:p forKey:ident];
    id keys[4] = { @"t", @"id", @"name", @"rssi" };
    id values[4] = { @"found", ident, name, [CLS(NSNumber) numberWithInt:rssi] };
    [self emit:[CLS(NSDictionary) dictionaryWithObjects:values forKeys:keys count:4]];
}

- (void)scan {
    if ([central state] != 5) return;
    // A processor that is already connected for music may not announce itself.
    id known = [central retrieveConnectedPeripheralsWithServices:[CLS(NSArray) arrayWithObject:service]];
    for (NSUInteger i = 0; i < [known count]; i++) { id p = [known objectAtIndex:i]; [self found:p name:[p name] rssi:-50]; }
    [central scanForPeripheralsWithServices:nil options:nil];
}

- (void)connectTo:(NSString *)ident {
    if ([central state] != 5 || ![ident isKindOfClass:CLS(NSString)]) { [self closed:@"failed"]; return; }
    [self drop];
    id p = [seen objectForKey:ident];
    if (!p) {
        id uuid = [[[CLS(NSUUID) alloc] initWithUUIDString:ident] autorelease];
        id list = uuid ? [central retrievePeripheralsWithIdentifiers:[CLS(NSArray) arrayWithObject:uuid]] : nil;
        if ([list count]) p = [list objectAtIndex:0];
    }
    if (!p) { [self closed:@"failed"]; return; }
    current = [p retain];
    [current setDelegate:self];
    [central connectPeripheral:current options:nil];
    [self performSelector:@selector(timedOut) withObject:nil afterDelay:10.0];
}

- (void)write:(NSString *)hex {
    if (!open || !writer || ![hex isKindOfClass:CLS(NSString)]) return;
    unsigned char bytes[64];
    NSUInteger n = [hex length] / 2;
    if (n > sizeof bytes) return;
    for (NSUInteger i = 0; i < n; i++) {
        int hi = hexDigit([hex characterAtIndex:i * 2]), lo = hexDigit([hex characterAtIndex:i * 2 + 1]);
        if (hi < 0 || lo < 0) return;
        bytes[i] = (unsigned char)(hi << 4 | lo);
    }
    // Property 4 is "write without response"; write type 1 uses it.
    [current writeValue:[CLS(NSData) dataWithBytes:bytes length:n] forCharacteristic:writer type:([(id<Characteristic>)writer properties] & 4) ? 1 : 0];
}

// ---- Bluetooth ----

- (void)centralManagerDidUpdateState:(id)c {
    if (!central) central = [c retain]; // may be called before init returns
    if ([central state] != 5 && current) { [self drop]; [self closed:@"lost"]; }
    [self reportState];
}

- (void)centralManager:(id)c didDiscoverPeripheral:(id)p advertisementData:(id)ad RSSI:(id)rssi {
    id name = [ad objectForKey:@"kCBAdvDataLocalName"];
    [self found:p name:name ? name : [p name] rssi:[rssi intValue]];
}

- (void)centralManager:(id)c didConnectPeripheral:(id)p {
    if (p == current) [p discoverServices:[CLS(NSArray) arrayWithObject:service]];
}

- (void)centralManager:(id)c didFailToConnectPeripheral:(id)p error:(id)e {
    if (p != current) return;
    [self drop];
    [self closed:@"failed"];
}

- (void)centralManager:(id)c didDisconnectPeripheral:(id)p error:(id)e {
    if (p != current) return;
    BOOL was = open;
    [self drop];
    [self closed:was ? @"lost" : @"failed"];
}

static id withUUID(id list, id uuid) {
    for (NSUInteger i = 0; i < [list count]; i++) if ([[[list objectAtIndex:i] UUID] isEqual:uuid]) return [list objectAtIndex:i];
    return nil;
}

- (void)peripheral:(id)p didDiscoverServices:(id)e {
    if (p != current) return;
    id s = withUUID([p services], service);
    if (!s) { [self drop]; [self closed:@"not-a-dsp"]; return; }
    id wanted[2] = { writeID, notifyID };
    [p discoverCharacteristics:[CLS(NSArray) arrayWithObjects:wanted count:2] forService:s];
}

- (void)peripheral:(id)p didDiscoverCharacteristicsForService:(id)s error:(id)e {
    if (p != current) return;
    id tx = withUUID([s characteristics], writeID), rx = withUUID([s characteristics], notifyID);
    if (!tx || !rx) { [self drop]; [self closed:@"not-a-dsp"]; return; }
    [writer release];
    writer = [tx retain];
    [p setNotifyValue:YES forCharacteristic:rx];
}

- (void)peripheral:(id)p didUpdateNotificationStateForCharacteristic:(id)ch error:(id)e {
    if (p != current || open || ![[ch UUID] isEqual:notifyID]) return;
    if (e || ![ch isNotifying]) { [self drop]; [self closed:@"failed"]; return; }
    [CLS(NSObject) cancelPreviousPerformRequestsWithTarget:self selector:@selector(timedOut) object:nil];
    open = YES;
    [self keepScreenOn:YES];
    NSString *name = [p name];
    [self emit:pair(@"t", @"open", @"name", name ? name : @"XQ-48DSP V3")];
}

- (void)peripheral:(id)p didUpdateValueForCharacteristic:(id)ch error:(id)e {
    if (!open || p != current || ![[ch UUID] isEqual:notifyID]) return;
    static const char digits[] = "0123456789abcdef";
    char text[1025];
    id data = [ch value];
    const unsigned char *b = [data bytes];
    NSUInteger n = [(NSString *)data length];
    if (n > 512) n = 512;
    for (NSUInteger i = 0; i < n; i++) { text[i * 2] = digits[b[i] >> 4]; text[i * 2 + 1] = digits[b[i] & 15]; }
    text[n * 2] = 0;
    [self emit:pair(@"t", @"data", @"hex", [CLS(NSString) stringWithUTF8String:text])];
}

@end

@interface AppDelegate : NSObject <UIApplicationDelegate> {
@public
    id window;
    DSPBridge *bridge;
}
@end

@implementation AppDelegate

- (id)window { return window; }
- (void)setWindow:(id)w { if (w != window) { [window release]; window = [w retain]; } }

- (BOOL)application:(id)app didFinishLaunchingWithOptions:(id)options {
    CGRect frame = [[CLS(UIScreen) mainScreen] bounds];
    id petrol = [CLS(UIColor) colorWithRed:20 / 255.0 green:38 / 255.0 blue:44 / 255.0 alpha:1];
    bridge = [[DSPBridge alloc] init];

    id content = [[[CLS(WKUserContentController) alloc] init] autorelease];
    [content addScriptMessageHandler:bridge name:@"dsp"];
    [content addUserScript:[[[CLS(WKUserScript) alloc] initWithSource:storeScript() injectionTime:0 forMainFrameOnly:YES] autorelease]];
    id config = [[[CLS(WKWebViewConfiguration) alloc] init] autorelease];
    [config setUserContentController:content];

    id web = [[CLS(WKWebView) alloc] initWithFrame:frame configuration:config];
    [web setOpaque:NO];
    [web setBackgroundColor:petrol];
    [web setAllowsLinkPreview:NO];
    id scroll = [web scrollView];
    [scroll setBackgroundColor:petrol];
    [scroll setBounces:NO];
    [scroll setContentInsetAdjustmentBehavior:2]; // never: the page handles the safe areas
    bridge->web = web;

    id screen = [[[CLS(UIViewController) alloc] init] autorelease];
    [screen setView:web];
    window = [[CLS(UIWindow) alloc] initWithFrame:frame];
    [window setBackgroundColor:petrol];
    [window setOverrideUserInterfaceStyle:2]; // dark
    [window setRootViewController:screen];
    [window makeKeyAndVisible];

    id folder = [[CLS(NSBundle) mainBundle] URLForResource:@"www" withExtension:nil];
    if (folder) [web loadFileURL:[folder URLByAppendingPathComponent:@"index.html"] allowingReadAccessToURL:folder];
    return YES;
}

@end

int main(int argc, char *argv[]) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, @"AppDelegate");
    }
}
