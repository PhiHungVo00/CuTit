import type { GatewayConfig } from '../config.js';

export type AiBoundary = 'local-v1' | 'lab-v1';

/** Route tới mạng ngoài chỉ dành cho môi trường thử chạy trên loopback, không phải bản phục vụ người dùng. */
export function aiBoundary(config: GatewayConfig): AiBoundary {
  const loopback = ['localhost', '127.0.0.1', '::1'].includes(config.HOST);
  return config.NODE_ENV === 'test' || (config.NODE_ENV === 'development' && loopback) ? 'lab-v1' : 'local-v1';
}

export function externalAiAllowed(config: GatewayConfig): boolean {
  return aiBoundary(config) === 'lab-v1' && (config.NODE_ENV === 'test' || config.AI_DEV_EXTERNAL_ENABLED);
}
