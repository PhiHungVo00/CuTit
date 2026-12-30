// Cổng máy chủ vẫn kiểm tra nhóm và quyền; các cờ này chỉ chọn giao diện.
type Gate = ImportMeta & { env: {
  VITE_CHAT_ENABLED?: string; VITE_PRIVATE_EVENTS_ENABLED?: string; VITE_PRIVATE_EVENT_SHARING_ENABLED?: string;
} };
export const sharingEnabled = (import.meta as Gate).env.VITE_CHAT_ENABLED === 'true'
  && (import.meta as Gate).env.VITE_PRIVATE_EVENTS_ENABLED === 'true'
  && (import.meta as Gate).env.VITE_PRIVATE_EVENT_SHARING_ENABLED === 'true';
export const chatEnabled = (import.meta as Gate).env.VITE_CHAT_ENABLED === 'true';
