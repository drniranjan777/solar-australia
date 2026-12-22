import Flutter
import UIKit
import workmanager_apple

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    // Background upload task; the identifier is also listed in Info.plist.
    WorkmanagerPlugin.setPluginRegistrantCallback { registry in
      GeneratedPluginRegistrant.register(with: registry)
    }
    WorkmanagerPlugin.registerBGProcessingTask(withIdentifier: "au.com.solara.field.sync")
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "SolaraStorage") {
      registerStorageChannel(registrar.messenger())
      registerScreenChannel(registrar.messenger())
    }
  }

  private var screenIsProtected = false
  private var screenCover: UIView?

  /// Counterpart of PlatformScreenProtection (lib/core/platform/device_auth.dart).
  /// iOS has no way to refuse screenshots; the image in the app switcher is covered.
  private func registerScreenChannel(_ messenger: FlutterBinaryMessenger) {
    FlutterMethodChannel(name: "au.com.solara.field/screen", binaryMessenger: messenger)
      .setMethodCallHandler { [weak self] call, result in
        guard call.method == "protect" else {
          result(FlutterMethodNotImplemented)
          return
        }
        self?.screenIsProtected = call.arguments as? Bool ?? false
        result(nil)
      }
    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(coverScreen), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(
      self, selector: #selector(uncoverScreen), name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  @objc private func coverScreen() {
    guard screenIsProtected, screenCover == nil else { return }
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .first { $0.isKeyWindow }
    guard let window = window else { return }
    let cover = UIView(frame: window.bounds)
    cover.backgroundColor = .white
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    window.addSubview(cover)
    screenCover = cover
  }

  @objc private func uncoverScreen() {
    screenCover?.removeFromSuperview()
    screenCover = nil
  }

  /// Counterpart of PlatformStorageGateway (lib/core/capture/storage_gateway.dart).
  private func registerStorageChannel(_ messenger: FlutterBinaryMessenger) {
    FlutterMethodChannel(name: "au.com.solara.field/storage", binaryMessenger: messenger)
      .setMethodCallHandler { call, result in
        switch call.method {
        case "freeBytes":
          let home = URL(fileURLWithPath: NSHomeDirectory())
          let values = try? home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
          result(values?.volumeAvailableCapacityForImportantUsage)
        case "excludeFromBackup":
          guard let path = call.arguments as? String else {
            result(FlutterError(code: "BAD_ARGUMENT", message: "path expected", details: nil))
            return
          }
          var url = URL(fileURLWithPath: path)
          var values = URLResourceValues()
          values.isExcludedFromBackup = true
          do {
            try url.setResourceValues(values)
            result(nil)
          } catch {
            result(FlutterError(code: "EXCLUDE_FAILED", message: "not excluded from backup", details: nil))
          }
        default:
          result(FlutterMethodNotImplemented)
        }
      }
  }
}
