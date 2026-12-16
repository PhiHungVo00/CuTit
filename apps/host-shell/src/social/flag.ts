/**
 * Ở bản phát hành chỉ bật chat bằng VITE_CHAT_ENABLED=true, cùng CHAT_ENABLED của Gateway.
 * Dev/test mặc định bật nếu không đặt cờ; đặt false hoặc giá trị lạ luôn tắt.
 * Tách tệp riêng để gói đầu không kéo client vào.
 */
const configured = import.meta.env.VITE_CHAT_ENABLED;
export const SOCIAL_ENTRY_ENABLED: boolean = configured === undefined ? !import.meta.env.PROD : configured === 'true';
