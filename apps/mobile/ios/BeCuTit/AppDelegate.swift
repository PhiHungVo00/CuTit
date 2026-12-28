import UIKit
#if DEBUG && targetEnvironment(simulator)
import OSLog
#endif

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    #if DEBUG && targetEnvironment(simulator)
    if ProcessInfo.processInfo.environment["CUTIT_RN_SMOKE_AUTH_TRACE"] == "1" {
      installAuthInputDiagnostics()
    }
    #endif
    return true
  }

  #if DEBUG && targetEnvironment(simulator)
  // Chỉ quan sát UIKit thật của tài khoản thử được XCUITest bật trên Simulator.
  // Không đọc nội dung text, độ dài, selection, AX tree, token hay tên tài khoản.
  private let authLog = Logger(subsystem: "vn.edu.uit.becutit.rn.smoke", category: "auth-input")
  private weak var lastAuthField: UITextField?

  private func installAuthInputDiagnostics() {
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(authInputBegin(_:)), name: UITextField.textDidBeginEditingNotification, object: nil)
    center.addObserver(self, selector: #selector(authInputEnd(_:)), name: UITextField.textDidEndEditingNotification, object: nil)
    center.addObserver(self, selector: #selector(authInputChange(_:)), name: UITextField.textDidChangeNotification, object: nil)
    center.addObserver(self, selector: #selector(authKeyboardShow(_:)), name: UIResponder.keyboardDidShowNotification, object: nil)
    center.addObserver(self, selector: #selector(authKeyboardHide(_:)), name: UIResponder.keyboardDidHideNotification, object: nil)
  }

  private func authFieldKind(_ field: UITextField) -> String? {
    // Fabric may attach testID to the containing component view. Match only
    // the two fixed identifiers, never log the actual identifier or tree.
    var node: UIView? = field
    for _ in 0..<6 {
      if node?.accessibilityIdentifier == "login-username" { return "username" }
      if node?.accessibilityIdentifier == "login-password" { return "password" }
      node = node?.superview
    }
    return nil
  }

  private func traceAuthField(_ field: UITextField, event: String) {
    guard let kind = authFieldKind(field) else { return }
    let content: String
    if field.textContentType == .username {
      content = "username"
    } else if field.textContentType == .newPassword {
      content = "newPassword"
    } else if field.textContentType == .password {
      content = "password"
    } else {
      content = "other"
    }
    authLog.log("SMOKE_IOS_INPUT \(kind, privacy: .public) \(event, privacy: .public) first=\(String(field.isFirstResponder), privacy: .public) secure=\(String(field.isSecureTextEntry), privacy: .public) nonempty=\(String(field.hasText), privacy: .public) content=\(content, privacy: .public)")
  }

  @objc private func authInputBegin(_ notification: Notification) {
    guard let field = notification.object as? UITextField, authFieldKind(field) != nil else { return }
    lastAuthField = field
    traceAuthField(field, event: "begin")
  }

  @objc private func authInputEnd(_ notification: Notification) {
    guard let field = notification.object as? UITextField else { return }
    traceAuthField(field, event: "end")
  }

  @objc private func authInputChange(_ notification: Notification) {
    guard let field = notification.object as? UITextField else { return }
    traceAuthField(field, event: "change")
  }

  @objc private func authKeyboardShow(_ notification: Notification) {
    if let field = lastAuthField { traceAuthField(field, event: "keyboardShow") }
  }

  @objc private func authKeyboardHide(_ notification: Notification) {
    if let field = lastAuthField { traceAuthField(field, event: "keyboardHide") }
  }
  #endif
}
