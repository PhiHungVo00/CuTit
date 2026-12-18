// Nét nâu/pastel cùng sprite Cu Tít. Chỉ vẽ cảnh, không chứa điều khiển hay tải ảnh mới.
const ink = '#67565e';

function Shrub({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <ellipse cy="16" rx="29" ry="4" fill="#69785e" opacity=".23" />
    <path d="M-27 12Q-33 0-18-2Q-15-14 0-8Q10-20 19-6Q33-8 26 13Z" fill="#92ad86" stroke={ink} strokeWidth="1.6" />
    <path d="M-13 6l4 3m9-2 4-6m8 8 4-4" fill="none" stroke="#d5e4a9" strokeWidth="2" strokeLinecap="round" />
  </g>;
}

function Tree({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <ellipse cy="57" rx="26" ry="5" fill="#62765b" opacity=".21" />
    <path d="M-5 54V15H4l4 39Z" fill="#b48967" stroke={ink} strokeWidth="1.65" />
    <path d="M-27 16Q-40 2-21-8Q-21-28-3-20Q14-28 21-10Q40-8 33 13Q28 30 13 23Q-5 37-27 16Z" fill="#aac491" stroke={ink} strokeWidth="1.65" />
    <path d="M-18 4q-1-9 7-9M16 10q7 1 9-6M-9 19l4-4" fill="none" stroke="#e5ecd1" strokeWidth="2.5" strokeLinecap="round" />
  </g>;
}

/** Cảnh chảy hết chiều cao chương; mỗi tài sản cố định giữ đúng tỷ lệ của sprite. */
export function PathVillageArt({ market, height }: { market: boolean; height: number }) {
  const lower = height - 210;
  return <svg className="game-art" viewBox={`0 0 440 ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
    <rect width="440" height={height} fill={market ? '#e5eac6' : '#e9edcc'} />
    <path d="M0 0H440V100Q399 83 355 91Q302 121 255 92Q217 77 157 110Q94 131 0 108Z" fill={market ? '#cfdfc3' : '#d8e9d1'} />
    <path d="M0 90Q53 37 117 66Q158 85 195 102Q228 102 283 72Q345 34 440 100V171H0Z" fill="#b4cfa2" stroke={ink} strokeWidth="1.3" />
    <path d="M0 111Q48 94 91 104T169 128M278 110q98-44 162 9" fill="none" stroke="#e0ebc0" strokeWidth="3" />
    <path d="M0 163Q100 113 185 170T440 161V246Q354 227 284 249T0 239Z" fill="#d2dfaa" />
    <path d="M0 215Q80 194 155 224T330 231T440 214M0 511Q75 470 157 501T313 521T440 483" fill="none" stroke="#becd95" strokeWidth="3" />

    {market ? <>
      <path d={`M440 176Q341 219 353 356T289 547Q224 625 329 ${lower + 87}Q369 ${height - 14} 440 ${height - 35}Z`} fill="#a7cbd0" stroke={ink} strokeWidth="1.5" />
      <path d={`M438 212Q383 243 388 354T321 560Q270 624 363 ${height - 73}M408 242q-23 40-13 96M388 493q-15 34-49 58`} fill="none" stroke="#d9eeea" strokeWidth="6" strokeLinecap="round" />
      <use href="#cu-market-prop" x="19" y="96" width="116" height="96" />
      <use href="#cu-market-prop" x="304" y="135" width="104" height="86" />
      <use href="#cu-river-prop" x="325" y="339" width="112" height="92" />
      <use href="#cu-river-prop" x="307" y={lower + 50} width="123" height="101" />
      <path d="M21 206Q76 173 133 209L125 251H29Z" fill="#edddab" stroke={ink} strokeWidth="1.55" />
      <path d="M36 227h74M38 237h61m-28-30 5 10" fill="none" stroke="#aa795d" strokeWidth="2" strokeLinecap="round" />
      <Tree x={31} y={347} scale={.83} />
      <Tree x={394} y={254} scale={.72} />
    </> : <>
      <use href="#cu-home-scene" x="-7" y="68" width="250" height="162" />
      {/* Mái đình và sân gạch dùng nét nâu, giống nét nhà và sạp trong sprite. */}
      <g transform="translate(333 136)" stroke={ink} strokeWidth="1.65" strokeLinejoin="round">
        <path d="M-48 50Q0 29 46 49L55 69H-56Z" fill="#e5cbb0" />
        <path d="M-36 47H34V12H-36Z" fill="#ffedbf" />
        <path d="M-40 57H40V50H-40ZM-26 46V15h6v31zm52 0V15h-6v31z" fill="#a66d59" />
        <path d="M-48 15Q-31 7-22-10Q0 1 23-10Q32 6 48 15Q27 26 1 18Q-29 25-48 15Z" fill="#dc9a91" />
        <path d="M-20 1Q-1 11 25 1M-28 7Q-14 18 35 10M-7 46V28H7v18" fill="none" />
        <path d="M-20 62h40m-54 4H32" fill="none" stroke="#bb8c74" />
      </g>
      <use href="#cu-village-prop" x="296" y="224" width="114" height="94" />
      <Tree x={406} y={119} scale={.71} />
      <Tree x={25} y={295} scale={.85} />
      <path d="M-8 397Q42 361 123 385Q198 398 180 445Q169 484 100 493Q35 493-8 468Z" fill="#b6cd99" stroke={ink} strokeWidth="1.55" />
      <path d="M-8 403Q52 369 116 394Q174 401 165 440Q151 472 96 478Q36 481-8 461Z" fill="#a4c9cc" stroke="#698b85" strokeWidth="1.5" />
      <path d="M12 428q39-18 92-5m-80 25q15 8 35 6m53 6q25-6 34-19" fill="none" stroke="#d4e7db" strokeWidth="3" strokeLinecap="round" />
      <use href="#cu-lotus-prop" x="17" y="387" width="84" height="69" />
      <use href="#cu-lotus-prop" x="89" y="414" width="67" height="55" />
      <use href="#cu-lotus-prop" x="-3" y="424" width="57" height="47" />
    </>}

    <g transform={`translate(${market ? -16 : 288} ${lower - 140})`}>
      <path d="M-27 41Q67-18 184 19V187Q111 150 57 164Q-3 166-27 181Z" fill="#d3d791" stroke={ink} strokeWidth="1.5" />
      <path d="M-25 63Q85 13 184 44m-211 49q105-54 211-21m-211 54q106-57 211-24m-211 59q97-52 211-27" fill="none" stroke="#a3b67c" strokeWidth="4" />
      <path d="M2 59q-5-12-12-13m34 13q-4-13-13-14m35 36q-1-15-13-20m27 44q-3-12-12-14m24 39q-3-16-14-18m27 33q-3-12-10-13" fill="none" stroke="#f8e7a7" strokeWidth="3" strokeLinecap="round" />
    </g>
    <Shrub x={45} y={197} scale={.83} /><Shrub x={407} y={338} scale={.88} />
    <Shrub x={28} y={538} scale={.9} /><Shrub x={399} y={lower + 125} scale={.9} />
    <Shrub x={88} y={lower + 93} scale={.76} />
    <Tree x={market ? 54 : 385} y={lower + 135} scale={.9} />
    <path d={`M0 ${height - 43}q61-20 123 4t154 0t163-7V${height}H0Z`} fill={market ? '#cddcb1' : '#d8e9d1'} />
  </svg>;
}
