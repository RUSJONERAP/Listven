import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync } from "node:fs";
const icon = readFileSync("assets/Listven.png").toString("base64");
for (const dark of [false, true]) {
  const [a, b, ink, muted, leaf, sun] = dark
    ? ["#102e29", "#235047", "#fbf6e6", "#bfd5c7", "#92bea4", "#ffd788"]
    : ["#f9f7eb", "#d5e8d9", "#143e33", "#446759", "#407357", "#efbc5e"];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1920" height="496" viewBox="0 0 960 248">
 <defs>
 <linearGradient id="bg" x2="1" y2=".25"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
 <linearGradient id="blade" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${dark ? "#accbae" : "#6a9778"}"/><stop offset="1" stop-color="${dark ? "#568f79" : "#194e41"}"/></linearGradient>
 <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sun}"/><stop offset="1" stop-color="${sun}" stop-opacity=".22"/></linearGradient>
 <clipPath id="bound"><rect width="960" height="248" rx="26"/></clipPath>
 </defs>
 <g clip-path="url(#bound)">
 <rect width="960" height="248" fill="url(#bg)"/>
 <circle cx="715" cy="118" r="76" fill="url(#sky)" opacity=".88"/>
 <path d="M340 285 Q540 233 684 154T990 119V280" fill="${b}"/>
 <path d="M457 265C628 223 726 224 802 173S919 152 990 139V265" fill="${leaf}" opacity=".16"/>
 <path d="M516 280Q760 226 980 167V280" fill="${leaf}" opacity=".2"/>
 <g fill="url(#blade)" transform="translate(65 14) scale(.92)">
 <path d="M953 268C897 168 829 113 710 89C833 108 904 171 961 265Z"/>
 ${[
   [
     "M737 95C701 97 674 79 643 50C687 52 726 59 737 95Z",
     "M737 95Q688 76 643 50Z",
   ],
   [
     "M769 105C749 76 753 51 715 17C766 31 787 72 769 105Z",
     "M769 105Q759 57 715 17Z",
   ],
   [
     "M794 114C754 108 726 152 661 149C710 177 767 149 794 114Z",
     "M794 114Q731 147 661 149Z",
   ],
   [
     "M836 136C811 95 830 58 797 9C852 36 866 95 836 134Z",
     "M836 134Q837 62 797 9Z",
   ],
   [
     "M869 159C815 130 786 198 702 203C769 231 822 180 869 157Z",
     "M869 157Q777 205 702 203Z",
   ],
   [
     "M903 192C867 144 910 93 888 31C944 91 926 155 903 190Z",
     "M903 190Q908 91 888 31Z",
   ],
   [
     "M928 223C885 186 858 218 796 244C855 253 890 221 928 223Z",
     "M928 223Q874 214 796 244Z",
   ],
 ]
   .map(
     ([outline, fold]) =>
       `<path d="${outline}"/><path d="${fold}" fill="${b}" opacity=".18"/>`,
   )
   .join("")}
 </g>
 <image x="54" y="49" width="150" height="150" xlink:href="data:image/png;base64,${icon}"/>
 <text x="233" y="132" font-family="Segoe UI" font-size="79" font-weight="700" letter-spacing="-3.3" fill="${ink}">Listven</text>
 <text x="238" y="174" font-family="Segoe UI" font-size="24" fill="${muted}">Заметки для Windows</text>
 </g>
 </svg>`;
  const result = new Resvg(svg).render();
  writeFileSync(
    "docs/brand/" + (dark ? "dark" : "light") + ".png",
    result.asPng(),
  );
}
