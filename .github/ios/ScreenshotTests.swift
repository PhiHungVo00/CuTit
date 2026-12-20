import XCTest

final class ScreenshotTests: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "vn.edu.uit.becutit")
    private var web: XCUIElement { app.webViews.firstMatch }

    func testVietnameseScreens() {
        continueAfterFailure = false
        app.launchArguments = ["-AppleLanguages", "(vi)", "-AppleLocale", "vi_VN"]
        app.launch()

        let welcome = web.buttons.matching(NSPredicate(
            format: "label IN %@", ["Học thử, chưa cần tài khoản", "Try it first, no account yet"]
        )).firstMatch
        tap(welcome)
        XCTAssertTrue(welcome.waitForNonExistence(timeout: 10))

        // Người mới được dẫn hướng dẫn ngay sau màn chào; bỏ qua để chụp các màn chính.
        let skipTour = web.buttons.matching(NSPredicate(format: "label IN %@", ["Bỏ qua", "Skip"])).firstMatch
        tap(skipTour)
        XCTAssertTrue(skipTour.waitForNonExistence(timeout: 10))

        // WebKit có thể giữ ngôn ngữ của máy dù tiến trình App có AppleLanguages.
        if !web.links["Học"].exists {
            tap(web.links["Profile"])
            tap(link(startingWith: "Settings"))
            tap(link(startingWith: "Language"))
            tap(web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Tiếng Việt")).firstMatch)
            tap(web.links["Học"])
        }

        let firstLesson = link(startingWith: "Bắt đầu bài đầu tiên")
        require(firstLesson)
        capture("01-hoc", showing: web.staticTexts["Chào bạn!"])
        tap(firstLesson)
        capture("02-bai-hoc", showing: web.buttons["Tiếp tục"])
        tap(web.buttons["Đóng bài học"])

        tap(web.links["Luyện tập"])
        capture("03-luyen-tap", showing: link(startingWith: "Ôn ngay:"))
        tap(web.links["Bạn bè"])
        capture("04-ban-be", showing: link(startingWith: "Tìm bạn và lời mời"))
        tap(web.links["Hồ sơ"])
        capture("05-ho-so", showing: web.staticTexts["Bạn học tiếng Việt"])
    }

    private func link(startingWith label: String) -> XCUIElement {
        web.links.matching(NSPredicate(format: "label BEGINSWITH %@", label)).firstMatch
    }

    private func require(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 20), "Thiếu nội dung màn hình", file: file, line: line)
    }

    private func tap(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        require(element, file: file, line: line)
        for _ in 0..<5 where !element.isHittable { web.swipeUp() }
        XCTAssertTrue(element.isHittable, "Không thể chạm phần tử", file: file, line: line)
        element.tap()
    }

    private func capture(_ name: String, showing element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        require(element, file: file, line: line)
        XCTAssertTrue(element.isHittable, "Nội dung màn hình chưa hiện: \(name)", file: file, line: line)
        XCTAssertEqual(app.state, .runningForeground, file: file, line: line)
        let attachment = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        XCTAssertEqual(app.state, .runningForeground, file: file, line: line)
    }
}
