import XCTest

// Chỉ kiểm thử app React Native thật trên Simulator. Không có business logic iOS riêng.
final class RnStartupTests: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "vn.edu.uit.becutit.rn")
  private var startupDiagnosticAttached = false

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
    for _ in 0..<12 where !item.isHittable {
      dismissTourIfPresent()
      if !item.isHittable { app.swipeUp() }
    }
    require(item, file: file, line: line)
    XCTAssertTrue(item.isHittable, "Không chạm được phần tử RN: \(geometry(item))", file: file, line: line)
    item.tap()
  }

  // Hướng dẫn chiếu sáng hiện lần đầu ở mỗi màn và che thao tác: bỏ qua rồi thao tác tiếp.
  private func dismissTourIfPresent() {
    let skip = element("tour-skip")
    if skip.exists && skip.isHittable { skip.tap() }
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
    // Luồng thật như web: màn chào, rồi hướng dẫn, rồi bong bóng Cu Tít.
    // Các lớp này lên sau thanh tab một nhịp (chờ đọc cờ trên máy).
    let bubble = app.buttons["bubble-dismiss"]
    let guest = introGuest()
    let skip = introSkip()
    let deadline = Date().addingTimeInterval(10)
    while Date() < deadline, !guest.exists, !skip.exists, !bubble.exists {
      RunLoop.current.run(until: Date().addingTimeInterval(0.5))
    }
    if guest.exists { tap(guest); require(skip) }
    // Bấm thẳng: tap() sẽ tự đóng hướng dẫn trước, làm chính nút này biến mất.
    if skip.exists { skip.tap(); _ = bubble.waitForExistence(timeout: 5) }
    if bubble.exists && bubble.isHittable { bubble.tap() }
  }

  private func tabDiagnostics() -> String {
    let ids = ["tab-learn", "tab-profile", "bubble-dismiss", "profile-scroll"]
    let details = ids.map { "\($0): \(geometry(element($0)))" }.joined(separator: "; ")
    let windows = app.windows.allElementsBoundByIndex
    let windowDetails = windows.prefix(6).enumerated().map { index, window in
      "window\(index): \(geometry(window))"
    }.joined(separator: "; ")
    let overlayIDs = ["update-forced-dialog", "update-prompt-dialog", "push-banner"]
    let overlays = overlayIDs.map { "\($0)=\(element($0).exists)" }.joined(separator: "; ")
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    return "app state=\(app.state.rawValue) frame=\(app.frame); windows=\(windows.count) \(windowDetails); " +
      "app alerts=\(app.alerts.count) sheets=\(app.sheets.count) springboard alerts=\(springboard.alerts.count); " +
      "\(details); welcome=\(introGuest().exists); tour=\(introSkip().exists); \(overlays)"
  }

  // Chỉ gọi ở launch đầu của test session, trước cả tạo username/password thử.
  // Không chụp login/profile/secure field, không chụp khi app không ở trạng thái rõ ràng.
  private func attachSyntheticStartupIfSafe() {
    guard !startupDiagnosticAttached, app.state == .runningForeground,
          element("tab-learn").exists,
          !element("profile-scroll").exists,
          !element("login-status").exists,
          !element("login-username").exists,
          !element("login-password").exists,
          app.textFields.count == 0,
          app.secureTextFields.count == 0 else {
      print("Bỏ ảnh chẩn đoán khởi động: không đủ điều kiện an toàn trước thông tin đăng nhập.")
      return
    }
    startupDiagnosticAttached = true
    let screenshot = XCUIScreen.main.screenshot()
    let attachment = XCTAttachment(
      uniformTypeIdentifier: "public.png",
      name: "CuTitSyntheticStartupBeforeCredentials",
      payload: screenshot.pngRepresentation,
      userInfo: nil
    )
    attachment.lifetime = .deleteOnSuccess
    add(attachment)
  }

  private func openProfile(captureStartupFailure: Bool = false, file: StaticString = #filePath, line: UInt = #line) {
    // Màn chào che thanh tab trên iOS, nên đóng phần giới thiệu trước rồi mới tìm tab.
    finishIntroIfPresent()
    require(element("tab-learn"), file: file, line: line)
    // Tab cố định, phải là nút native AX chạm được; không swipe nội dung hoặc tap tọa độ để bỏ qua.
    let profile = app.buttons["tab-profile"]
    let exists = profile.waitForExistence(timeout: 45)
    if captureStartupFailure && !exists { attachSyntheticStartupIfSafe() }
    XCTAssertTrue(exists, "Thiếu nút Hồ sơ: \(tabDiagnostics())", file: file, line: line)
    let hittable = profile.isHittable
    if captureStartupFailure && !hittable { attachSyntheticStartupIfSafe() }
    XCTAssertTrue(hittable, "Nút Hồ sơ không chạm được: \(tabDiagnostics())", file: file, line: line)
    profile.tap()
    require(element("profile-scroll"), file: file, line: line)
  }

  private func openLogin(captureStartupFailure: Bool = false) {
    openProfile(captureStartupFailure: captureStartupFailure)
    tap(element("debug-qa-open"))
    tap(element("nav-login"))
  }

  // Chỉ chẩn đoán cờ kiểm tra và loại lỗi đã biết, không in nội dung ô nhập,
  // giá trị mật khẩu, mã khôi phục, label động, cây AX hay ảnh sau khi nhập.
  private func authDiagnostics(_ submit: XCUIElement, usernameMatches: Bool, usernameNormalizedMatches: Bool?, passwordLengthMatches: Bool?) -> String {
    let knownErrors: [(String, [String])] = [
      ("username-invalid", ["Tên đăng nhập chưa hợp lệ. Dùng 3–24 ký tự: chữ không dấu, số, dấu chấm, gạch dưới.", "This username is not valid. Use 3–24 characters: letters (no accents), digits, dot, underscore."]),
      ("username-taken", ["Tên đăng nhập này đã có người dùng. Hãy chọn tên khác.", "This username is already taken. Please choose another."]),
      ("password-short", ["Mật khẩu cần từ 8 ký tự trở lên.", "The password needs at least 8 characters."]),
      ("password-weak", ["Mật khẩu này quá phổ biến hoặc trùng tên đăng nhập. Bạn hãy chọn mật khẩu khác.", "Mật khẩu này quá phổ biến hoặc trùng tên đăng nhập. Chọn mật khẩu khác hoặc bấm Gợi ý mật khẩu nhé.", "This password is too common or matches your username. Please choose a different password.", "This password is too common or matches your username. Choose another or tap Suggest a password."]),
      ("invalid-credentials", ["Tên đăng nhập hoặc mật khẩu không đúng.", "The username or password is not correct."]),
      ("network", ["Không có kết nối mạng. Hãy thử lại khi có mạng.", "No internet connection. Please try again when you are online."]),
      ("rate-limited", ["Bạn thử hơi nhiều lần. Đợi một lát rồi thử lại nhé.", "Too many tries. Wait a moment and try again."]),
      ("generic", ["Chưa làm được. Bạn thử lại sau nhé.", "That did not work. Please try again later."]),
    ]
    let errors = knownErrors.compactMap { entry -> String? in
      let (kind, labels) = entry
      return app.staticTexts.matching(NSPredicate(format: "label IN %@", labels)).firstMatch.exists ? kind : nil
    }.joined(separator: ",")
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    let autofillChoices = ["Use Strong Password", "Choose My Own Password", "Sử dụng mật khẩu mạnh", "Chọn mật khẩu riêng"]
    let autofillLabel = NSPredicate(format: "label IN %@", autofillChoices)
    let autofillChoicePresent = app.buttons.matching(autofillLabel).firstMatch.exists ||
      springboard.buttons.matching(autofillLabel).firstMatch.exists
    return "appState=\(app.state.rawValue); submit=\(geometry(submit)); form=\(geometry(element("login-scroll"))); " +
      "usernameMatches=\(usernameMatches); usernameNormalizedMatches=\(usernameNormalizedMatches.map { String($0) } ?? "unavailable"); passwordLengthMatches=\(passwordLengthMatches.map { String($0) } ?? "unavailable"); " +
      "keyboards=\(app.keyboards.count); keyboard=\(geometry(app.keyboards.firstMatch)); appAlerts=\(app.alerts.count); sheets=\(app.sheets.count); " +
      "springboardAlerts=\(springboard.alerts.count); springboardSheets=\(springboard.sheets.count); autofillChoicePresent=\(autofillChoicePresent); knownErrors=\(errors)"
  }

  private func waitForFieldCommit(timeout: TimeInterval = 6, _ ready: () -> Bool) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    repeat {
      if ready() { return true }
      RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    } while Date() < deadline
    return false
  }

  // Không in AX value/placeholder hoặc nội dung tài khoản; chỉ so sánh trong bộ nhớ.
  private func fieldText(_ field: XCUIElement, labels: [String]) -> String? {
    guard let value = field.value as? String else { return nil }
    if labels.contains(value) { return "" }
    if let placeholder = field.placeholderValue, value == placeholder { return "" }
    return value
  }

  private func isSecureMask(_ value: String) -> Bool {
    !value.isEmpty && value.allSatisfy { "•●*∙·".contains($0) }
  }

  private func passwordCommitted(_ field: XCUIElement, expected: String, registering: Bool) -> Bool {
    if let value = fieldText(field, labels: ["Mật khẩu", "Password"]) {
      if value == expected { return true }
      // Nếu AX cung cấp mask/tiền tố thật nhưng chưa đủ, hint không được che lỗi nhập thiếu.
      if isSecureMask(value) { return value.count == expected.count }
      if !value.isEmpty && expected.hasPrefix(value) { return false }
    }
    // Trên đăng ký RN, thông báo có thật này chỉ xuất hiện sau onChangeText
    // và kiểm tra mật khẩu hợp lệ trong state. Không bật hiện mật khẩu để đọc.
    return registering && app.staticTexts.matching(NSPredicate(format: "label IN %@",
      ["✓ Dùng được", "✓ Looks good", "Dùng được", "Looks good"])).firstMatch.exists
  }

  // Chỉ tài khoản synthetic của XCTest này: khi mask AX không khớp, dùng đúng
  // công tắc Hiện/Ẩn của app để kiểm chứng nội dung thật trong bộ nhớ.
  // Không nhập khi hiện mật khẩu, không in value, không chụp ảnh/attach.
  private func provePasswordByShowHide(_ secure: XCUIElement, expected: String) -> Bool {
    let show = app.buttons.matching(NSPredicate(format: "label IN %@",
      ["Hiện mật khẩu", "Show password"])).firstMatch
    guard secure.exists, show.waitForExistence(timeout: 5), show.isEnabled else { return false }
    revealAuthSubmit(show)
    guard show.isHittable else { return false }
    show.tap()
    let visible = app.textFields["login-password"]
    let revealed = visible.waitForExistence(timeout: 5)
    let exact = revealed && fieldText(visible, labels: ["Mật khẩu", "Password"]) == expected
    let hide = app.buttons.matching(NSPredicate(format: "label IN %@",
      ["Ẩn mật khẩu", "Hide password"])).firstMatch
    let hideReady = hide.waitForExistence(timeout: 5) && hide.isHittable && hide.isEnabled
    if hideReady { hide.tap() }
    let restored = hideReady && secure.waitForExistence(timeout: 5) &&
      visible.waitForNonExistence(timeout: 3)
    if !restored { app.terminate() } // Không để mật khẩu thử hiện khi test thất bại.
    print("RN QA auth passwordRevealDiagnostic revealed=\(revealed) exact=\(exact) secureRestored=\(restored)")
    return exact && restored
  }

  // Apple Password AutoFill supports these exact human choices (vi/en).
  // Do not select a stored/suggested password, dismiss unknown UI or log its labels.
  private func knownAuthButton(_ labels: [String]) -> XCUIElement? {
    let predicate = NSPredicate(format: "label IN %@", labels)
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    for root in [app, springboard] {
      let button = root.buttons.matching(predicate).firstMatch
      if button.exists && button.isHittable && button.isEnabled { return button }
    }
    return nil
  }

  private func chooseOwnPasswordIfOffered() -> Bool {
    let ownLabels = ["Choose My Own Password", "Chọn mật khẩu của riêng tôi"]
    let otherLabels = ["Other Options", "Tùy chọn khác", "Tuỳ chọn khác"]
    let strongLabels = ["Use Strong Password", "Sử dụng mật khẩu mạnh"]
    let own = knownAuthButton(ownLabels)
    let other = knownAuthButton(otherLabels)
    let strong = knownAuthButton(strongLabels)
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    print("RN QA auth nativeAutoFill own=\(own != nil) options=\(other != nil) strong=\(strong != nil) appAlerts=\(app.alerts.count) appSheets=\(app.sheets.count) systemAlerts=\(springboard.alerts.count)")
    if let own = own {
      own.tap()
      return true
    }
    // Only the actual strong-password prompt authorizes the Other Options tap.
    if let other = other, strong != nil {
      other.tap()
      let deadline = Date().addingTimeInterval(5)
      repeat {
        if let own = knownAuthButton(ownLabels) {
          own.tap()
          return true
        }
        RunLoop.current.run(until: Date().addingTimeInterval(0.2))
      } while Date() < deadline
      XCTFail("Không có lựa chọn tự nhập mật khẩu trong AutoFill thật")
    }
    return false
  }

  // UIKit actually reports keyboardDidShow and first-responder for newPassword on
  // registration even when XCTest's keyboard tree is absent. Only the exact Debug
  // Simulator proof may satisfy this registration-only observation; no input bypass.
  private func nativeRegistrationKeyboardProof(_ field: XCUIElement, registering: Bool) -> Bool {
    guard registering, field.exists, field.elementType == .secureTextField, field.isHittable,
          field.isEnabled else { return false }
    let proof = app.descendants(matching: .any).matching(identifier: "smoke-auth-registration-keyboard").firstMatch
    return proof.exists && proof.label == "secure-new-password-focused-keyboard-visible"
  }

  private func keyboardObserved(_ field: XCUIElement, registering: Bool) -> Bool {
    app.keyboards.firstMatch.exists || nativeRegistrationKeyboardProof(field, registering: registering)
  }

  private func focusAuthField(_ field: XCUIElement, labels: [String], fieldKind: String,
                              expectSoftwareKeyboard: Bool, viaNext: Bool, registering: Bool) -> Bool {
    require(field)
    XCTAssertTrue(field.isEnabled && labels.contains(field.label), "Sai ô nhập RN: \(fieldKind)")
    let keyboard = app.keyboards.firstMatch
    if viaNext {
      // Hành động thật trên bàn phím tên đăng nhập: sản phẩm đã có Next→focus.
      // Không dùng Return để submit và không tap ô mật khẩu thay thế luồng Next.
      let nextLabels = ["Next", "next", "Tiếp", "tiếp", "Tiếp theo", "tiếp theo"]
      let next = keyboard.buttons.matching(NSPredicate(format: "label IN %@ OR identifier IN %@", nextLabels, nextLabels)).firstMatch
      guard keyboard.exists, next.exists && next.isHittable && next.isEnabled else {
        XCTFail("Thiếu phím Tiếp thật khi chuyển sang ô mật khẩu")
        return false
      }
      next.tap()
    } else {
      tap(field)
    }
    // AutoFill may replace the keyboard with the strong-password prompt.
    // Choose manual entry only through the actual known native buttons.
    if !keyboard.waitForExistence(timeout: 2) && !nativeRegistrationKeyboardProof(field, registering: registering) {
      let manual = fieldKind == "password" && chooseOwnPasswordIfOffered()
      if manual {
        _ = keyboard.waitForExistence(timeout: 5)
      } else if !viaNext {
        tap(field)
        if !keyboard.waitForExistence(timeout: 2), !nativeRegistrationKeyboardProof(field, registering: registering),
           fieldKind == "password", chooseOwnPasswordIfOffered() {
          _ = keyboard.waitForExistence(timeout: 5)
        }
      }
    }
    let fieldReady = field.exists && field.isEnabled && field.isHittable
    print("RN QA auth focus \(fieldKind) route=\(viaNext ? "next" : "direct"): field=\(geometry(field)); keyboard=\(geometry(keyboard))")
    guard fieldReady else {
      XCTFail("Không thể chạm ô nhập RN: \(fieldKind)")
      return false
    }
    if registering {
      print("RN QA auth registrationKeyboard ax=\(keyboard.exists) actualUIKitProof=\(nativeRegistrationKeyboardProof(field, registering: true))")
    }
    guard !expectSoftwareKeyboard || keyboardObserved(field, registering: registering) else {
      XCTFail("Bàn phím phần mềm RN mất focus khi chuyển sang ô thật: \(fieldKind)")
      return false
    }
    return true
  }

  private func clearAuthField(_ field: XCUIElement, labels: [String], expected: String,
                              secure: Bool, firstAttempt: Bool) -> Bool {
    guard let current = fieldText(field, labels: labels) else {
      // Ô đầu tiên trên form mới có thể không cung cấp AX value; tuyệt đối
      // không gõ nối lần hai khi không biết nội dung cũ đã được xóa.
      return firstAttempt
    }
    if current.isEmpty { return true }
    if secure {
      let canClear = isSecureMask(current) || expected.hasPrefix(current)
      guard canClear, current.count <= 128 else { return false }
      field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
      return waitForFieldCommit { self.fieldText(field, labels: labels) == "" }
    }
    for round in 1...3 {
      guard let current = fieldText(field, labels: labels) else {
        print("RN QA auth clear round=\(round) valueReadable=false remainingLength=unavailable")
        return false
      }
      if current.isEmpty {
        print("RN QA auth clear round=\(round) valueReadable=true remainingLength=0")
        return true
      }
      guard current.count <= 64 else {
        print("RN QA auth clear round=\(round) valueReadable=true remainingLength=\(current.count)")
        return false
      }
      field.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
      field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
      let cleared = waitForFieldCommit(timeout: 4) { self.fieldText(field, labels: labels) == "" }
      let remaining = cleared ? "" : fieldText(field, labels: labels)
      print("RN QA auth clear round=\(round) valueReadable=\(remaining != nil) remainingLength=\(remaining.map { String($0.count) } ?? "unavailable")")
      if cleared { return true }
    }
    return false
  }

  private func tapAndType(_ field: XCUIElement, _ text: String, fieldKind: String,
                          labels: [String], secure: Bool, expectSoftwareKeyboard: Bool = false,
                          viaNext: Bool = false, registering: Bool = false, committed: () -> Bool) -> Bool {
    let characters = Array(text)
    // Hai lượt nhập cùng ô thật tối đa; không retry submit hoặc assertion HTTP.
    // Kiểm tra prefix tên đăng nhập sau từng nhóm để chờ state RN cập nhật.
    for attempt in 0..<2 {
      guard focusAuthField(field, labels: labels, fieldKind: fieldKind,
                           expectSoftwareKeyboard: expectSoftwareKeyboard, viaNext: viaNext,
                           registering: registering && secure) else { return false }
      guard clearAuthField(field, labels: labels, expected: text, secure: secure, firstAttempt: attempt == 0) else {
        XCTFail("Không xác nhận được ô nhập trống: \(fieldKind)")
        return false
      }
      guard !expectSoftwareKeyboard || keyboardObserved(field, registering: registering && secure) else {
        XCTFail("Bàn phím phần mềm RN mất focus trước khi nhập ô thật: \(fieldKind)")
        return false
      }
      var prefixCommitted = true
      if secure {
        // Một lần gõ qua SecureTextField thực, không chia nhiều lượt sửa/đổi focus.
        // Không nhập mật khẩu khi đang bật Hiện; xác minh nội dung/HTTP bên dưới.
        field.typeText(text)
      } else {
        for offset in stride(from: 0, to: characters.count, by: 8) {
          let end = min(offset + 8, characters.count)
          field.typeText(String(characters[offset..<end]))
          let prefix = String(characters[..<end])
          if !waitForFieldCommit(timeout: 4, { self.fieldText(field, labels: labels) == prefix }) {
            prefixCommitted = false
            break
          }
        }
      }
      let ready = prefixCommitted && waitForFieldCommit(timeout: 6, committed)
      let observed = fieldText(field, labels: labels)
      let masked = observed.map { self.isSecureMask($0) } ?? false
      let lengthMatches = observed.map { $0.count == text.count } ?? false
      print("RN QA auth fieldCommit \(fieldKind) attempt=\(attempt + 1) committed=\(ready) valueReadable=\(observed != nil) masked=\(masked) lengthMatches=\(lengthMatches)")
      if ready { return true }
      if secure {
        // Nếu mask không chứng minh đủ, xác nhận chính nội dung đã gõ ở ô này.
        // Sai nội dung phải đỏ ngay, không gõ lại khi đang hiện mật khẩu.
        if provePasswordByShowHide(field, expected: text) { return true }
        XCTFail("Ô mật khẩu RN chưa xác nhận nội dung thật qua Hiện/Ẩn")
        return false
      }
    }
    XCTFail("Ô nhập RN chưa xác nhận nội dung thật: \(fieldKind)")
    return false
  }

  // Người dùng có thể chạm nhãn để đóng bàn phím hoặc kéo nội dung form.
  // Kéo trong phần nhìn thấy của chính ScrollView, không kéo tùy tiện trên app
  // (có thể bắt đầu trong bàn phím) và không bao giờ bấm tọa độ nút gửi.
  private func revealAuthSubmit(_ submit: XCUIElement) {
    guard !submit.isHittable else { return }
    let namedForm = element("login-scroll")
    require(namedForm)
    guard namedForm.exists else { return }
    let scroll = namedForm.elementType == .scrollView ? namedForm : namedForm.scrollViews.firstMatch
    require(scroll)
    guard scroll.exists else { return }
    print("RN QA auth scroll=\(geometry(scroll))")

    // Chỉ các nhãn tĩnh, không tương tác, đã biết trong chính form.
    let labels = ["Tên đăng nhập", "Username", "Mật khẩu", "Password"]
    let label = scroll.staticTexts.matching(NSPredicate(format: "label IN %@", labels))
      .allElementsBoundByIndex.first { $0.isHittable }
    if let label = label {
      label.tap()
      print("RN QA auth labelDismissAttempt=true")
    } else {
      print("RN QA auth labelDismissAttempt=false")
    }

    for _ in 0..<12 where !submit.isHittable {
      let frame = scroll.frame
      let visible = frame.intersection(app.frame)
      guard !visible.isNull, frame.width > 0, frame.height > 0 else { return }
      let keyboard = app.keyboards.firstMatch
      let bottom = keyboard.exists ? min(visible.maxY, keyboard.frame.minY) : visible.maxY
      // Kể cả AX không báo keyboard, chỉ bắt đầu kéo ở nửa trên của form.
      let startY = min(bottom - 24, visible.minY + visible.height * 0.45)
      let endY = max(visible.minY + 24, startY - 150)
      guard startY - endY >= 56, visible.width >= 48 else { return }
      let x = (visible.midX - frame.minX) / frame.width
      let from = scroll.coordinate(withNormalizedOffset: CGVector(dx: x, dy: (startY - frame.minY) / frame.height))
      let to = scroll.coordinate(withNormalizedOffset: CGVector(dx: x, dy: (endY - frame.minY) / frame.height))
      from.press(forDuration: 0.05, thenDragTo: to)
    }
  }

  private func enterCredentials(_ username: String, _ password: String, registering: Bool) {
    // Xác nhận đúng form đã commit trước khi tìm ô tên vốn có ở cả hai tab.
    let submit = app.buttons[registering ? "login-register" : "login-submit"]
    require(submit)
    XCTAssertTrue(submit.isEnabled, "Nút gửi tài khoản thử chưa bật đúng chế độ")
    let user = app.textFields["login-username"]
    guard tapAndType(user, username, fieldKind: "username",
                     labels: ["Tên đăng nhập", "Username"], secure: false,
                     committed: { self.fieldText(user, labels: ["Tên đăng nhập", "Username"]) == username }) else { return }
    let hadSoftwareKeyboard = app.keyboards.firstMatch.exists
    let pass = app.secureTextFields["login-password"]
    guard tapAndType(pass, password, fieldKind: "password",
                     labels: ["Mật khẩu", "Password"], secure: true,
                     expectSoftwareKeyboard: hadSoftwareKeyboard, viaNext: true, registering: registering,
                     committed: { self.passwordCommitted(pass, expected: password, registering: registering) }) else { return }
    // Chỉ ghi boolean, không ghi nội dung AX hoặc bí mật. HTTP thật vẫn là gate cuối cùng.
    let usernameMatches = (user.value as? String) == username
    let usernameNormalizedMatches = (user.value as? String).map {
      $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == username.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }
    let passwordLengthMatches = (pass.value as? String).map { $0.count == password.count }
    // Giống luồng Android/người dùng: bấm nút thật, không phụ thuộc phím Return của IME.
    require(submit)
    XCTAssertTrue(submit.isEnabled, "Nút gửi tài khoản thử chưa bật")
    print("RN QA auth pre-submit: \(authDiagnostics(submit, usernameMatches: usernameMatches, usernameNormalizedMatches: usernameNormalizedMatches, passwordLengthMatches: passwordLengthMatches))")
    revealAuthSubmit(submit)
    let ready = submit.isHittable
    XCTAssertTrue(ready, "Không chạm được nút gửi tài khoản thử: \(authDiagnostics(submit, usernameMatches: usernameMatches, usernameNormalizedMatches: usernameNormalizedMatches, passwordLengthMatches: passwordLengthMatches))")
    XCTAssertTrue(submit.isEnabled, "Nút gửi tài khoản thử chưa bật")
    guard ready, submit.isEnabled else { return }
    // Đóng bàn phím/cuộn có thể làm mất state: kiểm lại ngay trước nút gửi thật.
    // Registration's newPassword AX keyboard is unusual: prove exact controlled
    // text through the real Show/Hide before the real submit/HTTP gate, not mask length.
    let passReady = registering
      ? provePasswordByShowHide(pass, expected: password)
      : (passwordCommitted(pass, expected: password, registering: false) ||
         provePasswordByShowHide(pass, expected: password))
    XCTAssertTrue(passReady, "Ô mật khẩu RN chưa commit khi chuẩn bị bấm gửi thật")
    guard passReady else { return }
    // Hiện/Ẩn có thể đổi layout. Chỉ bấm khi nút thật lại chạm được và ô đã che.
    revealAuthSubmit(submit)
    let userReady = fieldText(user, labels: ["Tên đăng nhập", "Username"]) == username
    let secureRestored = pass.exists && !app.textFields["login-password"].exists
    let finalReady = submit.isHittable && submit.isEnabled
    print("RN QA auth beforeSubmit usernameCommitted=\(userReady) passwordCommitted=\(passReady) secureRestored=\(secureRestored) submitHittable=\(finalReady)")
    XCTAssertTrue(userReady && passReady && secureRestored && finalReady, "Ô nhập RN hoặc nút gửi thật chưa sẵn sàng")
    guard userReady, passReady, secureRestored, finalReady else { return }
    submit.tap()
    let status = element("login-status")
    let signedIn = status.waitForExistence(timeout: 45)
    XCTAssertTrue(signedIn, "Thiếu trạng thái phiên đăng nhập thật: \(authDiagnostics(submit, usernameMatches: usernameMatches, usernameNormalizedMatches: usernameNormalizedMatches, passwordLengthMatches: passwordLengthMatches))")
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
    tap(element("debug-qa-open"))
    tap(element("nav-remote"))
    require(element("remote-title"))
    tap(element("remote-option-0")) // QUESTIONS[0]: "Cháu" là đáp án đúng.
    let result = element("remote-result")
    for _ in 0..<4 where !result.exists { app.swipeUp() }
    require(result)
    require(app.staticTexts["Chính xác!"])
  }

  // Direct tap is a separate mandatory test, not a retry or substitute for
  // the real registration/login session flow through the visible Next key.
  private func assertDirectSecureInput(registering: Bool) {
    continueAfterFailure = false
    app.launchArguments = ["-AppleLanguages", "(vi)", "-AppleLocale", "vi_VN"]
    app.launchEnvironment["CUTIT_RN_SMOKE_AUTH_TRACE"] = "1"
    app.launch()
    defer { app.terminate() }
    openLogin()
    let user = app.textFields["login-username"]
    // If an earlier synthetic session test stopped after registration, use
    // the real sign-out control before testing the separate input form.
    if !user.waitForExistence(timeout: 5), element("login-status").waitForExistence(timeout: 5) {
      tap(element("login-logout"))
    }
    require(user)
    if registering { tap(element("tab-register")) }
    let username = "iosqad" + String(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(8))
    let password = "IosQa9-" + UUID().uuidString
    guard tapAndType(user, username, fieldKind: "username", labels: ["Tên đăng nhập", "Username"], secure: false,
                     committed: { self.fieldText(user, labels: ["Tên đăng nhập", "Username"]) == username }) else { return }
    XCTAssertTrue(app.keyboards.firstMatch.exists, "Thiếu bàn phím tên đăng nhập trong thử direct tap")
    let pass = app.secureTextFields["login-password"]
    guard tapAndType(pass, password, fieldKind: "password", labels: ["Mật khẩu", "Password"], secure: true,
                     expectSoftwareKeyboard: true, viaNext: false, registering: registering,
                     committed: { self.passwordCommitted(pass, expected: password, registering: registering) }) else { return }
    let proof = provePasswordByShowHide(pass, expected: password)
    print("RN QA auth directInput registering=\(registering) exactSecureRestored=\(proof)")
    XCTAssertTrue(proof, "Direct tap phải nhập đúng nội dung ô mật khẩu thật và che lại")
  }

  func testDirectSecureRegistrationInput() {
    assertDirectSecureInput(registering: true)
  }

  func testDirectSecureLoginInput() {
    assertDirectSecureInput(registering: false)
  }

  func testBundleAndRealSessionPersistence() {
    continueAfterFailure = false
    app.launchArguments = ["-AppleLanguages", "(vi)", "-AppleLocale", "vi_VN"]
    // Chỉ bật OSStatus Keychain và các boolean UIKit cố định, không log nội dung/secret.
    app.launchEnvironment["CUTIT_RN_SMOKE_AUTH_TRACE"] = "1"
    app.launch()
    XCTAssertEqual(app.state, .runningForeground)

    openLogin(captureStartupFailure: true)
    tap(element("tab-register"))
    // Tài khoản thử ngẫu nhiên, DB Gateway memory:// và chỉ loopback.
    let username = "iosqa" + String(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(12))
    let password = "IosQa9-" + UUID().uuidString
    enterCredentials(username, password, registering: true)
    checkSession()

    app.terminate()
    app.launch()
    openLogin()
    require(element("login-status")) // Đọc phiên sau khi kill process, từ iOS Keychain.
    checkSession()

    tap(element("login-logout"))
    require(app.textFields["login-username"])
    enterCredentials(username, password, registering: false)
    checkSession()
    tap(element("login-logout"))
    require(app.textFields["login-username"])
  }
}
