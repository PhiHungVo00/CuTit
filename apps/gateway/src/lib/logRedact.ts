/** Che chữ ký của URL tệp quản trị trong log truy cập (chữ ký còn hiệu lực 5 phút nên không để lại trong log) */
export function redactSignedUrl(url: string): string {
  // token thiết bị (push) nằm trên đường dẫn DELETE /v1/chat/push-tokens/<token>: không để lại trong log truy cập
  return url.replace(/([?&]sig=)[^&#]*/g, '$1[redacted]').replace(/(\/chat\/(?:push-tokens|push-consents)\/)[^/?#]*/g, '$1[redacted]');
}

/** Che email và số điện thoại trong chữ người dùng tự gõ trước khi chép vào nhật ký kiểm toán */
export function maskContacts(text: string): string {
  return text
    .replace(/[^\s@<>()]+@[^\s@<>()]+\.[\p{L}]{2,}/gu, '[email]')
    .replace(/(?<![\p{L}\d])(?:\+84|0)(?:[ .-]?\d){8,10}(?!\d)/gu, '[số điện thoại]');
}
