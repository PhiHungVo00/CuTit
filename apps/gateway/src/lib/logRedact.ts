/** Che chữ ký của URL tệp quản trị trong log truy cập (chữ ký còn hiệu lực 5 phút nên không để lại trong log) */
export function redactSignedUrl(url: string): string {
  // token thiết bị (push) nằm trên đường dẫn DELETE /v1/chat/push-tokens/<token>: không để lại trong log truy cập
  return url.replace(/([?&]sig=)[^&#]*/g, '$1[redacted]').replace(/(\/chat\/(?:push-tokens|push-consents)\/)[^/?#]*/g, '$1[redacted]');
}

/** Che email và số điện thoại trong chữ người dùng tự gõ trước khi chép vào nhật ký kiểm toán */
export function maskContacts(text: string): string {
  // Mọi lượng từ đều có trần để không chạy lâu trên chuỗi dài bất thường
  return text
    .replace(/[^\s@<>()]{1,64}@(?:[^\s@<>().]{1,63}\.){1,8}\p{L}{2,24}/gu, '[email]')
    .replace(/(?<![\p{L}\d])(?:\+84|0)(?:[ .-]?\d){8,10}(?!\d)/gu, '[số điện thoại]');
}
