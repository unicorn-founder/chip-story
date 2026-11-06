import ExpoModulesCore

public class TestFlightModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TestFlight")

    // TestFlight installs carry a sandbox receipt; App Store installs a production one.
    // Xcode and ad hoc installs are sandbox too, which the JS side screens out with __DEV__.
    Constant("isTestFlight") {
      Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt"
    }
  }
}
