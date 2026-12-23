import { defineMessages } from '@vietlearning/state';

export const { useT } = defineMessages(
  {
    title: 'Gọi trực tiếp với Cu Tít (bản thử)',
    voice: 'Trong cuộc gọi, giọng nói và câu bạn gõ được gửi thẳng tới Google Gemini. Bé Cu Tít không lưu. Ứng dụng dùng gói miễn phí nên Google có thể dùng nội dung cuộc gọi để cải thiện sản phẩm và người của Google có thể nghe lại.',
    video: 'Trong cuộc gọi, giọng nói, câu bạn gõ và mỗi giây một hình từ camera của bạn được gửi thẳng tới Google Gemini. Bé Cu Tít không lưu. Ứng dụng dùng gói miễn phí nên Google có thể dùng nội dung cuộc gọi để cải thiện sản phẩm và người của Google có thể xem hoặc nghe lại.',
    details: 'Micro mở suốt cuộc gọi và tắt khi bạn gác máy hoặc rời màn này. Phụ đề được gửi qua máy chủ Bé Cu Tít một lần khi gác máy để tìm từ mới, rồi không lưu. Đừng nói thông tin riêng tư. {camera}Máy chủ của Google có thể đặt ở ngoài Việt Nam. Bạn rút lại đồng ý được bất cứ lúc nào trong Tùy chỉnh.',
    camera: 'Tránh để người khác hoặc giấy tờ lọt vào hình. ',
    legacy: 'Gọi cách cũ',
    agree: 'Đồng ý, gọi',
    connecting: 'Đang nối…',
    speaking: 'Cu Tít đang nói… (bạn nói chen được)',
    remaining: 'Còn {time}',
    time: 'Cuộc gọi đã đủ thời gian.',
  },
  {
    title: 'Live call with Cu Tít (beta)',
    voice: 'During the call, your voice and anything you type go straight to Google Gemini. Bé Cu Tít does not keep this content. The app uses Google’s free plan, so Google may use the contents of the call to improve its products, and Google staff may review it.',
    video: 'During the call, your voice, anything you type, and one image per second from your camera go straight to Google Gemini. Bé Cu Tít does not keep them. The app uses Google’s free plan, so Google may use the contents of the call to improve its products, and Google staff may view or listen to it.',
    details: 'Your microphone stays on throughout the call and turns off when you hang up or leave this screen. Captions go through the Bé Cu Tít server once when you hang up to find new words, then are not kept. Please do not share private information. {camera}Google’s servers may be outside Vietnam. You can withdraw consent at any time in Settings.',
    camera: 'Keep other people and documents out of the camera view. ',
    legacy: 'Use the regular call',
    agree: 'Agree and call',
    connecting: 'Connecting…',
    speaking: 'Cu Tít is talking… (you can interrupt)',
    remaining: '{time} left',
    time: 'The call has reached its time limit.',
  }
);
