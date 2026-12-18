import { CU_SPRITE } from './sprite.js';

const socialSymbols = `
  <symbol id="cu-back" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M11 5 4 12l7 7M4 12h16"/>
  </symbol>
  <symbol id="cu-add-friend" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <circle cx="8" cy="7" r="3"/>
    <path d="M2 20c0-8 12-8 12 0m4-12v8m-4-4h8"/>
  </symbol>`;

/** Bộ symbol SVG nhiều màu của giao diện mới ("họ icon nét tròn"). Gắn MỘT lần ở khung có `.cu`; các màn dùng <CuIcon id="…" />. */
export function CuSprite() {
  return <svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style={{ display: "none" }} dangerouslySetInnerHTML={{ __html: `<defs>${CU_SPRITE}${socialSymbols}</defs>` }} />;
}
