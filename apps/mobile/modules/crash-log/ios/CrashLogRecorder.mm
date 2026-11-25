// modules/crash-log/ios/CrashLogRecorder.mm
//
// Writes down why the app is about to die from an uncaught exception, in a JSON
// file the next launch reports (CrashLogModule.swift takeLastCrash, then
// services/crash-report.ts).
//
// iOS's own crash report can't say. When a React Native module's void method
// throws on its method queue, RN wraps the NSException in a C++
// facebook::jsi::JSError, "<Module>.<method> raised an exception: <reason>"
// (RCTTurboModule.mm, performVoidMethodInvocation), and rethrows it there with
// nothing to catch it. The report TestFlight hands over then keeps only the
// abort's stack: no module, no method, no reason (1.0.7 (14), a tester leaving
// the app on 2026-11-25). Every uncaught exception, C++ or Objective-C, ends in
// std::terminate, so a terminate handler sees it first: it writes down what the
// exception says, the dispatch queue it died on (RN names a module's own queue
// after it, com.facebook.react.<Module>Queue) and whether the app was leaving,
// then hands on to the handler it replaced (the Objective-C runtime's, which
// lets Foundation log the exception and abort as before).
//
// Installed from +load, before any app code runs. It writes once per run and
// catches nothing: the app still dies, it only says why.

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <mach-o/dyld.h>
#import <cxxabi.h>

#include <atomic>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <typeinfo>

namespace {

std::terminate_handler previousTerminate = nullptr;
NSUncaughtExceptionHandler *previousUncaught = nullptr;
std::atomic_flag written = ATOMIC_FLAG_INIT;
NSString *filePath = nil;

/** The app's state as UIKit last announced it, and since when (CFAbsoluteTime, 0: never). */
enum State : int { Unknown, Active, Inactive, Background };
std::atomic<int> appState{Unknown};
std::atomic<double> stateSince{0};

/** Enough of an exception's message to tell what threw; a JSError's ends in the whole JS stack. */
const NSUInteger REASON_MAX = 4000;
const NSUInteger FRAMES_MAX = 24;

NSString *Text(const char *s) {
  if (!s) return @"";
  return [NSString stringWithUTF8String:s]
      ?: [[NSString alloc] initWithBytes:s length:strlen(s) encoding:NSISOLatin1StringEncoding]
      ?: @"";
}

NSString *Demangled(const char *mangled) {
  if (!mangled) return @"unknown";
  int status = 0;
  char *name = abi::__cxa_demangle(mangled, nullptr, nullptr, &status);
  NSString *out = Text(status == 0 && name ? name : mangled);
  free(name);
  return out;
}

/** "3   CoreFoundation   0x0000000190a4b8c8 ___forwarding___ + 1480", runs of spaces made one. */
NSArray<NSString *> *Frames(NSArray<NSString *> *symbols) {
  NSMutableArray<NSString *> *out = [NSMutableArray array];
  for (NSString *line in symbols) {
    if (out.count >= FRAMES_MAX) break;
    NSMutableArray<NSString *> *words = [NSMutableArray array];
    for (NSString *w in [line componentsSeparatedByCharactersInSet:NSCharacterSet.whitespaceCharacterSet]) {
      if (w.length) [words addObject:w];
    }
    [out addObject:[words componentsJoinedByString:@" "]];
  }
  return out;
}

void Write(NSString *kind, NSString *type, NSString *reason, NSArray<NSString *> *stack) {
  if (written.test_and_set() || !filePath) return;
  @try {
    static const char *states[] = {"unknown", "active", "inactive", "background"};
    int state = appState.load();
    double since = stateSince.load();
    const char *queue = dispatch_queue_get_label(DISPATCH_CURRENT_QUEUE_LABEL);
    NSDictionary *info = NSBundle.mainBundle.infoDictionary;
    NSString *why = reason ?: @"";
    NSDictionary *crash = @{
      @"at" : [[NSISO8601DateFormatter new] stringFromDate:NSDate.date],
      @"version" : info[@"CFBundleShortVersionString"] ?: @"",
      @"build" : info[@"CFBundleVersion"] ?: @"",
      @"kind" : kind,
      @"type" : type ?: @"",
      @"reason" : why.length > REASON_MAX ? [why substringToIndex:REASON_MAX] : why,
      @"queue" : queue && *queue ? Text(queue) : (id)NSNull.null,
      @"mainThread" : @(NSThread.isMainThread),
      @"appState" : Text(states[state >= Unknown && state <= Background ? state : Unknown]),
      @"secondsInState" : since > 0 ? @(std::round((CFAbsoluteTimeGetCurrent() - since) * 10) / 10) : (id)NSNull.null,
      // Where the app binary was loaded, to symbolicate its frames with the archive's dSYM (atos -l).
      @"loadAddress" : [NSString stringWithFormat:@"0x%lx", (unsigned long)_dyld_get_image_header(0)],
      @"stack" : Frames(stack ?: @[]),
    };
    NSData *json = [NSJSONSerialization dataWithJSONObject:crash options:0 error:nil];
    [json writeToFile:filePath atomically:YES];
  } @catch (...) {
    // Nothing to be done: the app is going down either way.
  }
}

void OnTerminate() {
  std::exception_ptr current = std::current_exception();
  if (!current) {
    Write(@"terminate", @"std::terminate", @"terminate called without an exception", NSThread.callStackSymbols);
  } else {
    @try {
      try {
        std::rethrow_exception(current);
      } catch (const std::exception &e) {
        Write(@"cpp", Demangled(typeid(e).name()), Text(e.what()), NSThread.callStackSymbols);
      }
    } @catch (NSException *e) {
      Write(@"objc", e.name, e.reason, e.callStackSymbols);
    } @catch (id e) {
      Write(@"objc", NSStringFromClass([e class]), [e description], NSThread.callStackSymbols);
    } @catch (...) {
      std::type_info *type = abi::__cxa_current_exception_type();
      Write(@"cpp", Demangled(type ? type->name() : nullptr), @"", NSThread.callStackSymbols);
    }
  }
  if (previousTerminate) previousTerminate();
  std::abort();
}

/** Foundation's turn, for an Objective-C exception that got past the terminate handler (one set after this one). */
void OnUncaught(NSException *e) {
  Write(@"objc", e.name, e.reason, e.callStackSymbols);
  if (previousUncaught) previousUncaught(e);
}

void Mark(State state) {
  appState = state;
  stateSince = CFAbsoluteTimeGetCurrent();
}

} // namespace

@interface CrashLogRecorder : NSObject
@end

@implementation CrashLogRecorder

+ (void)load {
  NSFileManager *files = NSFileManager.defaultManager;
  NSURL *dir = [[files URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject
      URLByAppendingPathComponent:@"CrashLog"
                      isDirectory:YES];
  if (!dir) return;
  [files createDirectoryAtURL:dir withIntermediateDirectories:YES attributes:nil error:nil];
  // CrashLogModule.swift reads it from the same place.
  filePath = [dir URLByAppendingPathComponent:@"last-crash.json"].path;

  previousTerminate = std::set_terminate(OnTerminate);
  previousUncaught = NSGetUncaughtExceptionHandler();
  NSSetUncaughtExceptionHandler(OnUncaught);

  NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
  [center addObserverForName:UIApplicationDidBecomeActiveNotification object:nil queue:nil usingBlock:^(NSNotification *) {
    Mark(Active);
  }];
  [center addObserverForName:UIApplicationWillResignActiveNotification object:nil queue:nil usingBlock:^(NSNotification *) {
    Mark(Inactive);
  }];
  [center addObserverForName:UIApplicationDidEnterBackgroundNotification object:nil queue:nil usingBlock:^(NSNotification *) {
    Mark(Background);
  }];
  [center addObserverForName:UIApplicationWillEnterForegroundNotification object:nil queue:nil usingBlock:^(NSNotification *) {
    Mark(Inactive);
  }];
}

@end
