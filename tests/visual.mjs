import sharp from "sharp";
import assert from "node:assert/strict";
// Same device scale, Windows theme, WebView2 version and fixtures as the 0.2.2 run.
for (const theme of ["light", "dark"]) {
  const read = (p) =>
    sharp(p).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const a = await read("docs/baseline/" + theme + ".png"),
    b = await read("docs/" + theme + ".png");
  const { width, height } = a.info;
  assert.ok(
    Math.abs(width - b.info.width) <= 2 &&
      Math.abs(height - b.info.height) <= 2,
    JSON.stringify(b.info),
  );
  let different = 0;
  for (let y = 0; y < Math.min(height, b.info.height); y++)
    for (let x = 0; x < Math.min(width, b.info.width); x++) {
      const i = 3 * (y * width + x),
        j = 3 * (y * b.info.width + x);
      if ([0, 1, 2].some((c) => Math.abs(a.data[i + c] - b.data[j + c]) > 20))
        different++;
    }
  const ratio = different / (width * height);
  console.log(
    theme,
    b.info.width,
    b.info.height,
    (100 * ratio).toFixed(3) + "% different, includes date and time",
  );
  assert.ok(ratio < 0.015, "Inspect unexpected visual differences");
}
