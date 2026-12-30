import UIKit
#if DEBUG && targetEnvironment(simulator)
import OSLog

// Invisible, non-interactive, synthetic Simulator-only AX proof. Its label is a live
// boolean predicate on the actual secure field and the frame from UIKit's real
// keyboardDidShow; never reads or changes text, selection or focus.
private final class SmokeRegistrationKeyboardProof: UIView {
  weak var authField: UITextField?
  var keyboardScreenFrame: CGRect = .null

  override var accessibilityLabel: String? {
    get {
      guard let field = authField, let fieldWindow = field.window, self.window === fieldWindow,
            field.isFirstResponder, field.isSecureTextEntry, field.textContentType == .newPassword,
            UIApplication.shared.applicationState == .active else { return "not-ready" }
      var node: UIView? = field
      var exactField = false
      for _ in 0..<6 {
        if node?.accessibilityIdentifier == "login-password" { exactField = true; break }
        node = node?.superview
      }
      guard exactField else { return "not-ready" }
      let frame = fieldWindow.convert(keyboardScreenFrame, from: fieldWindow.screen.coordinateSpace)
      let visible = fieldWindow.bounds.intersection(frame)
      guard !visible.isNull, visible.width >= 100, visible.height >= 80 else { return "not-ready" }
      return "secure-new-password-focused-keyboard-visible"
    }
    set { } // Read-only diagnostic, never an injected input value.
  }
}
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
  // Không ghi nội dung text, độ dài, selection, AX tree, token hay tên tài khoản. Bước đổi
  // chỉ có ba mã: nối thêm một ký tự, bớt chữ, hoặc chữ bị thay bằng nội dung khác.
  private let authLog = Logger(subsystem: "vn.edu.uit.becutit.rn.smoke", category: "auth-input")
  private weak var lastAuthField: UITextField?
  private var lastAuthText: [ObjectIdentifier: String] = [:]
  private var registrationKeyboardProof: SmokeRegistrationKeyboardProof?

  private func installAuthInputDiagnostics() {
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(authInputBegin(_:)), name: UITextField.textDidBeginEditingNotification, object: nil)
    center.addObserver(self, selector: #selector(authInputEnd(_:)), name: UITextField.textDidEndEditingNotification, object: nil)
    center.addObserver(self, selector: #selector(authInputChange(_:)), name: UITextField.textDidChangeNotification, object: nil)
    center.addObserver(self, selector: #selector(authKeyboardShow(_:)), name: UIResponder.keyboardDidShowNotification, object: nil)
    center.addObserver(self, selector: #selector(authKeyboardHide(_:)), name: UIResponder.keyboardDidHideNotification, object: nil)
    center.addObserver(self, selector: #selector(authKeyboardWillHide(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
    center.addObserver(self, selector: #selector(authKeyboardFrameChanged(_:)), name: UIResponder.keyboardDidChangeFrameNotification, object: nil)
    center.addObserver(self, selector: #selector(authBecameInactive(_:)), name: UIApplication.willResignActiveNotification, object: nil)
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

  private func traceAuthField(_ field: UITextField, event: String, step: String = "none") {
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
    authLog.log("SMOKE_IOS_INPUT \(kind, privacy: .public) \(event, privacy: .public) first=\(String(field.isFirstResponder), privacy: .public) secure=\(String(field.isSecureTextEntry), privacy: .public) nonempty=\(String(field.hasText), privacy: .public) content=\(content, privacy: .public) step=\(step, privacy: .public)")
  }

  private func clearRegistrationKeyboardProof() {
    registrationKeyboardProof?.removeFromSuperview()
    registrationKeyboardProof = nil
  }

  @objc private func authInputBegin(_ notification: Notification) {
    clearRegistrationKeyboardProof()
    guard let field = notification.object as? UITextField, authFieldKind(field) != nil else { return }
    lastAuthField = field
    traceAuthField(field, event: "begin")
  }

  @objc private func authInputEnd(_ notification: Notification) {
    guard let field = notification.object as? UITextField else { return }
    traceAuthField(field, event: "end")
    if registrationKeyboardProof?.authField === field { clearRegistrationKeyboardProof() }
  }

  @objc private func authInputChange(_ notification: Notification) {
    guard let field = notification.object as? UITextField, authFieldKind(field) != nil else { return }
    // So với lần đổi trước, chỉ trong bộ nhớ của app Debug Simulator dùng tài khoản thử.
    let before = lastAuthText[ObjectIdentifier(field)] ?? ""
    let now = field.text ?? ""
    lastAuthText[ObjectIdentifier(field)] = now
    let step = now.hasPrefix(before) && now.count == before.count + 1 ? "append"
      : before.hasPrefix(now) && now.count < before.count ? "shrink" : "replaced"
    traceAuthField(field, event: "change", step: step)
  }

  @objc private func authKeyboardShow(_ notification: Notification) {
    clearRegistrationKeyboardProof()
    guard let field = lastAuthField else { return }
    traceAuthField(field, event: "keyboardShow")
    guard authFieldKind(field) == "password", field.isFirstResponder, field.isSecureTextEntry,
          field.textContentType == .newPassword, let window = field.window,
          let screenFrame = (notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
    else { return }
    let local = window.convert(screenFrame, from: window.screen.coordinateSpace)
    let visible = window.bounds.intersection(local)
    guard !visible.isNull, visible.width >= 100, visible.height >= 80 else { return }
    // The 3x3 transparent accessibility element does not take touch, move a view,
    // enter text, or alter the real keyboard. The label rechecks the field live.
    let proof = SmokeRegistrationKeyboardProof(frame: CGRect(x: 1, y: 1, width: 3, height: 3))
    proof.authField = field
    proof.keyboardScreenFrame = screenFrame
    proof.backgroundColor = .clear
    proof.isUserInteractionEnabled = false
    proof.isAccessibilityElement = true
    proof.accessibilityTraits = .staticText
    proof.accessibilityIdentifier = "smoke-auth-registration-keyboard"
    window.addSubview(proof)
    registrationKeyboardProof = proof
  }

  @objc private func authKeyboardFrameChanged(_ notification: Notification) {
    guard let proof = registrationKeyboardProof,
          let frame = (notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
    else { return }
    // Never create a proof on a frame event alone; an actual didShow is required.
    proof.keyboardScreenFrame = frame
  }

  @objc private func authKeyboardWillHide(_ notification: Notification) {
    clearRegistrationKeyboardProof()
  }

  @objc private func authKeyboardHide(_ notification: Notification) {
    clearRegistrationKeyboardProof()
    if let field = lastAuthField { traceAuthField(field, event: "keyboardHide") }
  }

  @objc private func authBecameInactive(_ notification: Notification) {
    clearRegistrationKeyboardProof()
  }
  #endif
}
