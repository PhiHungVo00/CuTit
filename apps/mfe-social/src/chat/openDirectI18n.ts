import { defineMessages } from '@vietlearning/state';

/** Chuỗi chỉ màn mở tin nhắn với bạn mới kết dùng: nằm trong chunk lười của màn đó, không làm nặng lần mở Tin nhắn đầu. */
export const { useT } = defineMessages(
  {
    peerUnavailable: 'Chưa nhắn tin được với bạn này',
    peerHint: 'Có thể bạn ấy chưa mở Tin nhắn lần nào. Nhờ bạn ấy vào Bạn bè, bấm Nhắn tin và làm theo hướng dẫn, rồi bạn thử lại.'
  },
  {
    peerUnavailable: 'You can’t message this friend yet',
    peerHint: 'They may not have opened Messages yet. Ask them to go to Friends, tap Message and follow the steps, then try again.'
  }
);
