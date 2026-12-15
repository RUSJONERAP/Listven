import sharp from "sharp";
import { writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { readFileSync } from "node:fs";

// Normalize the tile to the optical centre and keep its exterior transparent.
const mask = Buffer.from(
  `<svg width="1254" height="1254" xmlns="http://www.w3.org/2000/svg"><path fill="white" d="M355 61H889 C1079 61 1201 184 1201 367 V909 C1201 1099 1077 1216 890 1216 H356 C168 1216 45 1097 45 909 V367 C45 181 168 61 355 61Z"/></svg>`,
);
const tile = await sharp("assets/Listven-source.png")
  .composite([{ input: mask, blend: "dest-in" }])
  .png()
  .toBuffer();
const master = await sharp(tile)
  .extract({ left: 21, top: 37, width: 1204, height: 1204 })
  .png()
  .toBuffer();
const small = new Resvg(readFileSync("assets/Listven-small.svg"))
  .render()
  .asPng();
const png = (size) =>
  sharp(size <= 32 ? small : master)
    .resize(size, size, { kernel: sharp.kernel.lanczos3 })
    .png()
    .toBuffer();
writeFileSync("assets/Listven.png", await png(1024));
const sizes = [16, 20, 24, 28, 32, 40, 48, 56, 64, 72, 80, 96, 128, 256];
const header = Buffer.alloc(6 + sizes.length * 16);
header[2] = 1;
header[4] = sizes.length;
let offset = header.length;
const images = await Promise.all(sizes.map(png));
images.forEach((img, i) => {
  const size = sizes[i],
    p = 6 + i * 16;
  header[p] = header[p + 1] = size % 256;
  header[p + 4] = 1;
  header[p + 6] = 32;
  header.writeUInt32LE(img.length, p + 8);
  header.writeUInt32LE(offset, p + 12);
  offset += img.length;
});
writeFileSync("desktop/Listven.ico", Buffer.concat([header, ...images]));
const cells = [16, 24, 32, 48, 64, 128, 256];
const row = async (background) => {
  let x = 20;
  const entries = cells.map((size) => {
    const entry = {
      input: images[sizes.indexOf(size)],
      left: x,
      top: Math.round((284 - size) / 2),
    };
    x += size + 20;
    return entry;
  });
  return sharp({ create: { width: x, height: 284, channels: 4, background } })
    .composite(entries)
    .png()
    .toBuffer();
};
const light = await row("#fafafc"),
  dark = await row("#202124");
const { width } = await sharp(light).metadata();
await sharp({ create: { width, height: 568, channels: 4, background: "#fff" } })
  .composite([
    { input: light, left: 0, top: 0 },
    { input: dark, left: 0, top: 284 },
  ])
  .png()
  .toFile("docs/icon-sizes.png");
