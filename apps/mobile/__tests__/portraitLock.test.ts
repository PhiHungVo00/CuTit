/// <reference types="node" />
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import * as path from 'node:path';

const mobileRoot = path.resolve(__dirname, '..');

// Lặp tới khi không còn đổi để không sót '<!--' ghép lại sau một lượt xóa (CodeQL).
const stripXmlComments = (xml: string): string => {
  let previous: string;
  let next = xml;
  do {
    previous = next;
    next = previous.replace(/<!--[\s\S]*?-->/g, '');
  } while (next !== previous);
  return next;
};

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const readPlistArray = (plist: string, key: string): string[] => {
  const match = plist.match(
    new RegExp(`<key>${escapeRegExp(key)}</key>\\s*<array>([\\s\\S]*?)</array>`),
  );
  if (!match) {
    return [];
  }
  return Array.from(match[1].matchAll(/<string>([^<]*)<\/string>/g), m =>
    m[1].trim(),
  );
};

describe('portrait orientation lock', () => {
  it('locks every Android Activity across app manifests to portrait', () => {
    const androidSrcDir = path.join(mobileRoot, 'android', 'app', 'src');
    const manifestPaths = readdirSync(androidSrcDir, {withFileTypes: true})
      .filter(entry => entry.isDirectory())
      .map(entry => path.join(androidSrcDir, entry.name, 'AndroidManifest.xml'))
      .filter(existsSync);

    expect(manifestPaths).toContain(
      path.join(androidSrcDir, 'main', 'AndroidManifest.xml'),
    );

    const activities = manifestPaths.flatMap(manifestPath => {
      const xml = stripXmlComments(readFileSync(manifestPath, 'utf8'));
      const file = path.relative(mobileRoot, manifestPath);
      return Array.from(
        xml.matchAll(/<activity(?=[\s/>])([\s\S]*?)\/?>/g),
        m => {
          const attrs = m[1];
          return {
            file,
            name:
              attrs.match(/(?:^|\s)android:name="([^"]*)"/)?.[1] ?? '(unnamed)',
            orientation: attrs.match(
              /(?:^|\s)android:screenOrientation="([^"]*)"/,
            )?.[1],
          };
        },
      );
    });

    expect(activities.length).toBeGreaterThan(0);
    for (const activity of activities) {
      expect(activity).toMatchObject({orientation: 'portrait'});
    }
  });

  it('locks iOS Info.plist orientations to portrait only', () => {
    const infoPlist = stripXmlComments(
      readFileSync(path.join(mobileRoot, 'ios', 'BeCuTit', 'Info.plist'), 'utf8'),
    );
    const pbxproj = readFileSync(
      path.join(mobileRoot, 'ios', 'BeCuTit.xcodeproj', 'project.pbxproj'),
      'utf8',
    );
    const supportsIpad = /TARGETED_DEVICE_FAMILY\s*=\s*"?[^";]*\b2\b/.test(
      pbxproj,
    );

    expect(readPlistArray(infoPlist, 'UISupportedInterfaceOrientations')).toEqual([
      'UIInterfaceOrientationPortrait',
    ]);

    if (infoPlist.includes('<key>UISupportedInterfaceOrientations~ipad</key>')) {
      expect(
        readPlistArray(infoPlist, 'UISupportedInterfaceOrientations~ipad'),
      ).toEqual(['UIInterfaceOrientationPortrait']);
    }

    if (supportsIpad) {
      expect(infoPlist).toMatch(
        /<key>UIRequiresFullScreen<\/key>\s*<true\s*\/>/,
      );
    }
  });
});
