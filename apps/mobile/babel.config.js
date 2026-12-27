// packages/content đọc `import.meta.env` (Vite). Rspack xử được, còn Jest chạy CommonJS nên phải thay khi test.
const stubImportMeta = ({ types: t }) => ({
  visitor: {
    MetaProperty(path) {
      path.replaceWith(t.objectExpression([]));
    },
  },
});

module.exports = {
  presets: ['module:@react-native/babel-preset'],
  env: { test: { plugins: [stubImportMeta] } },
};
