// assets-src/ の元データから配信用の軽量アセットを生成する。
// 元データを差し替えたときだけ `npm run assets` で再実行する(ビルド時には走らない)。
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// sharp は next の依存として入っている
const sharp = createRequire(import.meta.url)("sharp");
const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
for (const dir of ["src/assets", "public/intensity", "public/icons"]) mkdirSync(dir, { recursive: true });

// 区域境界: 隣接ポリゴンの共有辺を保ったまま間引き、座標は約100m精度に丸める
execFileSync(
  "npx",
  [
    "-y", "mapshaper@0.6.102", "assets-src/zone.geojson",
    "-simplify", "10%", "keep-shapes",
    "-filter-fields", "code,name",
    "-o", "src/assets/zone.geojson", "precision=0.001",
  ],
  { stdio: "inherit" }
);

// 観測点: 地図で使う [名前, 緯度, 経度, 区域コード] だけを残す
const stations = JSON.parse(readFileSync("assets-src/JMAstations.json", "utf8"));
writeFileSync(
  "src/assets/stations.json",
  JSON.stringify(stations.map((s) => [s.name, Number(s.lat), Number(s.lon), s.area.code]))
);

// マーカー: 表示サイズ(24px / 40px)の3倍
for (const file of readdirSync("assets-src/intensity")) {
  await sharp(`assets-src/intensity/${file}`).resize(72).png({ palette: true }).toFile(`public/intensity/${file}`);
}
await sharp("assets-src/epicenter.png").resize(120).png({ palette: true }).toFile("public/epicenter.png");

// PWA アイコン: icon.svg のグリフをテーマ色の背景に載せる。maskable は安全領域(中央80%)に収める
const glyph = readFileSync("icon.svg", "utf8").match(/<path[\s\S]*<\/svg>/)[0].replace("</svg>", "").replace(/fill="#000000"/g, `fill="#22d3ee"`);
const icon = (size, ratio, radius) => {
  const scale = (size * ratio) / 24;
  const offset = (size - 24 * scale) / 2;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
      `<rect width="${size}" height="${size}" rx="${size * radius}" fill="#0a0c10"/>` +
      `<g transform="translate(${offset} ${offset}) scale(${scale})">${glyph}</g></svg>`
  );
};
await sharp(icon(192, 0.68, 0.2)).png({ palette: true }).toFile("public/icons/icon-192.png");
await sharp(icon(512, 0.68, 0.2)).png({ palette: true }).toFile("public/icons/icon-512.png");
await sharp(icon(512, 0.54, 0)).png({ palette: true }).toFile("public/icons/icon-maskable-512.png");
await sharp(icon(180, 0.62, 0)).png({ palette: true }).toFile("public/icons/apple-touch-icon.png");
