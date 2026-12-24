// Makes every icon file, and the README's banner, from the drawings in assets/.
// Run `npm run icons` after changing assets/icon.svg, icon-small.svg or banner.html.
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { webkit } from "@playwright/test";

const root = fileURLToPath(new URL("..", import.meta.url));
const icons = join(root, "src-tauri/icons");
const iosIcons = join(
  root,
  "src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset",
);
const temp = mkdtempSync(join(tmpdir(), "tododay-icons-"));

/** Up to this many pixels, the simpler drawing is clearer */
const SMALL = 32;

const CANVAS = 1024;

// How much of the canvas the pad takes up, and how round it is. macOS puts an
// icon on a grey plate if it isn't its usual shape and size, and iOS cuts out
// the shape itself
const SHAPES = {
  mac: { size: 824, radius: 185 },
  other: { size: 960, radius: 185 },
  ios: { size: CANVAS, radius: 0 },
};

const browser = await webkit.launch();

const render = async (drawing, shape, width, options) => {
  const size = (SHAPES[shape].size / CANVAS) * width;
  const radius = (SHAPES[shape].radius / CANVAS) * width;
  const svg = readFileSync(join(root, "assets", drawing)).toString("base64");
  const page = await browser.newPage({
    viewport: { width, height: width },
  });
  await page.setContent(
    `<body style="margin:0;display:grid;place-items:center;height:${width}px">
      <img src="data:image/svg+xml;base64,${svg}"
        style="width:${size}px;height:${size}px;border-radius:${radius}px">`,
  );
  await page.locator("img").evaluate((img) => img.decode());
  const png = await page.screenshot(options);
  await page.close();

  return png;
};

/** Runs `tauri icon` on a drawing, and returns the folder of files it made */
const makeSet = async (drawing, shape) => {
  const output = join(temp, `${shape}-${drawing}`);
  const source = `${output}.png`;
  writeFileSync(
    source,
    await render(drawing, shape, CANVAS, { omitBackground: true }),
  );

  execFileSync(
    process.execPath,
    [
      join(root, "node_modules/@tauri-apps/cli/tauri.js"),
      "icon",
      source,
      "--output",
      output,
    ],
    { cwd: root, stdio: ["ignore", "ignore", "pipe"] },
  );

  return output;
};

/** The same picture as a PNG without a transparency channel */
const makeOpaque = async (png, width) => {
  const page = await browser.newPage();
  const pixels = await page.evaluate(
    async ({ src, width }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = width;
      const context = canvas.getContext("2d");
      context.drawImage(img, 0, 0);
      return Array.from(context.getImageData(0, 0, width, width).data);
    },
    { src: `data:image/png;base64,${png.toString("base64")}`, width },
  );
  await page.close();

  // Each row starts with its filter: 1 stores the difference from the left
  const rows = Buffer.alloc(width * (1 + width * 3));
  for (let y = 0, at = 0; y < width; y++) {
    rows[at++] = 1;
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 3; channel++) {
        const i = (y * width + x) * 4 + channel;
        rows[at++] = pixels[i] - (x > 0 ? pixels[i - 4] : 0);
      }
    }
  }

  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const result = Buffer.alloc(body.length + 8);
    result.writeUInt32BE(data.length, 0);
    body.copy(result, 4);
    result.writeUInt32BE(crc32(body), body.length + 4);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(width, 4);
  header[8] = 8; // bits per channel
  header[9] = 2; // red, green and blue only

  return Buffer.concat([
    png.subarray(0, 8),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

const getPngWidth = (png) => png.readUInt32BE(16);

/** An .ico has a list of pictures: take the small ones from `small` */
const mergeIco = (full, small) => {
  const read = (ico) =>
    Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
      const entry = Buffer.from(ico.subarray(6 + i * 16, 22 + i * 16));
      const start = entry.readUInt32LE(12);
      const data = ico.subarray(start, start + entry.readUInt32LE(8));
      return { data, entry, width: entry[0] || 256 };
    });
  const smallPictures = read(small);
  const pictures = read(full).map((picture) =>
    picture.width <= SMALL
      ? smallPictures.find(({ width }) => width === picture.width)
      : picture,
  );

  let offset = 6 + pictures.length * 16;
  for (const { data, entry } of pictures) {
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
  }

  return Buffer.concat([
    full.subarray(0, 6),
    ...pictures.map(({ entry }) => entry),
    ...pictures.map(({ data }) => data),
  ]);
};

/** The pictures in an .icns that are 16 or 32 pixels wide, and their masks */
const SMALL_ICNS_TYPES = [
  "is32",
  "s8mk",
  "il32",
  "l8mk",
  "icp4",
  "icp5",
  "ic11",
];

/**
 * macOS 26 puts any icon that comes with its own small pictures on a grey plate
 * at those sizes, whatever their shape. Without them it scales down a larger one
 */
const removeSmallIcns = (icns) => {
  const chunks = [];
  for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) {
    if (!SMALL_ICNS_TYPES.includes(icns.toString("latin1", at, at + 4))) {
      chunks.push(icns.subarray(at, at + icns.readUInt32BE(at + 4)));
    }
  }
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write("icns", "latin1");
  header.writeUInt32BE(body.length + 8, 4);

  return Buffer.concat([header, body]);
};

try {
  const [mac, other, otherSmall] = await Promise.all([
    makeSet("icon.svg", "mac"),
    makeSet("icon.svg", "other"),
    makeSet("icon-small.svg", "other"),
  ]);

  // Only replace the files that the project has: `tauri icon` makes more
  for (const file of readdirSync(icons)) {
    if (file.endsWith(".png")) {
      const full = readFileSync(join(other, file));
      const isSmall = getPngWidth(full) <= SMALL;
      writeFileSync(
        join(icons, file),
        isSmall ? readFileSync(join(otherSmall, file)) : full,
      );
    }
  }
  const read = (folder, file) => readFileSync(join(folder, file));
  writeFileSync(
    join(icons, "icon.ico"),
    mergeIco(read(other, "icon.ico"), read(otherSmall, "icon.ico")),
  );
  writeFileSync(
    join(icons, "icon.icns"),
    removeSmallIcns(read(mac, "icon.icns")),
  );

  // The App Store turns down icons with transparency, which `tauri icon`
  // and screenshots have
  for (const file of readdirSync(iosIcons)) {
    if (file.endsWith(".png")) {
      const width = getPngWidth(read(iosIcons, file));
      const drawing = width <= SMALL ? "icon-small.svg" : "icon.svg";
      const png = await render(drawing, "ios", width);
      writeFileSync(join(iosIcons, file), await makeOpaque(png, width));
    }
  }
  writeFileSync(
    join(root, "assets/icon.png"),
    await render("icon.svg", "other", CANVAS, { omitBackground: true }),
  );

  const page = await browser.newPage({
    deviceScaleFactor: 2,
    viewport: { width: 1126, height: 216 },
  });
  await page.goto(pathToFileURL(join(root, "assets/banner.html")).href);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(root, "assets/banner.png") });
} finally {
  await browser.close();
  rmSync(temp, { recursive: true });
}
