/**
 * Chữ của trang giới thiệu (vi + en), chèn vào HTML lúc build. Không dùng thư viện i18n.
 * Hai bản phải có CÙNG khóa (test/messages.test.ts kiểm). Nội dung học tiếng Việt (câu ví dụ) giữ nguyên tiếng Việt ở cả hai bản.
 * Giọng thân thiện như app. Người dùng xem lại chữ khi duyệt ảnh chụp (Task 4).
 */
export type Lang = 'vi' | 'en';

export type Messages = {
  brand: string;
  meta: { title: string; description: string; apkTitle: string; apkDescription: string; ogAlt: string };
  nav: { login: string; home: string; langLabel: string; skip: string; apk: string };
  hero: { eyebrow: string; title: string; titleEm: string; sub: string; note: string; music: string; musicOn: string };
  cta: { web: string; apk: string; apkSoon: string; apkPwa: string; apkNative: string; apkKinds: string };
  suggest: { text: string; link: string; close: string };
  ba: {
    title: string;
    sentence: string;
    hint: string;
    bac: string;
    trung: string;
    nam: string;
    error: string;
    loading: string;
    playing: string;
    honorific: string;
    toGrandpa: string;
    toSister: string;
    toYounger: string;
  };
  scenes: { label: string; figure: string; items: { name: string; phrase: string }[] };
  how: { eyebrow: string; title: string; steps: { title: string; body: string }[] };
  faq: { eyebrow: string; heading: string; items: { q: string; a: string }[] };
  footer: { privacy: string; deleteAccount: string; apkGuide: string; feedback: string; copy: string };
  apk: {
    title: string;
    intro: string;
    version: string;
    size: string;
    sha: string;
    minAndroid: string;
    download: string;
    rnIntro: string;
    rnDownload: string;
    legacyTitle: string;
    legacyNote: string;
    legacyDownload: string;
    soon: string;
    soonNote: string;
    notAndroid: string;
    openWeb: string;
    stepsTitle: string;
    steps: string[];
    back: string;
  };
};

const vi: Messages = {
  brand: 'Bé Cu Tít',
  meta: {
    title: 'Bé Cu Tít: học tiếng Việt như người Việt nói',
    description: 'Bài học ngắn mỗi ngày, giọng đọc ba miền, xưng hô đúng chuẩn và một người bạn AI luôn sẵn lòng trò chuyện. Bắt đầu miễn phí trên web.',
    apkTitle: 'Tải Bé Cu Tít cho Android (APK)',
    apkDescription: 'Hướng dẫn tải và cài bản APK của Bé Cu Tít trên Android. Dùng iPhone hoặc máy tính? Hãy dùng bản web.',
    ogAlt: 'Bé Cu Tít đội nón lá vẫy chào giữa làng quê Việt Nam'
  },
  nav: { login: 'Đăng nhập', home: 'Bé Cu Tít, về trang chủ', langLabel: 'Ngôn ngữ', skip: 'Bỏ qua, tới nội dung chính', apk: 'Tải APK' },
  hero: {
    eyebrow: 'Một chuyến đi bằng tiếng Việt',
    title: 'Đi một vòng,',
    titleEm: 'học một câu.',
    sub: 'Tập nói tiếng Việt trong những tình huống đời thường. Mỗi lần chơi, bạn mang về một câu dùng được ngoài đời.',
    note: 'Bắt đầu miễn phí · Bài học ngắn mỗi ngày',
    music: '🎵 Nghe làng quê',
    musicOn: '⏸ Tắt tiếng làng quê'
  },
  cta: { web: 'Bắt đầu học', apk: 'Tải APK cho Android', apkSoon: 'Tải APK (Sắp có)', apkPwa: 'Tải APK bản PWA (đang dùng)', apkNative: 'Tải APK bản Native (thử nghiệm)', apkKinds: 'PWA là bản chính, đóng gói từ bản web. Native (React Native) là bản thử, cài thành ứng dụng riêng. Bản thử chưa tự cập nhật: khi có bản mới, có thể phải gỡ rồi cài lại (dữ liệu trên máy chưa đồng bộ sẽ mất).' },
  suggest: { text: 'Bạn muốn xem trang bằng tiếng Anh?', link: 'View in English', close: 'Ẩn gợi ý' },
  ba: {
    title: 'Một câu, ba miền',
    sentence: 'Chào bạn, bạn ăn cơm chưa?',
    hint: 'Bấm để nghe người Bắc, Trung, Nam nói cùng một câu.',
    loading: 'Đang tải:',
    playing: 'Đang phát:',
    bac: 'Bắc',
    trung: 'Trung',
    nam: 'Nam',
    error: 'Không phát được âm thanh lúc này. Bạn thử lại sau nhé.',
    honorific: 'Cùng một câu, nói với ai thì xưng hô khác nhau:',
    toGrandpa: 'Nói với ông: "Ông ăn cơm chưa ạ?"',
    toSister: 'với chị: "Chị ăn cơm chưa?"',
    toYounger: 'với em: "Em ăn cơm chưa?"'
  },
  scenes: {
    label: 'Chọn bưu thiếp',
    figure: 'Bưu thiếp ba điểm dừng',
    items: [
      { name: 'Làng sớm', phrase: '“Cháu chào bà ạ!” · Tình huống mẫu' },
      { name: 'Chợ quê', phrase: '“Xoài bao nhiêu một ký ạ?” · Tình huống mẫu' },
      { name: 'Bến sông', phrase: '“Bến đò ở đâu ạ?” · Tình huống mẫu' }
    ]
  },
  how: {
    eyebrow: 'Nhịp chơi',
    title: 'Từ gặp gỡ đến sưu tầm',
    steps: [
      { title: 'Gặp nhân vật', body: 'Đọc tình huống để biết mình đang nói với ai.' },
      { title: 'Thử nói một câu', body: 'Chọn lời đáp. Nếu chưa đúng, bạn có gợi ý để thử lại.' },
      { title: 'Lưu kỷ niệm', body: 'Qua chặng, cất bưu thiếp vào bộ sưu tập của bạn.' }
    ]
  },
  faq: {
    eyebrow: 'Trước khi bắt đầu',
    heading: 'Bạn có thắc mắc?',
    items: [
      { q: 'Có tốn tiền không?', a: 'Bạn bắt đầu học miễn phí. Sau này có thể có gói nâng cao, và chúng tôi sẽ nói rõ trước.' },
      { q: 'Có app iPhone không?', a: 'Chưa có. Bạn dùng bản web trên Safari, cũng học được đầy đủ.' },
      { q: 'Cài APK thế nào?', a: 'Chỉ cần ba bước, có hình minh họa. Xem trang hướng dẫn cài APK.' },
      { q: 'Dữ liệu của tôi đi đâu?', a: 'Bạn xem chi tiết ở trang Quyền riêng tư. Bạn cũng có thể xóa tài khoản bất cứ lúc nào.' },
      { q: 'Học được khi không có mạng không?', a: 'Phần lớn bài học đã tải sẵn vẫn mở được. Trò chuyện với Cu Tít cần có mạng.' }
    ]
  },
  footer: { privacy: 'Quyền riêng tư', deleteAccount: 'Xóa tài khoản', apkGuide: 'Hướng dẫn cài APK', feedback: 'Góp ý', copy: 'Bé Cu Tít' },
  apk: {
    title: 'Tải Bé Cu Tít cho Android',
    intro: 'Cài trực tiếp bản APK nếu bạn dùng điện thoại Android.',
    version: 'Phiên bản',
    size: 'Cỡ tệp',
    sha: 'SHA-256 (để kiểm tệp tải về đúng)',
    minAndroid: 'Yêu cầu Android',
    download: 'Tải APK',
    rnIntro: 'Bản ứng dụng React Native dành cho Android 7 trở lên. Nếu đã cài Bé Cu Tít, hãy cập nhật trực tiếp; không gỡ ứng dụng cũ.',
    rnDownload: 'Tải APK React Native (Android 7+)',
    legacyTitle: 'Nếu máy dùng Android 6',
    legacyNote: 'Bản cũ hỗ trợ Android 6. Không dùng bản này để cài lùi từ React Native hoặc gỡ ứng dụng đang dùng.',
    legacyDownload: 'Tải APK cũ (Android 6)',
    soon: 'Sắp có',
    soonNote: 'Học ngay trên trình duyệt, không cần cài ứng dụng.',
    notAndroid: 'Bạn đang dùng iPhone hoặc máy tính. APK chỉ cài được trên Android, nên hãy dùng bản web.',
    openWeb: 'Mở bản web',
    stepsTitle: 'Cài đặt trong ba bước',
    steps: [
      'Tải tệp APK về điện thoại, rồi mở tệp vừa tải.',
      'Nếu máy hỏi, bật "Cho phép cài ứng dụng từ nguồn này" cho trình duyệt hoặc ứng dụng Tệp.',
      'Bấm Cài đặt, rồi mở Bé Cu Tít.'
    ],
    back: 'Về trang chủ'
  }
};

const en: Messages = {
  brand: 'Bé Cu Tít',
  meta: {
    title: 'Bé Cu Tít: learn Vietnamese the way it is really spoken',
    description: 'Short daily lessons, three regional accents, the right way to address people, and an AI friend who loves to chat. Start free on the web.',
    apkTitle: 'Get Bé Cu Tít for Android (APK)',
    apkDescription: 'How to download and install the Bé Cu Tít APK on Android. On iPhone or a computer? Use the web version.',
    ogAlt: 'Cu Tít in a conical hat waving hello in a Vietnamese village'
  },
  nav: { login: 'Log in', home: 'Bé Cu Tít, back to home', langLabel: 'Language', skip: 'Skip to main content', apk: 'Get the APK' },
  hero: {
    eyebrow: 'A trip in Vietnamese',
    title: 'Take a lap,',
    titleEm: 'learn a phrase.',
    sub: 'Practise speaking Vietnamese in everyday situations. Every round, you take home one phrase you can really use.',
    note: 'Free to start · Short lessons every day',
    music: '🎵 Hear the village',
    musicOn: '⏸ Stop village sounds'
  },
  cta: { web: 'Start learning', apk: 'Get the Android APK', apkSoon: 'Android APK (coming soon)', apkPwa: 'Get the PWA APK (current)', apkNative: 'Get the Native APK (preview)', apkKinds: 'PWA is the main app, packaged from the web version. Native (React Native) is a preview that installs as a separate app. The preview does not update itself: a newer build may require uninstalling first (unsynced data on the device is lost).' },
  suggest: { text: 'Prefer this page in English?', link: 'View in English', close: 'Dismiss' },
  ba: {
    title: 'One sentence, three accents',
    sentence: 'Chào bạn, bạn ăn cơm chưa?',
    hint: 'Tap to hear the same sentence in Northern, Central and Southern Vietnamese.',
    loading: 'Loading:',
    playing: 'Playing:',
    bac: 'North',
    trung: 'Central',
    nam: 'South',
    error: "Couldn't play the audio right now. Please try again later.",
    honorific: 'Who you talk to changes how you address them:',
    toGrandpa: 'To a grandfather: "Ông ăn cơm chưa ạ?"',
    toSister: 'to an older sister: "Chị ăn cơm chưa?"',
    toYounger: 'to a younger person: "Em ăn cơm chưa?"'
  },
  scenes: {
    label: 'Pick a postcard',
    figure: 'A postcard with three stops',
    items: [
      { name: 'Early village', phrase: '“Cháu chào bà ạ!” · Sample situation' },
      { name: 'Country market', phrase: '“Xoài bao nhiêu một ký ạ?” · Sample situation' },
      { name: 'River ferry', phrase: '“Bến đò ở đâu ạ?” · Sample situation' }
    ]
  },
  how: {
    eyebrow: 'How it plays',
    title: 'From meeting to collecting',
    steps: [
      { title: 'Meet a character', body: 'Read the situation to know who you are talking to.' },
      { title: 'Try saying a phrase', body: 'Pick a reply. If it is not right yet, you get a hint to try again.' },
      { title: 'Keep a memory', body: 'Finish a stop and file the postcard in your collection.' }
    ]
  },
  faq: {
    eyebrow: 'Before you start',
    heading: 'Any questions?',
    items: [
      { q: 'Does it cost money?', a: 'You can start for free. An advanced plan may come later, and we will say so clearly beforehand.' },
      { q: 'Is there an iPhone app?', a: 'Not yet. Use the web version in Safari; you can learn everything there.' },
      { q: 'How do I install the APK?', a: 'Just three steps, with pictures. See the APK install guide.' },
      { q: 'Where does my data go?', a: 'See the Privacy page for details. You can also delete your account at any time.' },
      { q: 'Can I learn offline?', a: 'Most downloaded lessons still open without internet. Chatting with Cu Tít needs a connection.' }
    ]
  },
  footer: { privacy: 'Privacy', deleteAccount: 'Delete account', apkGuide: 'APK install guide', feedback: 'Feedback', copy: 'Bé Cu Tít' },
  apk: {
    title: 'Get Bé Cu Tít for Android',
    intro: 'Install the APK directly if you use an Android phone.',
    version: 'Version',
    size: 'File size',
    sha: 'SHA-256 (to check your download)',
    minAndroid: 'Requires Android',
    download: 'Download APK',
    rnIntro: 'The React Native app requires Android 7 or newer. If Bé Cu Tít is already installed, update it directly; do not uninstall the old app.',
    rnDownload: 'Download React Native APK (Android 7+)',
    legacyTitle: 'If your device runs Android 6',
    legacyNote: 'The previous app supports Android 6. Do not use it to downgrade from React Native or uninstall your current app.',
    legacyDownload: 'Download previous APK (Android 6)',
    soon: 'Coming soon',
    soonNote: 'Start learning in your browser. No installation needed.',
    notAndroid: 'You are on an iPhone or a computer. An APK only installs on Android, so please use the web version.',
    openWeb: 'Open the web version',
    stepsTitle: 'Install in three steps',
    steps: [
      'Download the APK file to your phone, then open the file.',
      'If asked, allow installing apps from this source for your browser or Files app.',
      'Tap Install, then open Bé Cu Tít.'
    ],
    back: 'Back to home'
  }
};

export const messages: Record<Lang, Messages> = { vi, en };
