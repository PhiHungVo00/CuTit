import { ScriptManager } from '@callstack/repack/client';
import { debugNetwork } from '../networkUrls';

const TAG = 'CuTitRemote';
const REMOTE_NAME = 'exercise';
const CONTAINER_ASSET = 'exercise.container.bundle';
const CHUNK_PREFIX = 'exercise.';
const CHUNK_SUFFIX = '.chunk.bundle';

let registered = false;

/**
 * Remote `exercise` được đóng gói sẵn trong APK tại android/app/src/main/assets.
 *
 * FileSystemScriptLoader.kt (Android, absolute=false) lấy đoạn tên tệp cuối của
 * URL rồi mở bằng `reactContext.assets.open(assetName)`. ScriptManagerModule chỉ
 * chọn FileSystemScriptLoader khi URL có protocol `file`, nên URL phải ở dạng
 * `file:///<tên-tệp-trong-assets>`.
 */
export function ensureExerciseRemoteRegistered(): void {
  if (registered) {
    return;
  }
  registered = true;

  ScriptManager.shared.addResolver(async (scriptId, caller) => {
    if (scriptId === REMOTE_NAME) {
      if (debugNetwork) console.log(`[${TAG}] resolve container ${CONTAINER_ASSET}`);
      return {
        url: `file:///${CONTAINER_ASSET}`,
        absolute: false,
        cache: false,
      };
    }

    if (caller === REMOTE_NAME) {
      const assetName = `${CHUNK_PREFIX}${scriptId}${CHUNK_SUFFIX}`;
      if (debugNetwork) console.log(`[${TAG}] resolve chunk ${assetName}`);
      return {
        url: `file:///${assetName}`,
        absolute: false,
        cache: false,
      };
    }

    return undefined;
  }, { priority: 10, key: 'exercise-local-assets' });
}
