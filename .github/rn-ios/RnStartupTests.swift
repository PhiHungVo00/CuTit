import XCTest

// Chỉ kiểm thử app React Native thật trên Simulator. Không có business logic iOS riêng.
final class RnStartupTests: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "vn.edu.uit.becutit.rn")

  private func element(_ id: String) -> XCUIElement {
    app.descendants(matching: .any).matching(identifier: id).firstMatch
  }

  // Chỉ log loại/khung/khả năng tương tác; không log label/value, cây AX hoặc ảnh tài khoản thử.
  private func geometry(_ item: XCUIElement) -> String {
    guard item.exists else { return "exists=false" }
    return "exists=true type=\(item.elementType.rawValue) frame=\(item.frame) hittable=\(item.isHittable) enabled=\(item.isEnabled)"
  }

  private func require(_ item: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
    XCTAssertTrue(item.waitForExistence(timeout: 45), "Thiếu phần tử RN: \(geometry(item))", file: file, line: line)
  }

  private func tap(_ item: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
    // Profile/Login là ScrollView; đợi nội dung xuất hiện rồi tìm phần tử ngoài màn hình.
    if item.waitForExistence(timeout: 5), item.isHittable {
      item.tap()
      return
    }
    for _ in 0..<12 where !item.isHittable { app.swipeUp() }
    require(item, file: file, line: line)
    XCTAssertTrue(item.isHittable, "Không chạm được phần tử RN: \(geometry(item))", file: file, line: line)
    item.tap()
  }

  private func introGuest() -> XCUIElement {
    app.buttons.matching(NSPredicate(
      format: "label IN %@", ["Học thử, chưa cần tài khoản", "Try it first, no account yet"]
    )).firstMatch
  }

  private func introSkip() -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label IN %@", ["Bỏ qua", "Skip"])).firstMatch
  }

  private func finishIntroIfPresent() {
    let bubble = app.buttons["bubble-dismiss"]
    let hadBubble = bubble.exists && bubble.isHittable
    if hadBubble { bubble.tap() }
    // Luồng thật như Android: đóng bong bóng có thể mở WelcomeSheet, sau đó TourOverlay.
    let guest = introGuest()
    if guest.exists || (hadBubble && guest.waitForExistence(timeout: 10)) {
      tap(guest)
      tap(introSkip())
    } else if introSkip().exists {
      tap(introSkip())
    }
  }

  private func tabDiagnostics() -> String {
    let ids = ["tab-learn", "tab-profile", "bubble-dismiss", "profile-scroll"]
    let details = ids.map { "\($0): \(geometry(element($0)))" }.joined(separator: "; ")
    return "app frame=\(app.frame); \(details); welcome=\(introGuest().exists); tour=\(introSkip().exists)"
  }

  private func openProfile(file: StaticString = #filePath, line: UInt = #line) {
    require(element("tab-learn"), file: file, line: line)
    finishIntroIfPresent()
    // Tab cố định, phải là nút native AX chạm được; không swipe nội dung hoặc tap tọa độ để bỏ qua.
    let profile = app.buttons["tab-profile"]
    XCTAssertTrue(profile.waitForExistence(timeout: 45), "Thiếu nút Hồ sơ: \(tabDiagnostics())", file: file, line: line)
    XCTAssertTrue(profile.isHittable, "Nút Hồ sơ không chạm được: \(tabDiagnostics())", file: file, line: line)
    profile.tap()
    require(element("profile-scroll"), file: file, line: line)
  }

  private func openLogin() {
    openProfile()
    tap(element("nav-login"))
  }

  private func enterCredentials(_ username: String, _ password: String) {
    let user = app.textFields["login-username"]
    require(user)
    user.tap()
    user.typeText(username)
    let pass = app.secureTextFields["login-password"]
    require(pass)
    pass.tap()
    pass.typeText(password + "\n") // returnKeyType=done calls the RN form submit handler
    require(element("login-status"))
  }

  private func checkSession() {
    tap(element("login-check"))
    let valid = app.staticTexts.matching(NSPredicate(
      format: "label IN %@", ["Phiên đăng nhập hợp lệ.", "Session is valid."]
    )).firstMatch
    require(valid)
  }

  func testBundledRemoteExercise() {
    continueAfterFailure = false
    app.launchArguments = ["-AppleLanguages", "(vi)", "-AppleLocale", "vi_VN"]
    app.launch()
    openProfile()
    tap(element("nav-remote"))
    require(element("remote-title"))
    tap(element("remote-option-0")) // QUESTIONS[0]: "Cháu" là đáp án đúng.
    let result = element("remote-result")
    for _ in 0..<4 where !result.exists { app.swipeUp() }
    require(result)
    require(app.staticTexts["Chính xác!"])
  }

  func testBundleAndRealSessionPersistence() {
    continueAfterFailure = false
    app.launchArguments = ["-AppleLanguages", "(vi)", "-AppleLocale", "vi_VN"]
    app.launch()
    require(element("tab-learn"))
    XCTAssertEqual(app.state, .runningForeground)

    openLogin()
    tap(element("tab-register"))
    // Tài khoản thử ngẫu nhiên, DB Gateway memory:// và chỉ loopback.
    let username = "iosqa" + String(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12))
    let password = "IosQa9-" + UUID().uuidString
    enterCredentials(username, password)
    checkSession()

    app.terminate()
    app.launch()
    openLogin()
    require(element("login-status")) // Đọc phiên sau khi kill process, từ iOS Keychain.
    checkSession()

    tap(element("login-logout"))
    require(app.textFields["login-username"])
    enterCredentials(username, password)
    checkSession()
    tap(element("login-logout"))
    require(app.textFields["login-username"])
  }
}
