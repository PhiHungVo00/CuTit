import XCTest

// Chỉ kiểm thử app React Native thật trên Simulator. Không có business logic iOS riêng.
final class RnStartupTests: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "vn.edu.uit.becutit.rn")

  private func element(_ id: String) -> XCUIElement {
    app.descendants(matching: .any).matching(identifier: id).firstMatch
  }

  private func require(_ item: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
    XCTAssertTrue(item.waitForExistence(timeout: 45), "Thiếu phần tử RN", file: file, line: line)
  }

  private func tap(_ item: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
    // Profile/Login là ScrollView; đợi nội dung xuất hiện rồi tìm phần tử ngoài màn hình.
    if item.waitForExistence(timeout: 5), item.isHittable {
      item.tap()
      return
    }
    for _ in 0..<12 where !item.isHittable { app.swipeUp() }
    require(item, file: file, line: line)
    XCTAssertTrue(item.isHittable, "Không chạm được phần tử RN", file: file, line: line)
    item.tap()
  }

  private func openLogin() {
    require(element("tab-profile"))
    tap(element("tab-profile"))
    require(element("profile-scroll"))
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
    require(element("tab-profile"))
    tap(element("tab-profile"))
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
