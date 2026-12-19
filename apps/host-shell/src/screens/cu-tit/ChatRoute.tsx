import { lazy, Suspense } from 'react';
import { ChatScreen } from '@vietlearning/mfe-conversation';

/** Route bọc mỏng để chunk lazy có tên ổn định "ChatRoute". Màn chat tự có đầu màn (không còn thanh chế độ của Host). */
const CameraStudyTool = lazy(() => import('./CameraStudyTool'));

export default function ChatRoute() {
  return <ChatScreen photoStudy={(close) => <Suspense fallback={null}><CameraStudyTool onClose={close} /></Suspense>} />;
}
