"""Dựng báo cáo thiết kế kỹ thuật (Word) khớp với mã trên main.

Chạy ở gốc repo:  python3 tools/tai-lieu-tdd/bao_cao.py   rồi   python3 tools/tai-lieu-tdd/kiem_bao_cao.py
Cần python-docx. Có LibreOffice và pdftotext thì mục lục được điền sẵn số trang.
"""
import shutil
import subprocess
import tempfile
from pathlib import Path

from khung_word import BaoCao, RONG_CM
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt, RGBColor

GOC = Path(__file__).resolve().parents[2]
RA = GOC / 'docs/bao-cao/Bao_Cao_Thiet_Ke_Kien_Truc_Toan_Dien_TDD_UIT.docx'
ANH = GOC / 'docs/bao-cao'
TEN = 'Báo cáo thiết kế kỹ thuật: Học tiếng Việt cùng Bé Cu Tít'

MUC = [
    '1. Mục đích và phạm vi',
    '2. Yêu cầu của đề bài và mức đáp ứng',
    '3. Bảy nguyên tắc kiến trúc',
    '4. Kiến trúc tổng thể và công nghệ',
    '5. Micro frontend, giao diện cho AI agent và MVVM',
    '6. Gateway: Clean Architecture bản gọn và modular monolith',
    '7. Nhà cung cấp AI và chuỗi dự phòng',
    '8. Tám thuật toán tự viết',
    '9. Mười hai màn hình của đề bài và phần mở rộng',
    '10. Mô hình dữ liệu',
    '11. Bảo mật, quyền riêng tư và kiểm soát chi phí',
    '12. Yêu cầu phi chức năng',
    '13. Quy trình phát triển và AI agent hỗ trợ lập trình',
    '14. Phân vai và tiến độ',
    '15. Quyết định kiến trúc và rủi ro',
    '16. Giới hạn hiện tại và việc còn lại',
    'Phụ lục A. Cấu trúc kho mã',
    'Phụ lục B. Tiêu chuẩn hoàn thành',
    'Phụ lục C. Tài liệu tham khảo',
]


def bia(b):
    def dong(t, co, mau, dam=False, truoc=0, sau=6):
        p = b.d.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(truoc), Pt(sau)
        r = p.add_run(t)
        r.font.size, r.bold = Pt(co), dam
        r.font.color.rgb = RGBColor.from_string(mau)

    dong('ĐẠI HỌC QUỐC GIA TP. HỒ CHÍ MINH', 12, '1E3A8A', True, 20, 2)
    dong('TRƯỜNG ĐẠI HỌC CÔNG NGHỆ THÔNG TIN', 13, '1E3A8A', True, 0, 2)
    dong('Khoa Kỹ thuật Phần mềm', 11, '475569')
    dong('BÁO CÁO THIẾT KẾ KỸ THUẬT', 24, '1E3A8A', True, 110, 6)
    dong('Hệ thống học tiếng Việt cho người nước ngoài cùng Bé Cu Tít', 15, '334155', True, 0, 14)
    dong('Micro frontend và giao diện thân thiện với AI agent', 13, '475569', False, 0, 80)
    dong('Môn học: Chuyên đề Mobile and Pervasive Computing (SE405.R11)', 11, '334155')
    dong('Phiên bản 3.1, ngày 29/12/2026', 11, '334155')
    dong('Đối chiếu với mã nguồn nhánh main, commit 71f08a29', 11, '334155', False, 0, 70)
    b.ghi_chu('Bản này khác gì bản 2.0?',
              'Bản 2.0 viết từ đầu dự án nên mô tả nhiều thứ dự định làm. Bản 3.0 viết lại theo những gì mã nguồn đang có, bản 3.1 cập nhật tới ngày 29/12/2026. '
              'Phần nào chưa làm hoặc mới làm một phần đều được ghi rõ, và gom lại ở Mục 16.')


def m1(b):
    b.h1(MUC[0])
    b.doan('Tài liệu này mô tả kiến trúc của ứng dụng học tiếng Việt cùng Bé Cu Tít như đang có trong mã nguồn. '
           'Người đọc có thể mở từng tệp được nêu để đối chiếu.')
    b.h2('1.1 Bối cảnh')
    b.doan('Người nước ngoài học tiếng Việt thường vướng ba chỗ: sáu thanh điệu, cách xưng hô theo tuổi và quan hệ, '
           'và khác biệt giữa ba miền. Ứng dụng dạy ba phần này qua bài học ngắn và qua trò chuyện với Bé Cu Tít, '
           'một gia sư AI có giao diện riêng chứ không chỉ trả lời bằng chữ.')
    b.h2('1.2 Hai trọng tâm của đề tài')
    b.y('**Micro frontend.** Giao diện được chia thành tám phần độc lập, mỗi phần lo một nhóm chức năng và được ráp vào một khung chung (Mục 5.1 đến 5.4).',
        '**Giao diện thân thiện với AI agent.** AI không chỉ sinh chữ. AI chọn một loại thẻ có sẵn, ứng dụng dựng thẻ đó bằng thành phần của mình và dẫn người học tới đúng màn luyện tập (Mục 5.5 đến 5.7).')
    b.doan('MVVM và Clean Architecture là phần bổ trợ: MVVM sắp xếp mã bên trong từng phần giao diện (Mục 5.8), Clean Architecture sắp xếp mã ở máy chủ (Mục 6).')
    b.h2('1.3 Phạm vi')
    b.y('**Có trong phạm vi:** 12 màn hình của đề bài, lộ trình bài học, bạn bè và nhắn tin, Gateway, cơ sở dữ liệu, trang quản trị, trang giới thiệu, app Android đóng gói bằng Capacitor.',
        '**Ngoài phạm vi:** huấn luyện mô hình AI, đưa lên Google Play và App Store, thu phí người dùng.')


def m2(b):
    b.h1(MUC[1])
    b.doan('Bảy yêu cầu dưới đây lấy từ đề bài gốc của đồ án. Cột cuối ghi thẳng phần còn thiếu.')
    b.bang(['Mã', 'Đề bài yêu cầu', 'Ứng dụng hiện có', 'Mức đáp ứng'], [
        ['R1', 'Đủ 12 màn hình', 'Đủ 12 màn, thêm lộ trình bài học và bạn bè (Mục 9)', '**Đạt.** Một vài API phụ còn trả dữ liệu mẫu (Mục 16)'],
        ['R2a', 'Micro frontend bằng React', '1 khung và 8 phần giao diện React, ráp lúc build, ranh giới do công cụ kiểm (Mục 5.1)', '**Đạt theo phương án dự phòng** của đề bài. Chưa phát hành riêng từng phần'],
        ['R2b', 'Giao diện tương tác cho AI agent', 'AI trả thẻ có cấu trúc, app dựng thẻ bằng thành phần của mình (Mục 5.5)', '**Đạt.** Có thẻ dẫn tới màn luyện tập và thẻ trả lời ngay trong trò chuyện'],
        ['R3', 'Quy mô 5 thành viên', 'Phân vai ban đầu 5 vai, nhóm hiện có 4 người (Mục 14)', '**Đạt**'],
        ['R4', 'Hoàn thành trong 8 tuần', 'Tiến độ thật ghi trong nhật ký dự án (Mục 14)', 'Đủ 12 màn, còn hoàn thiện'],
        ['R5', 'Dịch vụ trực tuyến: máy chủ nhận yêu cầu, gọi API, trả kết quả', 'Gateway giữ khóa, kiểm quyền và hạn mức rồi mới gọi AI (Mục 6)', '**Đạt**, chạy một bản duy nhất'],
        ['R6', 'Ưu tiên API có sẵn, chỉ tự viết khi thiếu', 'AI gọi qua API. Tám thuật toán tự viết nằm trong danh mục đóng (Mục 8)', '**Đạt**'],
        ['R7', 'Không làm nhiều nền tảng riêng', 'Một mã nguồn React cho web, PWA và Android qua Capacitor', '**Đạt.** iOS chưa thử trên máy thật'],
    ], [7, 24, 38, 31])


def m3(b):
    b.h1(MUC[2], trang_moi=False)
    b.doan('Bảy nguyên tắc giữ nguyên từ bản thiết kế đầu. Cột giữa là cách mã nguồn thực hiện hiện nay.')
    b.bang(['Nguyên tắc', 'Thực hiện trong mã', 'Ghi chú'], [
        ['**1. API trước**', 'Nghe, nhìn và trả lời đều gọi nhà cung cấp AI qua Gateway', 'Giọng đọc khóa học được dựng sẵn bằng mô hình mã mở, chạy một lần trên máy tính, không chạy ở máy chủ'],
        ['**2. App không giữ khóa**', 'Khóa nằm ở biến môi trường của Gateway. Luật `client-does-not-import-gateway` chặn mã máy chủ lọt vào app', ''],
        ['**3. Tự viết có kiểm soát**', 'Chỉ tám thuật toán A1 đến A8 (Mục 8)', ''],
        ['**4. Gọi theo năng lực**', 'Mã gọi `stt.transcribe`, `tts.synthesize`, `llm.generateJson`. Tên hãng chỉ xuất hiện ở `apps/gateway/src/providers`', 'Đổi hãng bằng biến môi trường'],
        ['**5. Hợp đồng đi trước**', 'Mọi yêu cầu và phản hồi có lược đồ Zod trong `packages/contracts`, dùng chung cho app và Gateway', 'Không sinh OpenAPI, không dùng máy chủ giả. Khi chưa có khóa AI, Gateway báo bận, không trả câu trả lời giả'],
        ['**6. AI trả JSON có cấu trúc**', 'Kiểm bằng Zod ở Gateway, làm sạch lần hai ở app, không dựng HTML từ AI', 'Mục 5.6'],
        ['**7. Các phần độc lập**', 'Không phần nào được import phần khác, CI kiểm bằng dependency-cruiser', 'Độc lập về mã, chưa độc lập về phát hành (Mục 5.2)'],
    ], [22, 48, 30])


def m4(b):
    b.h1(MUC[3])
    b.h2('4.1 Sơ đồ tổng thể')
    b.doan('Hệ thống có ba tầng: app phía người học, Gateway, và dữ liệu cùng dịch vụ ngoài. App không bao giờ gọi thẳng nhà cung cấp AI.')
    b.hinh(ANH / 'so-do-kien-truc.png', 'Hình 1. Kiến trúc tổng thể. Màu xanh lá là phần phục vụ giao diện cho AI agent.',
           'Sơ đồ ba tầng: client gồm host-shell và tám micro frontend, Gateway chia mô-đun, dữ liệu và dịch vụ ngoài')
    b.h2('4.2 Một lượt trò chuyện')
    b.buoc('Người học gõ chữ, hoặc nói. Nếu nói, app gửi âm thanh tới `/v1/speech/transcribe` để lấy bản chép lời trước.',
           'App gửi câu nói, tối đa 10 lượt gần nhất và bản tóm tắt cuộc trò chuyện tới `/v1/chat/turn`.',
           'Gateway kiểm dữ liệu, giữ trước một lượt trong hạn mức, rồi mở luồng SSE và gửi ngay sự kiện `transcript`.',
           'Gateway chờ AI trả **trọn vẹn** một JSON, kiểm bằng Zod, rồi mới phát từng từ cho app.',
           'App hiện câu trả lời, câu sửa lỗi và các thẻ AI. Khi gọi thoại theo lượt, app đọc câu trả lời bằng giọng của thiết bị.')
    b.ghi_chu('Điểm cần nói đúng khi thuyết trình:',
              'chữ hiện dần là do Gateway phát lại từng từ sau khi đã có đủ câu trả lời, không phải AI truyền trực tiếp. '
              'Đổi lại, câu trả lời luôn được kiểm trước khi người học nhìn thấy. AI lỗi thì lượt được hoàn lại.')
    b.h2('4.3 Một mã nguồn cho web, PWA và Android')
    b.y('**Web và PWA:** `vite-plugin-pwa` lưu sẵn khung và các màn để mở được khi mất mạng. Dữ liệu từ `/v1/` không bị lưu đệm.',
        '**Android:** Capacitor 7 đóng gói đúng bản web đó. Phần gốc bổ sung cho cuộc gọi, thông báo và âm thanh nằm trong `apps/host-shell/android`.',
        '**iOS:** đã có gói phụ thuộc và quy trình dựng, chưa chạy thử trên iPhone thật.',
        '**React Native:** nhóm đang viết lại app di động ở pull request #413. Phần này chưa có trên nhánh main nên báo cáo không mô tả.')
    b.h2('4.4 Công nghệ đang dùng')
    b.doan('Bảng chỉ liệt kê thư viện có trong `package.json` của kho mã.')
    w = lambda ten, url: f'[{ten}]({url})'
    b.bang(['Tầng', 'Công nghệ', 'Gói', 'Dùng để'], [
        ['Giao diện', w('React 18', 'https://react.dev/'), '`react`, `react-dom`', 'Dựng giao diện'],
        ['', w('React Router 7', 'https://reactrouter.com/'), '`react-router-dom`', 'Chuyển màn bằng URL'],
        ['', w('Zustand 5', 'https://zustand.docs.pmnd.rs/'), '`zustand`', 'Kho trạng thái người học'],
        ['', w('Tailwind CSS 4', 'https://tailwindcss.com/docs'), '`tailwindcss`, `@tailwindcss/vite`', 'Kiểu dáng, kèm bộ biến màu riêng'],
        ['', w('Radix UI', 'https://www.radix-ui.com/primitives'), '`@radix-ui/react-dialog`', 'Bảng 20 cặp xưng hô'],
        ['', w('idb', 'https://github.com/jakearchibald/idb'), '`idb`', 'Lưu lịch sử trò chuyện trên máy'],
        ['', w('Comlink', 'https://github.com/GoogleChromeLabs/comlink'), '`comlink`', 'Gọi Web Worker phân tích cao độ'],
        ['Đóng gói', w('Vite 6', 'https://vite.dev/guide/'), '`vite`, `vite-plugin-pwa`', 'Build, tách chunk, PWA'],
        ['', w('Capacitor 7', 'https://capacitorjs.com/docs'), '`@capacitor/core`, `@capacitor/android`', 'App Android'],
        ['Gateway', w('Fastify 5', 'https://fastify.dev/docs/latest/'), '`fastify`, `@fastify/jwt`, `@fastify/rate-limit`, `@fastify/websocket`', 'Máy chủ API'],
        ['', w('Zod 4', 'https://zod.dev/'), '`zod`', 'Hợp đồng dữ liệu'],
        ['Dữ liệu', w('Drizzle ORM', 'https://orm.drizzle.team/docs/overview'), '`drizzle-orm`, `drizzle-kit`', 'Truy vấn, đổi cấu trúc bảng'],
        ['', w('PostgreSQL', 'https://www.postgresql.org/docs/'), '`postgres`, `@electric-sql/pglite`', 'Bản thật trên Neon, bản nhúng khi thử'],
        ['', w('Kho kiểu S3', 'https://developers.cloudflare.com/r2/'), '`@aws-sdk/client-s3`', 'Tệp đính kèm, tùy chọn'],
        ['Kho mã', w('pnpm', 'https://pnpm.io/workspaces') + ', ' + w('Turborepo', 'https://turborepo.com/docs'), '`turbo`', 'Nhiều gói trong một kho'],
        ['', w('dependency-cruiser', 'https://github.com/sverweij/dependency-cruiser'), '`dependency-cruiser`', 'Kiểm ranh giới micro frontend'],
        ['Theo dõi lỗi', w('Sentry', 'https://docs.sentry.io/'), '`@sentry/browser`, `@sentry/core`', 'Báo lỗi đã lọc dữ liệu cá nhân'],
        ['Kiểm thử', w('Vitest', 'https://vitest.dev/') + ', ' + w('Playwright', 'https://playwright.dev/'), '`vitest`, `@playwright/test`', 'Kiểm từng phần và kiểm cả luồng'],
        ['', w('axe-core', 'https://github.com/dequelabs/axe-core-npm'), '`@axe-core/playwright`', 'Kiểm trợ năng'],
    ], [13, 24, 35, 28])
    b.doan('Đa ngôn ngữ Việt và Anh dùng hàm tự viết `defineMessages` ở `packages/state/src/i18n.ts` thay cho thư viện ngoài, để giảm dung lượng tải đầu. '
           'Mỗi phần giao diện giữ từ điển của mình.')
    b.h2('4.5 Công nghệ bản 2.0 có nêu nhưng ứng dụng không dùng')
    b.bang(['Bản 2.0 ghi', 'Thực tế'], [
        ['Module Federation', 'Ráp lúc build bằng `import()` động của Vite (Mục 5.2)'],
        ['TanStack Query', 'Gói tự viết `packages/api-client` và kho Zustand'],
        ['i18next', 'Hàm `defineMessages`'],
        ['Redis', 'Hạn mức và phiên lưu ở PostgreSQL. Giới hạn theo phút lưu trong bộ nhớ của Gateway'],
        ['Supabase, Cloud Run, Docker', 'Neon cho dữ liệu, một máy ảo nhỏ cho Gateway, Cloudflare Pages cho ba trang web'],
        ['Gemini 1.5, GPT-4o-mini, Azure Speech, Google Cloud Speech', 'Chuỗi nhà cung cấp cấu hình được, mặc định `gemini-3.5-flash-lite` (Mục 7)'],
        ['shadcn/ui, Lucide, Chart.js, pitch-detection', 'Thành phần, biểu tượng, biểu đồ và thuật toán cao độ tự viết'],
        ['MSW, Prism, OpenAPI, k6', 'Không có trong mã. Đo tải bằng kịch bản tự viết `apps/gateway/scripts/do-tai.mjs`'],
    ], [38, 62])
    b.h2('4.6 Mẫu thiết kế có thật trong mã')
    b.doan('Bản 2.0 liệt kê đủ 23 mẫu GoF. Khi đối chiếu, một số tệp không tồn tại nên bảng dưới chỉ giữ những mẫu tìm thấy trong mã và đang được dùng.')
    b.bang(['Mẫu', 'Vị trí', 'Vai trò'], [
        ['Builder', '`packages/prompts/src/PromptBuilder.ts`', 'Lắp chỉ dẫn cho AI: nhân vật, trình độ, phương ngữ, mức sửa lỗi'],
        ['Factory', '`apps/gateway/src/providers/registry.ts`', 'Dựng chuỗi nhà cung cấp AI từ biến môi trường'],
        ['Adapter', '`apps/gateway/src/providers/openaiCompat.ts`', 'Đưa API nhiều hãng về cùng một interface'],
        ['Chain of Responsibility', '`apps/gateway/src/providers/chain.ts`', 'Nguồn AI này lỗi thì chuyển nguồn kế'],
        ['Facade', '`apps/gateway/src/routes/chat.ts`', 'Gom hạn mức, AI và luồng SSE vào một địa chỉ'],
        ['Proxy', '`apps/gateway/src/cache/TTSCacheProxy.ts`', 'Tìm âm thanh có sẵn trước khi tổng hợp mới'],
        ['Singleton, Observer', '`packages/shared/src/bus/EventBus.ts`', 'Báo sự kiện giữa các phần giao diện'],
        ['Visitor', '`packages/ui/src/agent-blocks/sanitize.ts`', 'Làm sạch thẻ do AI gửi'],
        ['State', '`apps/mfe-conversation/src/state/TurnStateMachine.ts`', 'Vòng đời một lượt trò chuyện'],
        ['Memento', '`packages/exercises/src/sentence/SentenceBuilderMemento.ts`', 'Hoàn tác khi ghép câu'],
        ['Strategy', '`packages/audio-dsp/src/pitch/PitchStrategy.ts`', 'Đổi giữa YIN và McLeod, đang dùng YIN'],
        ['Bridge', '`packages/audio-dsp/src/audio/AudioCaptureBridge.ts`', 'Tách việc thu âm khỏi nền tảng'],
        ['Flyweight', '`packages/content/src/pitch/PitchReferenceFlyweight.ts`', 'Dùng chung sáu đường cao độ mẫu'],
        ['Interpreter', '`packages/content/src/honorifics/HonorificInterpreter.ts`', 'Suy ra cặp xưng hô từ ngữ cảnh'],
    ], [20, 45, 35])


def m5(b):
    b.h1(MUC[4])
    b.doan('Đây là phần chính của đề tài. Mục 5.1 đến 5.4 nói về micro frontend, 5.5 đến 5.7 nói về giao diện cho AI agent, 5.8 nói về cách sắp xếp mã bên trong một phần.')
    b.h2('5.1 Một khung và tám phần giao diện')
    b.bang(['Phần', 'Màn hình', 'Điểm vào công khai'], [
        ['**host-shell** (khung)', 'Thanh tab, tuyến đường, cô lập lỗi, tài khoản khách, đồng bộ, PWA, Android', '`apps/host-shell/src/routes.tsx`'],
        ['**mfe-path**', 'Lộ trình, bài học, ôn tập, kiểm tra vượt chương', '`apps/mfe-path/src/index.ts`'],
        ['**mfe-conversation**', 'Trò chuyện, nhập vai, gọi thoại với Cu Tít', '`apps/mfe-conversation/src/index.ts`'],
        ['**mfe-practice**', 'Thẻ luyện tập, ghép câu', '`apps/mfe-practice/src/index.ts`'],
        ['**mfe-learner**', 'Làm quen và xếp lớp, hồ sơ, tiến độ, cài đặt, đăng nhập, góp ý', '`apps/mfe-learner/src/index.ts`'],
        ['**mfe-speech-lab**', 'Phát âm, phòng tập thanh, phương ngữ', '`apps/mfe-speech-lab/src/index.ts`'],
        ['**mfe-vision**', 'Camera từ vựng', '`apps/mfe-vision/src/index.ts`'],
        ['**mfe-knowledge**', 'Cách xưng hô, cẩm nang văn hóa', '`apps/mfe-knowledge/src/index.ts`'],
        ['**mfe-social**', 'Tìm bạn, nhắn tin, nhóm, gọi bạn bè', '`apps/mfe-social/src/index.ts`'],
    ], [22, 44, 34])
    b.hinh_nhieu([(ANH / 'anh/man-hoc.png', 'Màn Học của mfe-path'), (ANH / 'anh/man-chat-the-ai.png', 'Màn trò chuyện của mfe-conversation'),
                  (ANH / 'anh/man-xung-ho.png', 'Màn xưng hô của mfe-knowledge'), (ANH / 'anh/man-phat-am.png', 'Màn phát âm của mfe-speech-lab')],
                 'Hình 2. Bốn màn từ bốn phần khác nhau: mfe-path, mfe-conversation, mfe-knowledge, mfe-speech-lab. Người học thấy một ứng dụng liền mạch.', 3.9)
    b.h2('5.2 Ráp lúc build thay cho ráp lúc chạy')
    b.doan('Khung giữ một bảng đăng ký. Mỗi dòng nối một đường dẫn với một lệnh tải lười, nên người học chỉ tải màn nào họ mở.')
    b.ma("""// apps/host-shell/src/routes.tsx (rút gọn)
export const SCREENS: ScreenRoute[] = [
  screen('/xung-ho',   () => import('./screens/hoc/HonorificScreen')),
  screen('/hoi-thoai', () => import('./screens/cu-tit/ChatRoute')),
  screen('/phat-am',   () => import('./screens/luyen-tap/ToneLabRoute')),
  // ...
];

// apps/host-shell/src/screens/cu-tit/ChatRoute.tsx (rút gọn): chỉ lấy điểm vào công khai
import { ChatScreen } from '@vietlearning/mfe-conversation';""")
    b.bang(['Tiêu chí', 'Ráp lúc build (đang dùng)', 'Ráp lúc chạy (Module Federation)'], [
        ['Tải lần đầu', 'Một khung, từng màn tải riêng', 'Thêm một tệp kê khai cho mỗi phần trước khi tải màn'],
        ['Mất mạng, đóng gói Android', 'Có sẵn đủ mọi màn', 'Cần tải phần từ xa hoặc tự đóng gói thêm'],
        ['Số bản React', 'Chắc chắn một bản', 'Phải cấu hình dùng chung và khớp phiên bản'],
        ['Phát hành riêng một phần', '**Không.** Sửa một phần phải build lại khung', '**Có**'],
        ['Phát hiện lỗi ghép', 'Ngay lúc build', 'Lúc người dùng mở màn'],
    ], [24, 38, 38])
    b.doan('Đề bài có dự liệu trường hợp này: phần quản trị rủi ro ghi phương án dự phòng là `import()` động lúc build. '
           'Nhóm chọn phương án đó vì ứng dụng cần chạy khi mất mạng và cần đóng gói Android. Cái mất là khả năng phát hành riêng từng phần, và nhóm chấp nhận điều này.')
    b.h2('5.3 Ranh giới do công cụ giữ')
    b.doan('Ráp lúc build dễ khiến các phần dính vào nhau. Lệnh `pnpm lint:boundaries` chạy trong CI và báo lỗi khi vi phạm sáu luật ở `.dependency-cruiser.cjs`:')
    b.bang(['Luật', 'Ngăn điều gì'], [
        ['`no-cross-remote-imports`', 'Phần này import phần khác'],
        ['`host-uses-public-entry-only`', 'Khung đi sâu vào tệp nội bộ của một phần'],
        ['`packages-do-not-import-apps`', 'Gói dùng chung phụ thuộc ngược vào ứng dụng'],
        ['`client-does-not-import-gateway`', 'Mã máy chủ lọt vào app'],
        ['`no-import-admin-app`', 'Phần khác import trang quản trị'],
        ['`admin-is-independent`', 'Trang quản trị import app học hoặc Gateway'],
    ], [40, 60])
    b.h2('5.4 Các phần nói chuyện với nhau')
    b.y('**URL.** Cách chính. Thẻ AI trong màn trò chuyện mở màn xưng hô bằng đường dẫn `/xung-ho`.',
        '**Kho trạng thái chung** ở `packages/state`: hồ sơ, tùy chỉnh, thẻ ôn, tiến độ.',
        '**Kênh sự kiện** `EventBus`: `content:updated` khi có bài mới, `cutit:thinking` khi AI đang nghĩ, `honorific:pair-selected` khi chọn cặp xưng hô, `agent.ui.action` khi người học trả lời trên thẻ AI.')
    b.doan('Mỗi màn được bọc bởi `apps/host-shell/src/components/ScreenErrorBoundary.tsx`. Một màn hỏng thì chỉ màn đó hiện nút Thử lại và Báo lỗi, phần còn lại vẫn chạy. '
           'Hạn chế: dữ liệu đi trong `EventBus` chưa có kiểu chặt.')

    b.h2('5.5 Giao diện cho AI agent: AI chọn, ứng dụng dựng')
    b.doan('AI không gửi HTML và không quyết định giao diện trông ra sao. AI chỉ nói muốn hiện loại thẻ nào và chữ gì trên đó. Ứng dụng tra bảng loại thẻ và tự dựng. '
           'Có hai nhóm: năm thẻ **dẫn đường** mở một màn luyện tập, và hai thẻ **bấm được** để trả lời ngay trong cuộc trò chuyện.')
    b.hinh(ANH / 'so-do-the-ai.png', 'Hình 3. Đường đi của một thẻ AI, từ câu hỏi đến lúc người học bấm.',
           'Ba bước: Gateway hỏi AI, Gateway kiểm kết quả, app làm sạch và dựng thẻ, rồi người học mở màn hoặc trả lời trên thẻ')
    b.bang(['Loại thẻ', 'Khi nào hữu ích', 'Bấm vào'], [
        ['`quick_replies`', 'Gợi ý 2 đến 3 câu để người học nói tiếp', 'Gửi câu đó cho AI'],
        ['`quiz_choice`', 'Hỏi nhanh một câu 2 đến 4 lựa chọn', 'Hiện đúng hay sai, rồi AI nói tiếp'],
        ['`honorific_card`', 'Người học chưa chắc cách xưng hô', 'Mở `/xung-ho`'],
        ['`culture_pill`', 'Câu chuyện chạm tới phong tục', 'Mở `/van-hoa`'],
        ['`pitch_visualizer`', 'Cần luyện thanh điệu', 'Mở `/phat-am`'],
        ['`adaptive_drill`', 'Cần làm thêm bài tập', 'Mở `/luyen-tap`'],
        ['`dialect_switch`', 'Từ khác nhau giữa ba miền', 'Mở `/phuong-ngu`'],
    ], [28, 44, 28])
    b.ma("""// packages/contracts/src/api/chat.ts: hợp đồng của thẻ (rút gọn)
export const InteractiveBlockType = z.enum(['quick_replies', 'quiz_choice']);

const InteractiveBlockSchema = z.discriminatedUnion('type', [
  z.object({ ...blockFields, type: z.literal('quick_replies'), payload: QuickRepliesPayloadSchema }),
  z.object({ ...blockFields, type: z.literal('quiz_choice'), payload: QuizChoicePayloadSchema })
]);
export const AgentUIBlockSchema = z.union([LegacyAgentUIBlockSchema, InteractiveBlockSchema]);

// apps/mfe-conversation/src/chat/InteractiveBlockView.tsx: người học bấm trả lời (rút gọn)
const answer = (text: string, uiAction: UiAction) => {
  if (sent.current) return;    // mỗi thẻ chỉ trả lời một lần
  sent.current = true;
  EventBus.getInstance().emit('agent.ui.action', { /* ... */ });
  chat.send(text, { uiAction });
};""")
    b.doan('Câu trả lời trên thẻ quay về AI như một lượt trò chuyện mới, kèm trường `uiAction` cho biết người học vừa chọn gì. '
           'Gateway đưa phần này vào ngữ cảnh dưới dạng dữ liệu, không phải mệnh lệnh (`apps/gateway/src/services/chat/interactiveBlocks.ts`). '
           'Bản app cũ chưa hiểu hai loại thẻ này thì Gateway không gửi, nhờ app khai báo `supportedBlocks`.')
    b.hinh(ANH / 'anh/the-ai.png', 'Hình 4. Hai thẻ dưới câu trả lời. Ảnh chụp ngày 23/12 với gia sư giả lập, nên có nhãn "Trả lời mẫu". Bản hiện tại không còn trả lời mẫu.',
           'Màn trò chuyện có thẻ Xưng hô cho đúng và thẻ Văn hóa chào hỏi', 5.6)
    b.hinh(ANH / 'anh/the-bam-duoc.png', 'Hình 5. Hai thẻ bấm được: câu gợi ý để gửi, và câu trắc nghiệm trước khi chọn, khi trả lời đúng, khi trả lời sai.',
           'Bốn trạng thái của thẻ gợi ý trả lời và thẻ trắc nghiệm', 13)
    b.h2('5.6 Vì sao thẻ AI an toàn')
    b.bang(['Lớp', 'Việc làm'], [
        ['Gateway', 'Zod chỉ nhận 7 loại thẻ, tiêu đề tối đa 80 ký tự, ghi chú tối đa 300 ký tự. Mỗi lượt gửi tối đa 2 thẻ dẫn đường và 1 thẻ bấm được, không gửi thẻ khi nhập vai'],
        ['App', '`sanitizeAgentBlocks` bỏ khóa nguy hiểm như `innerHTML` và `onclick`, chỉ cho URL http hoặc https, giới hạn độ sâu và độ dài, tối đa 4 thẻ'],
        ['Khi dựng', 'Thẻ chỉ có chữ và nút của ứng dụng. Đường dẫn cố định trong mã, không lấy từ AI. Vì vậy AI bị lừa cũng không dẫn người học ra trang lạ'],
        ['Khi hỏng', 'Thẻ sai mẫu bị bỏ, câu trả lời vẫn hiện'],
    ], [16, 84])
    b.h2('5.7 Trải nghiệm quanh AI')
    b.y('**Biết AI đang làm gì:** Cu Tít hiện trạng thái đang nghĩ, chữ hiện dần, có thể hủy lượt.',
        '**Biết giới hạn:** app hiện số lượt còn lại hôm nay. Hết lượt và AI bận là hai thông báo khác nhau.',
        '**Không giả làm AI thật:** AI chưa cấu hình hoặc đang lỗi thì app báo bận và không trừ lượt, không trả lời mẫu thay. Lời giải thích soạn sẵn và lượt nói chưa chấm được đều có nhãn.',
        '**Sửa được lỗi:** tin gửi hỏng vẫn còn, có nút gửi lại. Câu sửa lỗi gắn vào đúng tin của người học.',
        '**Người học chủ động:** chọn mức sửa lỗi, nhân vật, phương ngữ và ngôn ngữ giải thích. App hỏi đồng ý trước khi gửi nội dung cho AI.')
    b.h3('So với chuẩn mở A2UI')
    b.doan('Google công bố [A2UI 1.0](https://developers.googleblog.com/en/a2ui-1-0-generative-ui) ngày 11/11/2026 cho cùng bài toán: agent mô tả thứ cần hiện, mỗi ứng dụng tự vẽ bằng thành phần của mình. '
           'Ứng dụng không cài A2UI, nhưng đi cùng hướng.')
    b.bang(['', 'Ứng dụng này', 'A2UI 1.0'], [
        ['Ai vẽ giao diện', 'App, theo bảng 7 loại thẻ', 'App, theo thành phần đã đăng ký'],
        ['AI được sắp xếp gì', 'Chọn loại thẻ và chữ', 'Đặt và cấu hình nhiều thành phần'],
        ['Người dùng tác động ngược lại', 'Trả lời trên thẻ, câu trả lời quay về AI. Hoặc mở màn luyện tập', 'Có gọi hàm hai chiều'],
        ['Phù hợp khi', 'Một ứng dụng, ít loại thẻ, cần kiểm chặt', 'Nhiều ứng dụng và nhiều agent dùng chung'],
    ], [26, 37, 37])

    b.h2('5.8 MVVM bên trong một phần giao diện')
    b.doan('Micro frontend chia ứng dụng theo chức năng. MVVM chia mã bên trong một chức năng theo vai trò. Hai cách không thay thế nhau.')
    b.bang(['Vai trò', 'Trong mã', 'Ví dụ ở màn trò chuyện'], [
        ['**View**: vẽ và nhận thao tác', 'Thành phần màn hình', '`apps/mfe-conversation/src/chat/ChatScreen.tsx`'],
        ['**ViewModel**: trạng thái và hành động của màn', 'Hook `useXxx`', '`apps/mfe-conversation/src/chat/useChatSession.ts`'],
        ['**Model**: dữ liệu và cách lấy dữ liệu', 'Kho trạng thái, client API', '`packages/state`, `packages/api-client`'],
    ], [32, 26, 42])
    b.doan('Hook `useChatSession` trả ra `messages`, `busy`, `error`, `send`, `resend`, `cancel`. Màn hình chỉ vẽ các giá trị này, không biết SSE hay hạn mức hoạt động ra sao. '
           'React tự vẽ lại khi trạng thái đổi, đóng vai trò liên kết dữ liệu trong MVVM.')
    b.bang(['Mẫu', 'Ai cập nhật giao diện', 'Có hợp với React không'], [
        ['MVC', 'Controller nhận thao tác, View đọc Model', 'Không tự nhiên, vì React gom sự kiện và giao diện trong một thành phần'],
        ['MVP', 'Presenter ra lệnh cho View từng bước', 'Không hợp, vì React vẽ theo trạng thái chứ không nhận lệnh'],
        ['MVVM', 'View tự cập nhật theo trạng thái của ViewModel', '**Hợp.** Hook là ViewModel'],
    ], [12, 42, 46])
    b.doan('Chưa phải màn nào cũng tách gọn như vậy. Ví dụ `apps/mfe-social/src/call/CallScreen.tsx` vẫn giữ nhiều trạng thái ngay trong màn hình.')


def m6(b):
    b.h1(MUC[5])
    b.h2('6.1 Đường đi của một yêu cầu')
    b.buoc('Kiểm nguồn gọi (CORS) và giới hạn tần suất, mặc định 60 yêu cầu mỗi phút.',
           'Xác thực JWT, kiểm tài khoản còn hoạt động.',
           'Kiểm dữ liệu vào bằng Zod. Sai thì trả lỗi 400.',
           'Với yêu cầu AI, giữ trước hạn mức của người dùng và của toàn ứng dụng.',
           'Chạy nghiệp vụ, gọi nhà cung cấp nếu cần. AI lỗi thì hoàn hạn mức.',
           'Phần lớn phản hồi được kiểm bằng Zod trước khi gửi.')
    b.doan('Bước xác thực và hạn mức nằm ở `apps/gateway/src/pipeline/RequestPipeline.ts`, bước kiểm dữ liệu ở `apps/gateway/src/lib/validate.ts`.')
    b.h2('6.2 Clean Architecture bản gọn')
    b.doan('Ý chính của Clean Architecture là mã nghiệp vụ không phụ thuộc vào chi tiết bên ngoài. Gateway áp dụng ý này ở những chỗ hay thay đổi, không dựng đủ bốn vòng cho mọi chức năng.')
    b.bang(['Lớp', 'Ở đâu', 'Ví dụ'], [
        ['Quy tắc thuần, không gọi mạng hay cơ sở dữ liệu', '`apps/gateway/src/services/assessment`, `packages/shared`', 'Chấm phát âm, tính ngày ôn'],
        ['Nghiệp vụ', '`apps/gateway/src/services`', 'Gia sư, bạn bè, đồng bộ'],
        ['Cổng vào', '`apps/gateway/src/routes`', 'Nhận yêu cầu, kiểm dữ liệu, trả kết quả'],
        ['Chi tiết bên ngoài, đứng sau interface', '`apps/gateway/src/providers`, `apps/gateway/src/services/blob`, `apps/gateway/src/services/turn`', 'AI, kho tệp, máy chủ TURN'],
    ], [32, 42, 26])
    b.ma("""// apps/gateway/src/providers/stt.ts: nghiệp vụ chỉ biết interface này
export interface SttProvider {
  readonly name: string;
  transcribe(audio: SttAudio): Promise<SttResult>;
}""")
    b.doan('Nhờ vậy, đổi thứ tự nhà cung cấp nghe chỉ cần sửa biến `STT_CHAIN`, và bài kiểm thử có thể đưa vào một nhà cung cấp giả.')
    b.ghi_chu('Chỗ chưa sạch:', '15 tệp route vẫn truy vấn cơ sở dữ liệu trực tiếp thay vì qua lớp nghiệp vụ, và bảy mô-đun (tài khoản, nhắn tin, bạn bè, cuộc gọi, học tập, nội dung, quản trị) còn phụ thuộc vòng lẫn nhau. Hai việc này xếp sau ngày 20/01/2027.')
    b.h2('6.3 Modular monolith, và vì sao không tách microservices')
    b.doan('Gateway là **một** chương trình, phát hành một lần, dùng một cơ sở dữ liệu, nhưng mã chia thành các mô-đun theo chức năng trong `apps/gateway/src/services`. Tên đúng của kiểu này là modular monolith.')
    b.bang(['Điều kiện thực tế', 'Nếu tách microservices'], [
        ['Nhóm nhỏ, một người vận hành', 'Nhiều dịch vụ phải phát hành, theo dõi và sửa lỗi riêng'],
        ['Một máy ảo nhỏ', 'Mỗi dịch vụ tốn thêm bộ nhớ và kết nối'],
        ['Xóa tài khoản xóa cả dữ liệu học và nhắn tin trong một giao dịch', 'Phải điều phối xóa qua nhiều cơ sở dữ liệu, dễ sót'],
        ['Kết nối nhắn tin và gọi giữ trong bộ nhớ một tiến trình', 'Phải thêm hệ thống truyền tin giữa các dịch vụ'],
        ['Chưa có phần nào cần tăng tải riêng', 'Lợi ích chính của việc tách chưa dùng tới'],
    ], [45, 55])
    b.doan('Đường mở rộng vẫn để ngỏ. Interface `RealtimeBus` cho phép thay bộ nhớ bằng kênh dùng chung khi cần chạy nhiều bản. '
           'Phần nên tách đầu tiên là việc nền nặng như nhập nội dung và tạo âm thanh. Martin Fowler cũng khuyên [bắt đầu bằng monolith](https://martinfowler.com/bliki/MonolithFirst.html).')
    b.ghi_chu('Dễ nhầm khi bảo vệ:', 'micro frontend chia giao diện, microservices chia máy chủ. Đề tài yêu cầu cái thứ nhất. Có cái này không bắt buộc phải có cái kia.')
    b.h2('6.4 Mô hình SaaS')
    b.doan('Mỗi tài khoản học là một thuê bao. Mọi người dùng chung một ứng dụng và một cơ sở dữ liệu, dữ liệu tách theo `user_id`. Ứng dụng chưa có lớp tổ chức hay trường học vì chưa phục vụ khách hàng loại đó.')
    b.h2('6.5 Các nhóm API')
    b.bang(['Nhóm', 'Địa chỉ tiêu biểu', 'Ghi chú'], [
        ['Trò chuyện AI', '`/v1/chat/turn`, `/v1/chat/summarize`', 'SSE hoặc JSON'],
        ['Giọng nói', '`/v1/speech/transcribe`, `/v1/speech/assess`, `/v1/speech/synthesize`, `/v1/speech/voices`', 'Tổng hợp giọng ở máy chủ đang tắt'],
        ['Hình ảnh, văn hóa', '`/v1/vision/label`, `/v1/culture/ask`', 'Hỏi văn hóa chỉ trả lời dựa trên thẻ tìm được'],
        ['Luyện tập', '`/v1/practice/explain`, `/v1/sentence/check`, `/v1/placement/next`', ''],
        ['Tiến độ', '`/v1/sync`, `/v1/srs/due`, `/v1/analytics/summary`, `/v1/preferences`', 'App lưu trên máy trước, đồng bộ sau'],
        ['Tài khoản', '`/v1/auth/guest`, `/v1/me`, `/v1/me/restore`, `/v1/quota`', 'Khách dùng ngay, đăng ký sau'],
        ['Bạn bè', 'Các route trong `apps/gateway/src/routes/friends.ts`, `apps/gateway/src/routes/chatSocial.ts`, `apps/gateway/src/routes/calls.ts`', 'Tin mới và báo gọi đi qua WebSocket `/ws`'],
        ['Quản trị', 'Các route trong `apps/gateway/src/routes/admin`', 'Mật khẩu và mã TOTP'],
    ], [18, 54, 28])
    b.doan('Lỗi trả về dạng `{ error, message }`. Hai mã quan trọng cho giao diện AI là `quota_exceeded` (429, hết lượt) và `llm_busy` (503, AI bận, không trừ lượt).')
    b.h2('6.6 Vận hành')
    b.y('Ba trang web nằm ở Cloudflare Pages. Gateway bản thử nghiệm chạy một bản trên máy ảo nhỏ, đứng sau Cloudflare Tunnel. Dữ liệu ở Neon.',
        'Gộp vào main và CI xanh thì `.github/workflows/phat-hanh.yml` tự đăng web và APK. Gateway cập nhật bằng tay.',
        '`/healthz` cho biết chương trình còn chạy, `/healthz/db` kiểm cả cơ sở dữ liệu. `.github/workflows/canh-sap.yml` gọi định kỳ và báo qua email khi hỏng.',
        'Lỗi của máy chủ, web và APK gửi về Sentry sau khi lọc dữ liệu cá nhân. Cách đặt ở `docs/van-hanh/THEO-DOI-LOI-HAN-MUC.md`.')


def m7(b):
    b.h1(MUC[6], trang_moi=False)
    b.doan('Ứng dụng không gắn với một hãng. Mỗi năng lực có một chuỗi nguồn, thử từ trái sang phải.')
    b.bang(['Năng lực', 'Biến cấu hình', 'Nguồn có sẵn trong mã', 'Khi không có khóa'], [
        ['Trả lời', '`LLM_CHAIN`', 'Gemini, Groq, OpenRouter, Cloudflare, Nous, hoặc API kiểu OpenAI bất kỳ', 'Báo bận, không trừ lượt'],
        ['Nhìn ảnh', '`VISION_CHAIN`', 'Gemini, Groq, OpenRouter', 'Báo lỗi, không tạo nhãn giả'],
        ['Nghe', '`STT_CHAIN`, `STT_CHAIN_CONSENT4`', '`gemini-transcribe-1`, Gemini, Whisper qua Groq', 'Chép lời: báo bận. Chấm nói: không chấm, có nhãn'],
        ['Đọc', '`TTS_PROVIDER`', 'Mặc định tắt. App dùng giọng của thiết bị và âm thanh dựng sẵn ba miền', 'Như mặc định'],
    ], [14, 24, 40, 22])
    b.h2('7.1 Khi một nguồn lỗi')
    b.y('Hết lượt, lỗi máy chủ, quá giờ hoặc JSON sai mẫu: chuyển nguồn kế.',
        'Nguồn báo hết lượt thì tạm nghỉ, mặc định 3 phút, rồi được thử lại.',
        'Cả chuỗi có tối đa 9 giây. Hết chuỗi thì báo AI bận và hoàn lượt.',
        'Nội dung bị bộ lọc an toàn từ chối thì không thử nguồn khác và không hoàn lượt.')
    b.doan('Chi tiết cấu hình ở `docs/van-hanh/AI-CHUOI-DU-PHONG.md`, mã ở `apps/gateway/src/providers/chain.ts`.')
    b.h2('7.2 Đo nhà cung cấp nghe')
    b.doan('Phép đo ngày 23/12/2026 dùng câu do máy đọc, **không phải giọng người học thật**: `gemini-transcribe-1` qua đường gọi thật chép đúng 20 trên 20 câu và không bịa chữ ở 3 đoạn im lặng. '
           'Kết quả này chưa nói lên chất lượng với giọng người nước ngoài.')


def m8(b):
    b.h1(MUC[7], trang_moi=False)
    b.doan('Danh mục đóng: chỉ tám thuật toán này được tự viết.')
    b.bang(['Mã', 'Việc', 'Cách làm', 'Tệp'], [
        ['A1', 'Lấy cao độ giọng nói', 'YIN, có thêm McLeod để đổi. Đổi Hz sang nửa cung so với trung vị giọng của chính người nói', '`packages/audio-dsp/src/pitch/yin.ts`'],
        ['A2', 'So hai đường cao độ', '60% DTW, 40% tương quan Pearson. Thanh ngang xử lý riêng', '`packages/audio-dsp/src/pitch/dtw.ts`'],
        ['A3', 'Chấm một câu nói', 'So từng âm tiết với bản chép lời, thêm A2 khi tách được đúng số âm tiết', '`apps/gateway/src/services/assessment/assess.ts`'],
        ['A4', 'Tính ngày ôn', 'SM-2', '`packages/shared/src/srs/sm2.ts`'],
        ['A5', 'Xếp lớp', 'Mô hình Rasch, 8 đến 12 câu, ra cấp 1 đến 6', '`apps/gateway/src/services/placement/adaptivePlacement.ts`'],
        ['A6', 'Chọn cặp xưng hô', 'Luật theo tuổi, giới, quan hệ, độ trang trọng, trên 20 cặp mẫu', '`packages/content/src/honorifics/HonorificInterpreter.ts`'],
        ['A7', 'Đổi từ theo miền', 'Bảng 30 mục Bắc, Trung, Nam', '`packages/content/src/dialects/dialectMap.ts`'],
        ['A8', 'Kiểm trật tự câu', 'So với đáp án và luật vị trí từ, trên 60 câu', '`packages/contracts/src/a8/sentenceOrder.ts`'],
    ], [6, 18, 40, 36])
    b.h2('8.1 Luyện thanh điệu chạy ra sao')
    b.buoc('Thu âm bằng AudioWorklet, đưa về 16 kHz.',
           'Web Worker tính cao độ (A1), nên giao diện không bị đứng.',
           'Bỏ đoạn lặng, lọc trung vị ba điểm, nối khoảng ngắt ngắn trong âm tiết.',
           'So với sáu đường mẫu (A2), hiện hai đường chồng nhau, điểm và thanh giống nhất.')
    b.ghi_chu('Giới hạn:', 'sáu đường mẫu trong `packages/content/src/data/tones.json` là dạng gần đúng dựng theo mô tả ngữ âm giọng Bắc, chưa đo từ người bản ngữ. '
              'Thanh ngã và thanh nặng còn phụ thuộc vào sự thắt thanh quản mà cao độ không thể hiện hết. Vì vậy điểm số chỉ nên xem là gợi ý.')


def m9(b):
    b.h1(MUC[8], trang_moi=False)
    b.h2('9.1 Mười hai màn của đề bài')
    b.bang(['', 'Màn', 'Đường dẫn', 'Hiện có'], [
        ['M1', 'Trò chuyện', '`/hoi-thoai`', 'Chữ, giọng nói, ảnh. Lịch sử nhiều cuộc, sửa lỗi, thẻ AI, gọi thoại ở `/goi-thoai`'],
        ['M2', 'Phát âm', '`/phat-am`', 'Ghi âm, so đường cao độ sáu thanh. Phòng tập ở `/phong-thanh`'],
        ['M3', 'Cách xưng hô', '`/xung-ho`', 'Chọn quan hệ, tuổi, bối cảnh. Bảng 20 cặp'],
        ['M4', 'Camera từ vựng', '`/hoi-thoai`', 'Chụp ảnh, AI gọi tên đồ vật. Mở từ màn trò chuyện, không phủ nhãn liên tục'],
        ['M5', 'Thẻ luyện tập', '`/luyen-tap`', 'Trắc nghiệm, điền từ, nghe, ghép cặp, đọc lại. Sinh từ kho nội dung ngay trên máy'],
        ['M6', 'Phương ngữ', '`/phuong-ngu`', '30 mục đối chiếu ba miền'],
        ['M7', 'Nhập vai', '`/nhap-vai`', '7 tình huống, có nhiệm vụ và tổng kết'],
        ['M8', 'Ghép câu', '`/ghep-cau`', 'Chạm từ để ghép, giải thích lỗi, hoàn tác. 60 câu'],
        ['M9', 'Tiến độ và ôn tập', '`/tien-do`', 'Chuỗi ngày, độ chính xác, thẻ đến hạn'],
        ['M10', 'Cẩm nang văn hóa', '`/van-hoa`', '20 thẻ, hỏi đáp dựa trên thẻ'],
        ['M11', 'Làm quen và xếp lớp', '`/bat-dau`', 'Hỏi mục tiêu, kiểm tra 8 đến 12 câu'],
        ['M12', 'Tùy chỉnh', '`/cai-dat`', 'Giọng, tốc độ, phương ngữ, mức sửa lỗi, nhân vật'],
    ], [7, 21, 18, 54])
    b.h2('9.2 Phần làm thêm')
    b.y('**Lộ trình bài học** (`/`): 10 chương. Bảy chương nhập môn dạy nguyên âm, dấu thanh, phụ âm và bốn nhóm vần. Ba chương giao tiếp là Chào hỏi và xưng hô, Số đếm và mua bán, Gọi món và hỏi đường.',
        '**Bạn bè** (`/ban-be`): kết bạn, nhắn tin, nhóm, gọi thoại, gọi video, thử thách 1-1 và sự kiện nhóm.',
        '**Trang quản trị** (`apps/admin`): soạn bài, phát hành nội dung, xử lý góp ý và báo cáo.',
        '**Trang giới thiệu** (`apps/landing`): giới thiệu và tải APK.')


def m10(b):
    b.h1(MUC[9], trang_moi=False)
    b.doan('Lược đồ ở `packages/contracts/src/db/schema.ts` có 70 bảng. Thay đổi cấu trúc đi qua 33 tệp đánh số trong `apps/gateway/drizzle`. Bảng dưới gom theo nhóm.')
    b.bang(['Nhóm', 'Bảng tiêu biểu', 'Giữ gì'], [
        ['Tài khoản', '`users`, `preferences`, `refresh_tokens`, `consents`', 'Hồ sơ học, tùy chỉnh, phiên đăng nhập, sự đồng ý'],
        ['Học tập', '`attempts`, `srs_cards`, `lesson_progress`, `xp_events`, `placement_sessions`', 'Lượt làm bài, thẻ ôn, tiến độ'],
        ['Hạn mức AI', '`ai_usage`, `ai_global_usage`', 'Mức dùng trong ngày của từng người và của cả ứng dụng'],
        ['Đồng bộ', '`sync_events`', 'Chống ghi trùng khi app gửi lại'],
    ], [16, 48, 36])
    b.doan('Ngoài ra có các nhóm bảng cho bạn bè, nhắn tin, cuộc gọi, góp ý, quản trị và soạn nội dung.')
    b.ma("""// packages/contracts/src/db/schema.ts (rút gọn)
export const srsCards = pgTable('srs_cards', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: userRef(),
  itemRef: text('item_ref').notNull(),
  ease: integer('ease').notNull().default(250), // 250 = 2.50
  intervalDays: integer('interval_days').notNull().default(0),
  dueAt: ts('due_at').notNull(),
  // ...
}, (t) => [uniqueIndex('srs_cards_user_item_uq').on(t.userId, t.itemRef)]);""")
    b.y('**Lưu trên máy trước.** App ghi vào máy rồi gửi lô sự kiện tới `/v1/sync`. Mỗi sự kiện có mã riêng nên gửi lại không bị tính hai lần.',
        '**Lịch sử trò chuyện với AI nằm trên máy người học** (IndexedDB), không lưu ở máy chủ. Hai bảng `sessions` và `messages` có từ đầu dự án nhưng chưa dùng cho việc này.',
        '**Nội dung bài học** là tệp JSON trong `packages/content`, và có thể phát hành bản mới từ trang quản trị.')


def m11(b):
    b.h1(MUC[10], trang_moi=False)
    b.h2('11.1 Bảo mật')
    b.y('Khóa của nhà cung cấp chỉ ở máy chủ. Môi trường thật bắt buộc có `JWT_SECRET`.',
        'Mật khẩu băm bằng Argon2. Mã làm mới phiên được xoay vòng.',
        'Trang quản trị tách riêng, cần mật khẩu và mã TOTP, có nhật ký thao tác.',
        'CORS chỉ nhận danh sách nguồn đã khai báo, không nhận dấu sao.',
        'Tệp gửi lên bị giới hạn kích thước, ảnh được kiểm đúng định dạng.',
        'Web app và trang quản trị có chính sách nội dung (CSP): trình duyệt chỉ chạy mã của chính ứng dụng (`apps/host-shell/scripts/csp.mjs`).')
    b.h2('11.2 Quyền riêng tư')
    b.y('App hỏi đồng ý trước khi ghi âm và trước khi gửi nội dung cho AI. Khi đổi nhà cung cấp nghe, app hỏi lại.',
        'Gateway không lưu bản ghi âm luyện nói. Âm thanh được gửi cho nhà cung cấp AI để chép lời.',
        'Gói AI miễn phí có thể dùng nội dung để cải thiện sản phẩm của họ. Màn xin đồng ý ghi rõ điều này.',
        'Người học xóa được tài khoản: chờ 30 ngày để đổi ý, hoặc xóa ngay.',
        'Người học tải được dữ liệu của chính mình (`apps/gateway/src/routes/meExport.ts`).')
    b.h2('11.3 Kiểm soát chi phí AI')
    b.bang(['Mức dùng mỗi ngày (mặc định)', 'Một người', 'Cả ứng dụng'], [
        ['Lượt trò chuyện', '60, khách được một nửa', '2.000'],
        ['Token AI', '100.000', '4.000.000'],
        ['Giây nghe', '600', '28.800'],
        ['Ảnh', '200', '500'],
        ['Ký tự đọc', '15.000', 'Không đặt trần chung'],
    ], [40, 30, 30])
    b.doan('Ngày tính theo giờ Việt Nam. Trần chung giúp một nhóm nhỏ không dùng hết phần của mọi người.')


def m12(b):
    b.h1(MUC[11], trang_moi=False)
    b.doan('Cột "Kiểm thế nào" cho biết mục tiêu có được máy kiểm hay không. Mục nào chưa đo thì ghi chưa đo.')
    b.bang(['Hạng mục', 'Mục tiêu', 'Kiểm thế nào'], [
        ['JavaScript tải đầu', 'Tối đa 73,4 kB sau nén', 'CI chặn khi vượt, `apps/host-shell/.size-limit.cjs`'],
        ['CSS tải đầu', 'Tối đa 12,2 kB sau nén', 'CI chặn khi vượt'],
        ['Hiện nội dung chính', 'Tối đa 2,5 giây trên cấu hình di động', 'Lighthouse trong CI, chỉ báo, không chặn'],
        ['Phản hồi khi chạm', 'Dưới 300 ms khi CPU chậm 4 lần', 'Playwright trong CI, chỉ báo, không chặn'],
        ['Trợ năng', 'WCAG 2.2 mức AA', 'axe-core quét các màn chính, `apps/host-shell/e2e/a11y.spec.ts`'],
        ['Cỡ màn', 'Pixel 7 và màn rộng 320 px', 'Playwright chạy cả hai cấu hình'],
        ['Tiếng Việt', 'Chuẩn hóa Unicode NFC', 'Kiểm thử đơn vị'],
        ['Độ trễ gọi thoại', 'Mục tiêu ban đầu: âm đầu tiên trong 4 giây', '**Chưa đo với người học thật**'],
        ['Số người dùng cùng lúc', 'Chưa đặt', 'Đo trên máy phát triển ngày 24/12: 400 người, 95% yêu cầu dưới 538 ms, không lỗi. **Chưa đo trên máy chủ thật**'],
        ['Safari trên iPhone', 'Chạy được các màn chính', '**Chưa thử**'],
    ], [26, 34, 40])
    b.h2('12.1 Quy tắc giao diện')
    b.doan('Mỗi màn có một nút chính, vùng chạm tối thiểu 44 px, chữ thân từ 15 px, đủ bốn trạng thái đang tải, rỗng, lỗi và mất mạng. '
           'Đây là quy tắc thiết kế ở `docs/thiet-ke/NGUYEN-TAC-UI-UX.md` và `docs/thiet-ke/QUY-TAC-MOBILE.md`, một phần do người rà chứ không phải máy kiểm.')


def m13(b):
    b.h1(MUC[12], trang_moi=False)
    b.h2('13.1 AI agent hỗ trợ lập trình')
    b.y('`AGENTS.md` ở gốc kho mã cho agent biết cấu trúc, bảy nguyên tắc, tám thuật toán và các lệnh kiểm.',
        'Ranh giới micro frontend giúp giao mỗi agent một phần mà ít đụng nhau.',
        'Agent viết mã và kiểm thử. Người quyết định sản phẩm và duyệt thay đổi nhìn thấy được.',
        'Mỗi việc ghi một tệp trong `docs/nhat-ky/viec`: làm gì, đã kiểm gì, chưa kiểm gì.')
    b.h2('13.2 Kiểm tự động')
    b.doan('Quy trình ở `.github/workflows/ci.yml` chạy cho mỗi pull request:')
    b.y('Build toàn bộ và kiểm kiểu dữ liệu.',
        'Kiểm thử đơn vị, ranh giới micro frontend, dung lượng tải.',
        'Kiểm cả luồng trên hai cỡ điện thoại, trang giới thiệu và trang quản trị.',
        'Kiểm Gateway trên PostgreSQL thật.',
        'Dựng thử APK và kiểm quyền của APK.')


def m14(b):
    b.h1(MUC[13], trang_moi=False)
    b.h2('14.1 Phân vai ban đầu')
    b.doan('Bảng dưới là phân công lúc khởi động. Nhóm hiện có 4 người nên một số phần đã chuyển tay.')
    b.bang(['Vai', 'Phụ trách', 'Màn'], [
        ['M1', 'Gateway, nhà cung cấp AI, triển khai', 'Phần máy chủ của M1, M4, M7, M12'],
        ['M2', 'Nội dung, thuật toán học, mfe-knowledge', 'M3, M10 và phần máy chủ của M5, M8, M9, M11'],
        ['M3', 'Khung, thành phần dùng chung, mfe-conversation', 'M1, M7'],
        ['M4', 'mfe-practice, mfe-learner', 'M5, M8, M9, M11, M12'],
        ['M5', 'Âm thanh, mfe-speech-lab, mfe-vision', 'M2, M4, M6'],
    ], [10, 50, 40])
    b.doan('Hai phần thêm sau, mfe-path và mfe-social, không có trong phân công ban đầu.')
    b.h2('14.2 Tiến độ')
    b.bang(['Giai đoạn', 'Nội dung'], [
        ['Đã xong', '12 màn, lộ trình 10 chương, trả lời ngay trên thẻ AI, bạn bè và gọi, trang quản trị, APK tự cập nhật, báo lỗi tự động, kiểm tình trạng máy chủ, bản thử nghiệm trên mạng'],
        ['Đến 31/12/2026', 'Hoàn thiện các phần đang dở, chuẩn bị trình bày'],
        ['01/01 đến 12/01/2027', 'App React Native, đo tải trên máy chủ thật, luật ranh giới cho Gateway'],
        ['13/01 đến 20/01/2027', 'Chỉ sửa lỗi'],
        ['Sau 20/01/2027', 'Dọn truy vấn và phụ thuộc vòng ở Gateway'],
    ], [28, 72])
    b.doan('Kế hoạch chi tiết và trạng thái từng việc ở `docs/superpowers/plans/2026-12-23-saas-den-20-01.md`.')


def m15(b):
    b.h1(MUC[14], trang_moi=False)
    b.h2('15.1 Quyết định kiến trúc')
    b.bang(['Quyết định', 'Lý do', 'Cái giá', 'Đổi khi'], [
        ['Một mã nguồn web, đóng gói bằng Capacitor', 'Nhóm nhỏ, đề bài không muốn nhiều nền tảng', 'Tính năng gốc phải viết cầu nối', 'Cần tính năng gốc nặng'],
        ['Micro frontend ráp lúc build', 'Chạy khi mất mạng, một bản React', 'Không phát hành riêng từng phần', 'Nhiều nhóm cần phát hành khác nhịp'],
        ['Thẻ AI theo bảng đóng', 'An toàn, dễ kiểm', 'Thêm loại thẻ phải sửa mã', 'Cần nhiều agent hoặc nhiều app: xét A2UI'],
        ['Chờ JSON trọn vẹn rồi mới hiện', 'Kiểm được trước khi người học thấy', 'Chữ đầu tiên đến muộn hơn', 'AI truyền từng phần mà vẫn kiểm được'],
        ['Hook làm ViewModel', 'Hợp với React, không thêm thư viện', 'Màn cũ cần tách dần', ''],
        ['Modular monolith', 'Một người vận hành, một giao dịch xóa dữ liệu', 'Không tăng tải riêng từng phần', 'Một phần cần tải khác hẳn'],
        ['Tính cao độ trên máy người học', 'Phản hồi nhanh, đỡ gửi âm thanh', 'Phụ thuộc máy yếu hay mạnh', 'Máy yếu chạy quá chậm'],
        ['Chuỗi nhà cung cấp AI', 'Gói miễn phí hay hết lượt', 'Chất lượng giữa các nguồn không đều', ''],
    ], [26, 28, 25, 21])
    b.h2('15.2 Rủi ro')
    b.bang(['Rủi ro', 'Mức', 'Đang giảm bằng'], [
        ['Nghe kém với giọng người nước ngoài', 'Cao', 'Có thể gõ thay nói, hiện bản chép lời. Cần đo với người thật'],
        ['Hết lượt AI miễn phí', 'Cao', 'Chuỗi dự phòng, trần theo người và theo ứng dụng'],
        ['Máy chủ chỉ có một bản', 'Trung bình', 'App vẫn học được phần lưu trên máy. Có kịch bản sao lưu và cảnh báo khi sập'],
        ['Cơ sở dữ liệu hết hạn mức tháng', 'Trung bình', 'Việc nền ngủ khi rảnh, có cảnh báo hạn mức'],
        ['Nội dung tiếng Việt sai', 'Trung bình', 'Cờ `reviewed` trong kho nội dung, duyệt trước khi phát hành'],
        ['Các phần giao diện dính nhau dần', 'Thấp', 'Luật ranh giới trong CI'],
    ], [36, 14, 50])


def m16(b):
    b.h1(MUC[15])
    b.doan('Phần này gom những điểm người đọc nên biết trước khi đánh giá.')
    b.bang(['Chủ đề', 'Tình trạng', 'Hướng xử lý'], [
        ['App React Native', 'Đang viết lại ở pull request #413, chưa có trên main', 'Xong thì thay bản Capacitor'],
        ['Phát hành riêng từng phần giao diện', 'Không có', 'Chấp nhận, xem Mục 5.2'],
        ['Phản hồi AI hiện từng chữ', 'Phát lại sau khi có đủ câu', 'Chưa có kế hoạch đổi'],
        ['API còn trả dữ liệu mẫu', '`/v1/practice/generate`, `/v1/practice/grade`, `/v1/pitch/reference/:id`. App không dùng ba địa chỉ này', 'Bản dùng dữ liệu thật ở pull request #529, chờ gộp'],
        ['Kiểu dữ liệu của thẻ và sự kiện', 'Hai thẻ bấm được đã có kiểu chặt. Năm thẻ dẫn đường và `EventBus` còn lỏng', 'Siết dần'],
        ['Route truy vấn thẳng cơ sở dữ liệu', '15 tệp', 'Sau 20/01/2027'],
        ['Phụ thuộc vòng ở Gateway', '7 mô-đun', 'Sau 20/01/2027'],
        ['Đo tải trên máy chủ thật', 'Mới đo trên máy phát triển', 'Tháng 1/2027'],
        ['Đường cao độ mẫu', 'Dạng gần đúng, giọng Bắc', 'Cần người bản ngữ thu âm và duyệt'],
        ['Thử với người học nước ngoài', 'Chưa có số liệu', 'Cần tổ chức buổi thử'],
        ['iPhone', 'Chưa thử máy thật', 'Cần máy Mac và iPhone'],
    ], [32, 40, 28])


def phu_luc(b):
    b.h1(MUC[16])
    b.ma("""CuTit/
├── apps/
│   ├── host-shell/         Khung app, PWA, Android
│   ├── mfe-path/           Lộ trình, bài học, ôn tập
│   ├── mfe-conversation/   Trò chuyện, nhập vai, gọi Cu Tít
│   ├── mfe-practice/       Luyện tập, ghép câu
│   ├── mfe-learner/        Hồ sơ, tiến độ, cài đặt
│   ├── mfe-speech-lab/     Phát âm, phương ngữ
│   ├── mfe-vision/         Camera từ vựng
│   ├── mfe-knowledge/      Xưng hô, văn hóa
│   ├── mfe-social/         Bạn bè, nhắn tin, gọi
│   ├── gateway/            Máy chủ API
│   ├── admin/              Trang quản trị
│   └── landing/            Trang giới thiệu
├── packages/
│   ├── contracts/          Lược đồ Zod, lược đồ cơ sở dữ liệu, A8
│   ├── api-client/         Gọi Gateway có kiểu
│   ├── state/              Kho trạng thái, đồng bộ, đa ngôn ngữ
│   ├── ui/                 Thành phần chung, làm sạch thẻ AI
│   ├── exercises/          Các dạng bài tập
│   ├── content/            Nội dung bài học, A6, A7
│   ├── audio-dsp/          A1, A2, thu âm
│   ├── native/             Cầu nối thiết bị
│   ├── prompts/            Chỉ dẫn cho AI, có phiên bản
│   └── shared/             EventBus, A4
├── docs/                   Tài liệu
└── tools/                  Công cụ nội dung, âm thanh, báo cáo""")
    b.h1(MUC[17], trang_moi=False)
    b.doan('Một việc được coi là xong khi:')
    b.buoc('Dữ liệu mới có lược đồ trong `packages/contracts`.',
           'Có kiểm thử cho phần tính toán và thao tác chính, CI xanh.',
           'Không vi phạm ranh giới micro frontend, không vượt dung lượng.',
           'Màn có đủ trạng thái đang tải, rỗng, lỗi và mất mạng.',
           'Chữ tiếng Việt và tiếng Anh đều có, tiếng Việt chuẩn NFC.',
           'Thay đổi nhìn thấy được đã có người duyệt ảnh.',
           'Nhật ký ghi rõ đã kiểm gì và chưa kiểm gì.')
    b.h1(MUC[18], trang_moi=False)
    b.y('Đề bài và bản thiết kế 1.0: `docs/bao-cao/02_Bao_cao_ky_thuat_TDD_UIT.pdf`.',
        'Slide môn học, chương 3: MVC, MVP, MVVM. ThS. Trần Anh Dũng.',
        'Robert C. Martin, [The Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html), 2012.',
        'Martin Fowler, [Monolith First](https://martinfowler.com/bliki/MonolithFirst.html), 2015.',
        'Martin Fowler, [Microservices Guide](https://martinfowler.com/microservices/).',
        'Google, [A2UI 1.0](https://developers.googleblog.com/en/a2ui-1-0-generative-ui), 11/11/2026.',
        'AWS, [SaaS Architecture Fundamentals: Re-defining multi-tenancy](https://docs.aws.amazon.com/whitepapers/latest/saas-architecture-fundamentals/re-defining-multi-tenancy.html).',
        'W3C, [Web Content Accessibility Guidelines 2.2](https://www.w3.org/TR/WCAG22/).')


def dung(duong_dan, trang_muc=None):
    b = BaoCao(TEN, trang_muc)
    b.chan_trang('Học tiếng Việt cùng Bé Cu Tít, báo cáo thiết kế kỹ thuật 3.1')
    bia(b)
    p = b.d.add_paragraph()
    p.paragraph_format.page_break_before = True
    r = p.add_run('Mục lục')
    r.bold, r.font.size = True, Pt(17)
    r.font.color.rgb = RGBColor.from_string('1E3A8A')
    b.muc_luc(MUC)
    for f in (m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11, m12, m13, m14, m15, m16, phu_luc):
        f(b)
    assert [t for _, t in b.muc] == MUC
    b.luu(duong_dan)


def so_trang(docx, tam):
    """Số trang của từng mục theo LibreOffice, hoặc rỗng nếu máy không có công cụ."""
    if not (shutil.which('soffice') and shutil.which('pdftotext')):
        return {}
    subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', tam, str(docx)], check=True, capture_output=True)
    pdf = Path(tam) / (Path(docx).stem + '.pdf')
    trang = subprocess.run(['pdftotext', '-layout', str(pdf), '-'], check=True, capture_output=True, text=True).stdout.split('\f')
    ra = {}
    for i, t in enumerate(trang, 1):
        if i <= 2:
            continue
        dong = [' '.join(x.split()) for x in t.splitlines()]
        for m in MUC:
            # tiêu đề dài có thể xuống dòng nên so phần đầu
            if m not in ra and any(x and len(x) > 12 and m.startswith(x) for x in dong):
                ra[m] = i
    return ra


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tam:
        dung(RA)
        so = so_trang(RA, tam)
        if so:
            thieu = [m for m in MUC if m not in so]
            assert not thieu, f'Không tìm thấy trang của: {thieu}'
            dung(RA, so)
    print('Đã ghi', RA.relative_to(GOC))
