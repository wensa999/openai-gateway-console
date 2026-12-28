import { memo } from "react"

// 全站唯一的青绿设色画布：山用渐层罩染，岩石用大块受光/背光水色塑形，雾把各层分开。
// 纸、山、水、瓦、木、花均为闭合填充形；没有描边滤镜，也没有外部图片或字体。
const DISTANT_RIDGE = "M0 720C62 698 116 646 174 621C212 605 242 619 276 646C314 677 358 692 410 661C452 635 483 585 526 560C558 541 587 553 614 582C647 618 685 640 723 622C761 604 789 551 824 528C856 507 884 520 912 554C944 591 979 613 1017 596C1058 578 1090 542 1132 525C1165 512 1195 527 1230 563C1268 602 1310 624 1354 608C1388 596 1416 567 1440 548V900H0Z"
const FAR_RIDGE = "M0 716C30 704 72 688 116 670C158 653 197 638 228 607C252 582 275 545 300 520C316 504 330 493 349 498C369 503 387 530 405 559C434 605 475 631 514 608C554 586 588 532 619 488C643 453 668 406 696 380C711 366 729 365 744 384C765 411 783 449 811 481C846 522 882 592 951 597C995 600 1029 558 1061 566C1092 574 1117 626 1150 666C1184 699 1219 690 1250 635C1280 580 1291 512 1308 455C1318 421 1334 393 1354 402C1374 411 1388 447 1418 478C1426 487 1433 493 1440 498V900H0Z"
const MID_RIDGE = "M0 790C75 759 130 731 196 742C252 752 290 725 334 694C356 679 374 684 394 704C438 746 492 758 550 736C608 713 646 668 688 638C720 616 746 618 772 640C815 677 866 703 924 691C966 682 1002 651 1039 631C1068 616 1090 625 1112 650C1148 689 1190 717 1238 710C1276 704 1300 670 1328 651C1354 634 1384 641 1410 660C1420 667 1430 672 1440 676V900H0Z"
const LEFT_BANK = "M0 900V844C70 823 150 802 220 808C270 813 310 794 360 768C410 742 470 738 520 761C560 779 592 800 632 793C670 787 697 800 718 834C731 855 744 882 755 900Z"
const RIGHT_BANK = "M1018 900C1034 868 1056 842 1090 824C1128 803 1175 789 1220 782C1254 776 1280 763 1302 749C1322 737 1348 738 1372 750C1398 763 1418 769 1440 768V900Z"

const PAGODA_TIERS = [
  { wallTop: -8, wallBottom: -25, wallHalf: 16, roofY: -26, roofHalf: 34 },
  { wallTop: -27, wallBottom: -43, wallHalf: 13, roofY: -44, roofHalf: 28 },
  { wallTop: -45, wallBottom: -58, wallHalf: 10, roofY: -59, roofHalf: 22 },
  { wallTop: -60, wallBottom: -71, wallHalf: 7, roofY: -72, roofHalf: 16 },
]

function roofPath(y: number, half: number) {
  return `M${-half} ${y}C${-half * 0.72} ${y - 1} ${-half * 0.48} ${y - 4} ${-half * 0.36} ${y - 11}C${-half * 0.18} ${y - 6} ${half * 0.18} ${y - 6} ${half * 0.36} ${y - 11}C${half * 0.48} ${y - 4} ${half * 0.72} ${y - 1} ${half} ${y}C${half * 0.66} ${y + 7} ${half * 0.28} ${y + 8} 0 ${y + 7}C${-half * 0.28} ${y + 8} ${-half * 0.66} ${y + 7} ${-half} ${y}Z`
}

export const InkBackdrop = memo(function InkBackdrop({ quiet = false }: { quiet?: boolean } = {}) {
  return (
    <div aria-hidden="true" data-testid="ink-backdrop" className={`ink-backdrop${quiet ? " ink-backdrop-quiet" : ""}`}>
      <svg className="ink-scene" viewBox="0 0 1440 900" preserveAspectRatio="xMaxYMax slice" focusable="false">
        <defs>
          <linearGradient id="ib-sky-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-sky-1" /><stop offset=".45" className="ib-sky-2" />
            <stop offset=".78" className="ib-sky-3" /><stop offset="1" className="ib-sky-4" />
          </linearGradient>
          <radialGradient id="ib-halo-fill">
            <stop offset="0" className="ib-halo-in" /><stop offset=".46" className="ib-halo-mid" /><stop offset="1" className="ib-halo-out" />
          </radialGradient>
          <linearGradient id="ib-sun-fill" x1=".18" y1=".08" x2=".82" y2=".94">
            <stop offset="0" className="ib-sun-top" /><stop offset=".52" className="ib-sun-mid" /><stop offset="1" className="ib-sun-deep" />
          </linearGradient>
          <linearGradient id="ib-distant-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-distant-a" /><stop offset=".54" className="ib-distant-b" /><stop offset="1" className="ib-distant-c" />
          </linearGradient>
          <linearGradient id="ib-far-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-far-a" /><stop offset=".42" className="ib-far-b" /><stop offset="1" className="ib-far-c" />
          </linearGradient>
          <linearGradient id="ib-mid-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-mid-a" /><stop offset=".42" className="ib-mid-b" /><stop offset="1" className="ib-mid-c" />
          </linearGradient>
          <linearGradient id="ib-bank-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-bank-a" /><stop offset=".42" className="ib-bank-b" /><stop offset="1" className="ib-bank-c" />
          </linearGradient>
          <linearGradient id="ib-water-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-water-clear" /><stop offset=".36" className="ib-water-mid" /><stop offset="1" className="ib-water-deep" />
          </linearGradient>
          <linearGradient id="ib-reflection-fill" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" className="ib-reflection-edge" /><stop offset=".5" className="ib-reflection-core" /><stop offset="1" className="ib-reflection-edge" />
          </linearGradient>
          <linearGradient id="ib-cloud-fill" x1=".18" y1="0" x2=".72" y2="1">
            <stop offset="0" className="ib-cloud-top" /><stop offset=".5" className="ib-cloud-mid" /><stop offset="1" className="ib-cloud-shadow" />
          </linearGradient>
          <linearGradient id="ib-crane-body-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="ib-crane-light" /><stop offset="1" className="ib-crane-mid" />
          </linearGradient>
          <linearGradient id="ib-gold-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="ib-gold-light" /><stop offset=".52" className="ib-gold-mid" /><stop offset="1" className="ib-gold-dark" />
          </linearGradient>
          <linearGradient id="ib-wall-fill" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" className="ib-wall-light" /><stop offset=".52" className="ib-wall-mid" /><stop offset="1" className="ib-wall-dark" />
          </linearGradient>
          <linearGradient id="ib-leaf-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="ib-leaf-light" /><stop offset="1" className="ib-leaf-dark" />
          </linearGradient>
          <linearGradient id="ib-leaf-gold-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="ib-leaf-gold-light" /><stop offset="1" className="ib-leaf-gold-dark" />
          </linearGradient>
          <linearGradient id="ib-pine-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-pine-light" /><stop offset="1" className="ib-pine-dark" />
          </linearGradient>
          <linearGradient id="ib-blossom-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="ib-blossom-light" /><stop offset="1" className="ib-blossom-dark" />
          </linearGradient>
          {/* 同一山形上叠两层连续渐变：由左暗到右亮的日照面，以及只在峰顶出现的高处暖染。 */}
          <linearGradient id="ib-sun-side-fill" x1="0" y1=".18" x2="1" y2=".32">
            <stop offset="0" className="ib-sun-side-a" /><stop offset=".3" className="ib-sun-side-b" />
            <stop offset=".55" className="ib-sun-side-c" /><stop offset=".76" className="ib-sun-side-d" />
            <stop offset="1" className="ib-sun-side-e" />
          </linearGradient>
          <linearGradient id="ib-summit-warm" x1=".16" y1="0" x2=".3" y2="1">
            <stop offset="0" className="ib-summit-a" /><stop offset=".17" className="ib-summit-b" />
            <stop offset=".34" className="ib-summit-c" /><stop offset="1" className="ib-summit-c" />
          </linearGradient>
          <linearGradient id="ib-shoal-fill" x1="0" y1="0" x2="1" y2=".3">
            <stop offset="0" className="ib-shoal-edge" /><stop offset=".46" className="ib-shoal-core" /><stop offset="1" className="ib-shoal-edge" />
          </linearGradient>
          <linearGradient id="ib-mist-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-mist-edge" /><stop offset=".46" className="ib-mist-core" />
            <stop offset=".7" className="ib-mist-mid" /><stop offset="1" className="ib-mist-edge" />
          </linearGradient>
          <linearGradient id="ib-veil-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-veil-clear" /><stop offset="1" className="ib-veil-base" />
          </linearGradient>
          <linearGradient id="ib-ridge-rim-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="ib-rim-a" /><stop offset="1" className="ib-rim-b" />
          </linearGradient>

          <pattern id="ib-paper-grain" width="76" height="76" patternUnits="userSpaceOnUse">
            <g className="ib-grain-warm">
              <circle cx="7" cy="11" r=".85" /><circle cx="29" cy="25" r=".6" /><circle cx="52" cy="9" r=".7" />
              <circle cx="66" cy="34" r=".6" /><circle cx="18" cy="52" r=".65" /><circle cx="42" cy="63" r=".8" />
              <circle cx="61" cy="71" r=".55" /><circle cx="5" cy="68" r=".6" />
            </g>
            <g className="ib-grain-cool">
              <circle cx="19" cy="18" r=".5" /><circle cx="41" cy="7" r=".45" /><circle cx="72" cy="18" r=".6" />
              <circle cx="34" cy="45" r=".55" /><circle cx="55" cy="46" r=".5" /><circle cx="9" cy="37" r=".7" />
              <circle cx="28" cy="70" r=".55" /><circle cx="68" cy="60" r=".45" />
            </g>
          </pattern>

          {/* 山体、岸石既是渐染底形，也是罩染的裁剪范围。 */}
          <path id="ib-ridge-distant" d={DISTANT_RIDGE} />
          <path id="ib-ridge-far" d={FAR_RIDGE} />
          <path id="ib-ridge-mid" d={MID_RIDGE} />
          <path id="ib-left-bank" d={LEFT_BANK} />
          <path id="ib-right-bank" d={RIGHT_BANK} />
          <clipPath id="ib-clip-left"><path d={LEFT_BANK} /></clipPath>
          <clipPath id="ib-clip-right"><path d={RIGHT_BANK} /></clipPath>

          <g id="ib-cloud">
            <path className="ib-cloud-back" d="M-102 28C-130 27-142 7-126-8C-116-17-100-17-88-10C-83-43-46-55-18-33C-2-58 35-57 53-32C70-45 99-37 108-15C122-26 147-18 153 0C159 19 139 29 115 27Z" />
            <path className="ib-cloud-body" d="M-110 20C-135 19-140 4-123-10C-107-23-92-15-85-3C-79-34-43-43-20-25C-5-48 31-48 49-26C66-38 95-29 104-10C120-22 146-15 151 1C158 17 141 25 118 22C73 28 5 27-53 26C-79 26-97 24-110 20Z" />
            <path className="ib-cloud-belly" d="M-84 16C-43 12-12 18 21 15C54 12 82 15 112 17C82 25 48 23 15 23C-23 24-55 23-84 20Z" />
          </g>

          <g id="ib-crane">
            <path className="ib-crane-wing-back" d="M-2-4C-18-19-32-28-49-32C-34-21-20-9-9 4Z" />
            <path className="ib-crane-wing-tip" d="M-27-19C-36-26-43-30-50-33C-44-26-37-21-29-17Z" />
            <path className="ib-crane-tail" d="M-15 1L-35 7L-29 11L-10 7Z" />
            <path className="ib-crane-body" d="M-20 3C-11-6 2-7 14-4L33-13C37-15 42-14 44-12C42-9 38-7 33-7L20 4C9 13-9 13-20 3Z" />
            <path className="ib-crane-wing-front" d="M0-1C10-16 25-25 47-25C32-19 20-10 9 5Z" />
            <path className="ib-crane-wing-edge" d="M27-17C35-22 43-25 48-25C42-21 35-17 29-14Z" />
            <path className="ib-crane-red" d="M36-13C40-15 44-14 45-11C41-11 38-10 34-10Z" />
            <path className="ib-crane-legs" d="M5 9L17 22L24 22L25 24L16 25L2 11ZM-2 10L6 22L12 23L17 26L10 26L4 24L-7 12Z" />
          </g>

          {/* 老松：弯曲树干、层叠松盖，受光顶部与背光底部由渐变塑形。 */}
          <g id="ib-pine">
            <path className="ib-pine-trunk" d="M-4 0Q-7-16 0-28L3-44Q3-57 9-63Q9-51 8-39L12-25Q7-13 8 0Z" />
            <path className="ib-pine-festoon" d="M6-59C-4-65-17-62-25-54C-18-48-8-46 1-48C5-39 14-35 27-37C23-45 17-50 9-51Z" />
            <path className="ib-pine-festoon ib-pine-mid" d="M1-45C-11-51-26-45-35-36C-24-30-11-29 0-32C7-24 22-22 36-27C30-36 17-41 5-40Z" />
            <path className="ib-pine-festoon" d="M-2-29C-13-34-25-28-35-19C-23-13-11-14-1-17C7-10 22-11 35-19C27-25 12-28-2-29Z" />
            <path className="ib-pine-rim" d="M2-61C-7-61-15-58-20-55C-13-59-5-60 3-59C7-50 16-46 25-46C16-47 8-52 6-59Z" />
            <path className="ib-pine-rim" d="M-5-43C-15-43-23-40-29-37C-20-40-12-41-3-40C4-34 14-31 25-31C15-32 5-36-1-42Z" />
          </g>

          <g id="ib-bamboo">
            <path className="ib-bamboo-stem" d="M0 220C3 170-3 120 4 77L8 6L12 8L11 82C9 129 11 171 8 220Z" />
            <path className="ib-bamboo-stem" d="M19 220C16 180 22 151 25 116L29 68L33 72L30 120C27 160 27 186 28 220Z" />
            <path className="ib-bamboo-stem ib-bamboo-stem-dim" d="M-13 220C-15 181-12 150-10 120L-8 91L-4 94L-6 125C-8 160-9 188-8 220Z" />
            <path className="ib-bamboo-node" d="M3 177H12V181H3ZM1 128H11V132H1ZM4 79H13V83H4ZM24 169H33V173H24ZM23 126H32V130H23ZM-8 164H0V168H-8Z" />
            <path className="ib-leaf" d="M5 86C-20 73-42 70-63 76C-39 88-17 94 5 94Z" />
            <path className="ib-leaf ib-leaf-gold" d="M6 84C4 58-4 36-22 23C-18 48-6 72 6 90Z" />
            <path className="ib-leaf" d="M9 98C31 81 51 74 72 75C51 87 31 97 9 104Z" />
            <path className="ib-leaf ib-leaf-gold" d="M10 79C25 57 45 43 67 40C48 54 29 70 14 86Z" />
            <path className="ib-leaf" d="M26 108C46 112 63 128 71 148C52 137 37 124 24 113Z" />
            <path className="ib-leaf ib-leaf-gold" d="M-7 134C-26 120-45 116-61 121C-42 131-24 138-7 141Z" />
            <path className="ib-leaf" d="M-8 151C-25 151-38 162-43 177C-27 170-16 161-6 156Z" />
            <path className="ib-leaf ib-leaf-gold" d="M29 136C45 128 60 129 73 138C58 140 43 141 28 143Z" />
            <path className="ib-leaf" d="M3 62C-8 42-8 25-2 12C5 28 8 46 7 64Z" />
          </g>

          <g id="ib-blossom">
            {[0, 72, 144, 216, 288].map((angle) => (
              <path key={angle} className="ib-petal" transform={`rotate(${angle})`} d="M0-1C-4.7-4.3-5.4-10.2-1.7-13.7C0-15 0-15 1.7-13.7C5.4-10.2 4.7-4.3 0-1Z" />
            ))}
            <circle r="1.8" className="ib-blossom-heart" />
          </g>

          <g id="ib-pagoda">
            <path className="ib-pagoda-base" d="M-27 0H27L22-7H-22Z" />
            {PAGODA_TIERS.map((tier, index) => (
              <g key={tier.roofY}>
                <rect x={-tier.wallHalf} y={tier.wallBottom} width={tier.wallHalf * 2} height={tier.wallTop - tier.wallBottom} className="ib-pagoda-wall" />
                <rect x={0} y={tier.wallBottom} width={tier.wallHalf} height={tier.wallTop - tier.wallBottom} className="ib-pagoda-wall-shade" />
                <rect x={-2} y={tier.wallBottom + (tier.wallTop - tier.wallBottom - 6) / 2} width={4} height={6} className="ib-pagoda-window" />
                <path d={roofPath(tier.roofY, tier.roofHalf)} className="ib-pagoda-roof" />
                {index === 3 ? <path className="ib-pagoda-spire" d="M-2-73H2V-82H4L0-96L-4-82H-2Z" /> : null}
              </g>
            ))}
            <circle cx="0" cy="-82" r="2.8" className="ib-pagoda-orb" />
          </g>

          <g id="ib-boat">
            <path className="ib-boat-pole" d="M39-2L61-38L64-36L42 1Z" />
            <path className="ib-boat-figure" d="M30 0C29-9 31-15 35-17C39-15 41-8 40 0Z" />
            <path className="ib-boat-canopy" d="M-25 0C-21-17-10-27 3-27C16-26 25-14 26 0Z" />
            <path className="ib-boat-canopy-light" d="M-20 0C-17-11-10-19-2-22C7-21 14-13 17 0Z" />
            <path className="ib-boat-hull" d="M-47 0C-28 6-4 7 16 5C27 4 37 1 49-5L37 14C19 20-4 21-26 14C-35 10-42 6-47 0Z" />
            <path className="ib-boat-hull-light" d="M-40 3C-14 9 14 8 40 0C16 12-14 14-35 9Z" />
            <path className="ib-boat-reflection" d="M-34 25C-11 31 14 30 35 24C13 28-11 29-34 25Z" />
          </g>
        </defs>

        {/* 宣纸底与一枚哑光朱日；日轮不画高光，让它退在远山之后。 */}
        <rect width="1440" height="900" fill="url(#ib-sky-fill)" />
        <rect width="1440" height="900" fill="url(#ib-paper-grain)" className="ib-grain-field" />
        <circle cx="1156" cy="642" r="164" fill="url(#ib-halo-fill)" />
        <circle cx="1156" cy="642" r="45" fill="url(#ib-sun-fill)" className="ib-sun-disc" />

        {/* 梅枝只在右上出现一次，花簇留在状态行上方。 */}
        <g className="ib-plum" transform="translate(26 -48)">
          <path className="ib-plum-branch" d="M1456 120C1424 118 1400 108 1370 106C1338 104 1312 114 1288 140C1305 121 1325 114 1348 116C1340 98 1318 87 1296 74C1318 81 1345 92 1360 113C1390 116 1422 124 1456 129Z" />
          <path className="ib-plum-branch" d="M1360 113C1342 125 1324 135 1300 144C1322 142 1346 131 1367 116Z" />
          <path className="ib-plum-branch" d="M1416 118C1407 101 1400 87 1402 71C1409 83 1418 100 1426 120Z" />
          <path className="ib-plum-branch" d="M1384 115C1365 110 1348 105 1332 105C1348 102 1366 106 1388 112Z" />
          <path className="ib-plum-branch" d="M1380 146C1398 147 1414 156 1430 172C1412 162 1394 157 1378 154Z" />
          <g>
            <use href="#ib-blossom" transform="translate(1320 108) scale(1.12)" />
            <use href="#ib-blossom" transform="translate(1292 139) scale(.94)" />
            <use href="#ib-blossom" transform="translate(1354 100) scale(.78)" />
            <use href="#ib-blossom" transform="translate(1392 99) scale(1)" />
            <use href="#ib-blossom" transform="translate(1382 155) scale(.86)" />
            <use href="#ib-blossom" transform="translate(1417 113) scale(.74)" />
          </g>
        </g>

        <g className="ib-clouds">
          <use href="#ib-cloud" transform="translate(370 493) scale(.41)" />
          <use href="#ib-cloud" transform="translate(803 463) scale(.3)" />
        </g>
        <g className="ib-cranes">
          <use href="#ib-crane" transform="translate(876 572) scale(.45)" />
          <use href="#ib-crane" transform="translate(1224 540) scale(.34) scale(-1 1)" />
        </g>

        {/* 一层淡远山，只有由青入白的湿润水色。 */}
        <use href="#ib-ridge-distant" className="ib-ridge-distant" />
        <path className="ib-mist ib-mist-high" d="M-70 654C145 629 330 674 520 653C730 630 872 608 1076 632C1240 651 1364 649 1510 619V682C1308 701 1174 685 1016 674C796 658 628 692 412 692C238 692 76 680-70 698Z" fill="url(#ib-mist-fill)" />

        {/* 主峰：同一段山形叠三层连续渐变——青色底、左暗右亮的日照面与峰顶暖染；没有内部折面接缝。 */}
        <g className="ib-far">
          <use href="#ib-ridge-far" className="ib-ridge-far" />
          <use href="#ib-ridge-far" className="ib-ridge-sun" />
          <use href="#ib-ridge-far" className="ib-ridge-warm" />
        </g>
        <path className="ib-mist ib-mist-mid" d="M-60 706C160 682 364 722 580 707C778 693 914 669 1106 686C1270 701 1380 699 1510 674V735C1332 753 1192 740 1020 729C828 716 648 752 438 750C256 748 84 736-60 752Z" fill="url(#ib-mist-fill)" />

        {/* 中景只留一层连续低坡，坡脚用一条低雾与水面隔开。 */}
        <use href="#ib-ridge-mid" className="ib-ridge-mid" />
        <path className="ib-mist ib-mist-low" d="M-40 779C163 757 361 775 573 772C781 769 935 742 1111 753C1246 761 1366 770 1494 755V801C1281 812 1168 792 1016 787C802 781 645 805 428 799C260 794 106 796-40 807Z" fill="url(#ib-mist-fill)" />

        {/* 湖面：日光只落成几抹横向碎金，水纹不描边。 */}
        <rect x="0" y="758" width="1440" height="142" fill="url(#ib-water-fill)" className="ib-water" />
        <g className="ib-reflections">
          <path d="M1109 784C1136 780 1163 781 1187 784C1175 791 1123 791 1109 784Z" fill="url(#ib-reflection-fill)" />
          <path d="M1090 802C1128 797 1169 798 1201 802C1170 811 1120 811 1090 802Z" fill="url(#ib-reflection-fill)" />
          <path d="M1121 823C1147 819 1172 820 1193 823C1170 830 1144 830 1121 823Z" fill="url(#ib-reflection-fill)" />
        </g>
        <g className="ib-waves">
          <path d="M318 842C381 835 440 835 496 842C443 846 374 847 318 845Z" />
          <path className="ib-wave-gold" d="M774 829C819 823 865 823 909 829C863 833 818 834 774 832Z" />
          <path d="M616 860C695 851 776 851 848 860C777 866 694 866 616 863Z" />
          <path className="ib-wave-gold" d="M1006 853C1044 848 1082 849 1118 853C1082 858 1044 858 1006 856Z" />
          <path d="M972 890C1018 884 1064 885 1105 890C1062 895 1017 895 972 892Z" />
          <path className="ib-wave-gold" d="M635 897C674 893 711 893 749 897C711 901 674 901 635 899Z" />
        </g>

        {/* 两岸以连续坡面出现：背部墨青，受光处是沿岩势展开的水色带。 */}
        <g className="ib-bank-left">
          <use href="#ib-left-bank" className="ib-bank" />
          <g clipPath="url(#ib-clip-left)">
            <path className="ib-shoal" d="M0 882C90 856 194 836 288 821C352 811 409 790 461 772C424 797 368 821 308 839C202 870 100 884 0 899Z" fill="url(#ib-shoal-fill)" />
            <path className="ib-bank-rim" d="M0 844C70 823 150 802 220 808C270 813 310 794 360 768C418 742 474 740 523 762C472 751 420 756 367 781C310 811 268 830 215 826C145 822 71 847 0 872Z" fill="url(#ib-ridge-rim-fill)" />
          </g>
        </g>
        <g className="ib-bank-right">
          <use href="#ib-right-bank" className="ib-bank" />
          <g clipPath="url(#ib-clip-right)">
            <path className="ib-shoal" d="M1440 804C1392 804 1348 791 1309 770C1274 752 1239 754 1205 775C1168 798 1120 808 1073 820C1134 807 1188 805 1223 785C1250 770 1284 764 1318 776C1350 790 1395 809 1440 815Z" fill="url(#ib-shoal-fill)" />
            <path className="ib-bank-rim" d="M1440 768C1418 769 1397 762 1371 750C1343 736 1319 741 1299 752C1264 771 1234 783 1196 790C1252 783 1288 776 1312 759C1332 745 1353 749 1379 763C1401 773 1421 779 1440 780Z" fill="url(#ib-ridge-rim-fill)" />
          </g>
        </g>

        {/* 近景：松、竹、小塔与轻舟各居一侧；尺度压小，不与正文抢读数。 */}
        <g className="ib-pines">
          <use href="#ib-pine" transform="translate(522 778) scale(.72)" />
          <use href="#ib-pine" transform="translate(412 800) scale(.49)" />
          <use href="#ib-pine" transform="translate(232 834) scale(.51)" />
          <use href="#ib-pine" transform="translate(1367 768) scale(.66) scale(-1 1)" />
        </g>
        <use href="#ib-bamboo" transform="translate(1406 681) scale(.96)" className="ib-bamboo-right" />
        <use href="#ib-bamboo" transform="translate(242 694) scale(-.72 .81)" className="ib-bamboo-left" />
        <use href="#ib-pagoda" transform="translate(1274 812) scale(.9)" className="ib-pagoda-art" />
        <use href="#ib-boat" transform="translate(897 832) scale(.8)" className="ib-boat-art" />
        <g className="ib-clouds-low">
          <use href="#ib-cloud" transform="translate(1060 611) scale(.27)" />
        </g>

        {/* 宣纸水汽托住页脚，水色在最底部收进夜色。 */}
        <rect x="0" y="776" width="1440" height="124" fill="url(#ib-veil-fill)" className="ib-veil" />
      </svg>
    </div>
  )
})
