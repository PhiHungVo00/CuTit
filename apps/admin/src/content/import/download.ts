export function downloadFile(name: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function downloadJson(name: string, data: unknown) {
  downloadFile(name, new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }));
}
