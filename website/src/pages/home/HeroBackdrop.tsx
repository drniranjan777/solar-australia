/** Stars, solar homes, batteries and trees behind the hero cards. Drawing data from the animated home page design. */
const STARS: ReadonlyArray<readonly [x: number, y: number, r: number, opacity: number]> = [
  [1295, 146, 1.8, 0.5], [1355, 287, 1, 0.5], [530, 42, 1, 0.35], [781, 256, 1, 0.5], [1133, 68, 1.8, 0.35],
  [46, 126, 1.3, 0.5], [392, 215, 1, 0.35], [304, 243, 1, 0.35], [23, 18, 1, 0.35], [359, 101, 1.3, 0.5],
  [427, 292, 1.8, 0.7], [439, 109, 1.8, 0.35], [804, 168, 1, 0.5], [869, 100, 1, 0.5], [153, 185, 1.3, 0.7],
  [1220, 17, 1.8, 0.7], [712, 49, 1.3, 0.5], [646, 262, 1.8, 0.5], [398, 262, 1.3, 0.7], [380, 45, 1.3, 0.35],
  [752, 222, 1, 0.7], [877, 203, 1.3, 0.7], [38, 247, 1, 0.7], [390, 116, 1, 0.35], [966, 192, 1.8, 0.5],
  [1094, 144, 1.3, 0.35], [1227, 204, 1.3, 0.35], [906, 62, 1, 0.5], [1070, 201, 1, 0.5], [584, 295, 1, 0.5],
  [668, 172, 1, 0.35], [1303, 92, 1.8, 0.7], [653, 263, 1, 0.7], [119, 57, 1.8, 0.7], [851, 32, 1, 0.7],
  [1236, 192, 1.3, 0.5], [1353, 231, 1, 0.35], [1327, 32, 1.3, 0.5], [444, 82, 1.8, 0.7], [291, 227, 1, 0.35],
  [909, 206, 1, 0.35], [881, 166, 1, 0.5], [1290, 102, 1.8, 0.5], [1019, 178, 1.3, 0.5], [616, 256, 1.3, 0.35],
  [250, 209, 1.8, 0.35],
];

export function Stars() {
  return (
    <g data-part="stars" opacity={0.5} fill="#fff">
      {STARS.map(([x, y, r, opacity]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} opacity={opacity} />
      ))}
    </g>
  );
}

/** Paths with `data-panel` (solar panels, windows, battery charge) light up as the sun passes that x position. */
export function Suburb() {
  return (
    <g stroke="#6A87B5" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path d="M26 640C27.84 617 22.32 603.2 26 586.64M25.08 601.36L10.36 581.12M26 592.16L41.64 571.92" />
      <ellipse cx="7.6" cy="573.76" rx="17.48" ry="10.8376" />
      <ellipse cx="44.4" cy="564.56" rx="18.4" ry="11.408" />
      <ellipse cx="26" cy="551.68" rx="15.64" ry="9.6968" />
      <path stroke="none" fill="#0A2653" d="M62 582L96 528H232L266 582H254V640H74V582z" />
      <path data-panel={164} stroke="none" fill="#FE9210" fillOpacity={0.55} d="M94 574L109.2 536H210L194.8 574z" />
      <path data-panel={164} stroke="none" fill="#FFD9A6" fillOpacity={0.55} d="M92 596h54v22.04h-54z" />
      <path d="M74 640V582M254 640V582M62 582H266L232 528H96Z" />
      <path stroke="var(--color-orange)" d="M94 574L109.2 536H210L194.8 574ZM110.8 574L126 536M127.6 574L142.8 536M144.4 574L159.6 536M161.2 574L176.4 536M178 574L193.2 536M101.6 555H202.4" />
      <path d="M185.6 640V600.56H207.6V640M92 596H146V618.04H92ZM119 596V618.04" />
      <path data-panel={270} stroke="none" fill="#FE9210" fillOpacity={0.55} d="M273 616h24v24h-24z" />
      <path stroke="var(--color-orange)" d="M270 640v-44q0-5 5-5h20q5 0 5 5v44M287 602l-7 14h9l-6 13" />
      <path d="M338 640C340.24 612 333.52 595.2 338 575.04M336.88 592.96L318.96 568.32M338 581.76L357.04 557.12" />
      <ellipse cx="315.6" cy="559.36" rx="21.28" ry="13.1936" />
      <ellipse cx="360.4" cy="548.16" rx="22.4" ry="13.888" />
      <ellipse cx="338" cy="532.48" rx="19.04" ry="11.8048" />
      <path stroke="none" fill="#0A2653" d="M372 592L406 546H502L536 592H524V640H384V592z" />
      <path data-panel={454} stroke="none" fill="#FE9210" fillOpacity={0.55} d="M404 584L416 554H494.4L482.4 584z" />
      <path data-panel={454} stroke="none" fill="#FFD9A6" fillOpacity={0.55} d="M402 606h42v18.24h-42z" />
      <path d="M384 640V592M524 640V592M372 592H536L502 546H406Z" />
      <path stroke="var(--color-orange)" d="M404 584L416 554H494.4L482.4 584ZM423.6 584L435.6 554M443.2 584L455.2 554M462.8 584L474.8 554M410 569H488.4" />
      <path d="M470.8 640V607.36H492.8V640M402 606H444V624.24H402ZM423 606V624.24" />
      <path stroke="none" fill="#0A2653" d="M912 590L946 542H1048L1082 590H1070V640H924V590z" />
      <path data-panel={997} stroke="none" fill="#FE9210" fillOpacity={0.55} d="M944 582L956.8 550H1038.56L1025.76 582z" />
      <path data-panel={997} stroke="none" fill="#FFD9A6" fillOpacity={0.55} d="M942 604h43.8v19h-43.8z" />
      <path d="M924 640V590M1070 640V590M912 590H1082L1048 542H946Z" />
      <path stroke="var(--color-orange)" d="M944 582L956.8 550H1038.56L1025.76 582ZM964.44 582L977.24 550M984.88 582L997.68 550M1005.32 582L1018.12 550M950.4 566H1032.16" />
      <path d="M1014.52 640V606H1036.52V640M942 604H985.8V623H942ZM963.9 604V623" />
      <path d="M1104 640C1106.08 614 1099.84 598.4 1104 579.68M1102.96 596.32L1086.32 573.44M1104 585.92L1121.68 563.04" />
      <ellipse cx="1083.2" cy="565.12" rx="19.76" ry="12.2512" />
      <ellipse cx="1124.8" cy="554.72" rx="20.8" ry="12.896" />
      <ellipse cx="1104" cy="540.16" rx="17.68" ry="10.9616" />
      <path stroke="none" fill="#0A2653" d="M1138 580L1172 524H1318L1352 580H1340V640H1150V580z" />
      <path data-panel={1245} stroke="none" fill="#FE9210" fillOpacity={0.55} d="M1170 572L1186 532H1292.4L1276.4 572z" />
      <path data-panel={1245} stroke="none" fill="#FFD9A6" fillOpacity={0.55} d="M1168 594h57v22.8h-57z" />
      <path d="M1150 640V580M1340 640V580M1138 580H1352L1318 524H1172Z" />
      <path stroke="var(--color-orange)" d="M1170 572L1186 532H1292.4L1276.4 572ZM1187.73 572L1203.73 532M1205.47 572L1221.47 532M1223.2 572L1239.2 532M1240.93 572L1256.93 532M1258.67 572L1274.67 532M1178 552H1284.4" />
      <path d="M1267.8 640V599.2H1289.8V640M1168 594H1225V616.8H1168ZM1196.5 594V616.8" />
      <path data-panel={1356} stroke="none" fill="#FE9210" fillOpacity={0.55} d="M1359 616h24v24h-24z" />
      <path stroke="var(--color-orange)" d="M1356 640v-44q0-5 5-5h20q5 0 5 5v44M1373 602l-7 14h9l-6 13" />
      <path d="M1412 640C1413.92 616 1408.16 601.6 1412 584.32M1411.04 599.68L1395.68 578.56M1412 590.08L1428.32 568.96" />
      <ellipse cx="1392.8" cy="570.88" rx="18.24" ry="11.3088" />
      <ellipse cx="1431.2" cy="561.28" rx="19.2" ry="11.904" />
      <ellipse cx="1412" cy="547.84" rx="16.32" ry="10.1184" />
      <path d="M-1440 640H2880" />
    </g>
  );
}
