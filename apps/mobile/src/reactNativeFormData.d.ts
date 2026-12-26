// React Native nhận file theo URI; bổ sung overload khi typecheck dùng hợp đồng web chung.
interface FormData {
  append(name: string, value: { uri: string; name: string; type: string }): void;
}
