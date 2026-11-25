import ExpoModulesCore

public class CrashLogModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CrashLog")

    // What CrashLogRecorder.mm wrote as the last run died, as its JSON; nil when it didn't.
    // Handed over once: the file goes as it's read.
    Function("takeLastCrash") { () -> String? in
      guard let url = CrashLogModule.file, let data = try? Data(contentsOf: url) else { return nil }
      try? FileManager.default.removeItem(at: url)
      return String(data: data, encoding: .utf8)
    }
  }

  /** Where CrashLogRecorder.mm writes. */
  static var file: URL? {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
      .appendingPathComponent("CrashLog", isDirectory: true)
      .appendingPathComponent("last-crash.json")
  }
}
