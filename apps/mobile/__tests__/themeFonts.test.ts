jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));

import { platformFonts, theme } from '../src/theme';

test('Android giữ nguyên các tên tệp font Cu Tít', () => {
  expect(platformFonts('android')).toEqual({
    displayBold: 'Baloo2_700Bold',
    display: 'Baloo2_800ExtraBold',
    body: 'BeVietnamPro_400Regular',
    bodyMedium: 'BeVietnamPro_500Medium',
    bodySemiBold: 'BeVietnamPro_600SemiBold',
    bodyBold: 'BeVietnamPro_700Bold',
    bodyExtraBold: 'BeVietnamPro_800ExtraBold',
  });
  expect(theme.fonts).toEqual(platformFonts('android'));
});

test('iOS dùng PostScript name của đúng các tệp font Cu Tít', () => {
  expect(platformFonts('ios')).toEqual({
    displayBold: 'Baloo2-Bold',
    display: 'Baloo2-ExtraBold',
    body: 'BeVietnamPro-Regular',
    bodyMedium: 'BeVietnamPro-Medium',
    bodySemiBold: 'BeVietnamPro-SemiBold',
    bodyBold: 'BeVietnamPro-Bold',
    bodyExtraBold: 'BeVietnamPro-ExtraBold',
  });
});
