import { CU_SPRITE } from './sprite.js';

/** Bộ symbol SVG nhiều màu của giao diện mới ("họ icon nét tròn"). Gắn MỘT lần ở khung có `.cu`; các màn dùng <CuIcon id="…" />. */
export function CuSprite() {
  return <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style={{ display: "none" }} dangerouslySetInnerHTML={{ __html: `<defs>${CU_SPRITE}</defs>` }} />;
}
