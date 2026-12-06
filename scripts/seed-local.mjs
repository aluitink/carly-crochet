import { BlobServiceClient } from "@azure/storage-blob";
import { randomUUID } from "node:crypto";
import zlib from "node:zlib";

const conn = "UseDevelopmentStorage=true";
const svc = BlobServiceClient.fromConnectionString(conn);
const content = svc.getContainerClient("cms-content");
const media = svc.getContainerClient("cms-media");
await content.createIfNotExists();
await media.createIfNotExists();

// --- Minimal PNG generator (solid color with a simple pattern) ---
function crc32(buf) {
  let c, table = crc32.table;
  if (!table) {
    table = crc32.table = [];
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function makePng(width, height, r, g, b) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type: RGB
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 3);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 3;
      // simple diagonal stripe pattern for visual variety
      const stripe = ((x + y) % 40) < 20;
      raw[px] = stripe ? r : Math.min(255, r + 30);
      raw[px + 1] = stripe ? g : Math.min(255, g + 30);
      raw[px + 2] = stripe ? b : Math.min(255, b + 30);
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- Content data ---
const palettes = [
  [168, 206, 168], // sage
  [222, 180, 152], // clay
  [173, 216, 230], // coastal
  [100, 100, 140], // midnight
  [255, 218, 185], // peach
  [221, 160, 221], // lavender
  [255, 250, 205], // cream
  [144, 238, 144], // light green
];

const items = [
  { slug: "cozy-beanie", title: "Cozy Ribbed Beanie", summary: "A warm, stretchy beanie in soft merino blend.", description: "Hand-crocheted with a ribbed pattern for a snug, comfortable fit. Perfect for chilly autumn and winter days. Available in a range of earthy tones." },
  { slug: "chunky-throw-blanket", title: "Chunky Throw Blanket", summary: "An oversized, cozy throw in chunky cotton yarn.", description: "Made with thick cotton yarn and a simple garter stitch, this throw adds warmth and texture to any living room or bedroom." },
  { slug: "summer-bucket-hat", title: "Summer Bucket Hat", summary: "A lightweight, breathable bucket hat for sunny days.", description: "Crocheted with open-stitch cotton for maximum airflow. The adjustable strap keeps it secure on breezy days at the beach." },
  { slug: "amigurumi-bunny", title: "Amigurumi Bunny", summary: "An adorable hand-stitched bunny plushie.", description: "This sweet little bunny is crocheted piece by piece and stuffed with soft fiberfill. A perfect gift for any occasion." },
  { slug: "macrame-wall-hanging", title: "Macrame Wall Hanging", summary: "A boho-inspired wall hanging with natural cotton cord.", description: "Hand-knotted with 100% natural cotton cord, this piece brings a relaxed, bohemian feel to any space." },
  { slug: "granny-square-cushion", title: "Granny Square Cushion Cover", summary: "A colorful cushion cover made from classic granny squares.", description: "Each square is crocheted individually and joined for a vibrant, patchwork effect. Fits standard 18-inch cushion inserts." },
  { slug: "winter-mittens", title: "Winter Mittens", summary: "Fingerless mittens with a cozy thumb gusset.", description: "Designed for dexterity and warmth, these mittens feature a ribbed cuff and a soft fleece lining." },
  { slug: "baby-booties", title: "Baby Booties", summary: "Tiny, soft booties for newborns up to 6 months.", description: "Crocheted with hypoallergenic cotton yarn, these booties are gentle on baby's skin and easy to put on." },
  { slug: "tote-bag", title: "Everyday Tote Bag", summary: "A sturdy, roomy tote for errands and market runs.", description: "Made with durable cotton yarn and reinforced handles, this tote holds groceries, books, and more." },
  { slug: "shawl-wrap", title: "Lace Shawl Wrap", summary: "An elegant, lightweight shawl with delicate lace edging.", description: "A showpiece for special occasions, this shawl features intricate lace patterns and a graceful drape." },
];

const pages = [
  { slug: "about", title: "About Carly", body: "## Hello! I'm Carly.\n\nI've been crocheting for over fifteen years, starting with a simple beanie for my grandmother. What began as a hobby has grown into a passion for creating handmade, one-of-a-kind pieces.\n\nEvery item in my shop is crocheted by hand in my small studio, using quality yarns and time-honored techniques. I believe in slow, mindful making — each stitch is placed with care.\n\nThank you for supporting handmade and small-batch crafting!", showInMenu: true, menuOrder: 1 },
  { slug: "contact", title: "Get in Touch", body: "## Contact\n\nHave a question about an order or want to request a custom piece? I'd love to hear from you.\n\n**Email:** hello@carlycrochet.com\n\n**Response time:** Usually within 2 business days.\n\nFor custom orders, please include:\n- The item you're interested in\n- Your preferred color(s)\n- Any sizing details\n- Your deadline (if applicable)", showInMenu: true, menuOrder: 2 },
  { slug: "care-instructions", title: "Care Instructions", body: "## Caring for Your Crochet\n\n**Washing:**\n- Hand wash in cool water with mild detergent\n- Gently squeeze out water — do not wring\n- Reshape and lay flat to dry\n\n**Storage:**\n- Store in a cool, dry place\n- Avoid direct sunlight to prevent fading\n- Use cedar blocks in storage to deter moths\n\n**General tips:**\n- Spot clean when possible\n- For chunky yarns, a gentle machine wash on delicate cycle is acceptable\n- Block finished pieces to maintain shape", showInMenu: true, menuOrder: 3 },
];

const posts = [
  { slug: "why-i-crochet", title: "Why I Crochet", summary: "The story behind my love for this craft.", body: "## Why I Crochet\n\nCrochet found me on a rainy afternoon when I was twelve. My grandmother handed me a hook and a ball of yarn and said, \"Just make a square.\"\n\nThat square turned into a blanket. The blanket turned into a habit. The habit turned into a life.\n\nFifteen years later, I still feel that same quiet satisfaction when a new row appears, when a pattern clicks into place, when a finished piece holds the shape I imagined.\n\nCrochet is my meditation, my therapy, and my joy. And I get to share it with you.", date: "2025-11-15", imageId: null },
  { slug: "yarn-guide", title: "A Beginner's Guide to Choosing Yarn", summary: "Not sure which yarn to pick? Here's a simple guide.", body: "## Choosing Your Yarn\n\n**Weight matters.**\n- **Lace (0):** Delicate, for shawls and doilies\n- **Fingering (1):** Socks, baby items\n- **Sport (2):** Light garments\n- **DK (3):** Versatile — sweaters, hats\n- **Worsted (4):** The workhorse — blankets, amigurumi\n- **Bulky (5):** Chunky throws, quick projects\n- **Super Bulky (6):** Fast, cozy items\n\n**Fiber matters too.**\n- **Cotton:** Breathable, great for summer and baby items\n- **Wool:** Warm, springy, perfect for winter wear\n- **Acrylic:** Affordable, easy to care for\n- **Blends:** Best of both worlds\n\nStart with a mid-weight cotton or acrylic blend. It's forgiving, affordable, and works for most beginner patterns.", date: "2025-12-01", imageId: null },
  { slug: "holiday-gift-ideas", title: "5 Handmade Holiday Gift Ideas", summary: "Personal, thoughtful gifts that take hours, not days.", body: "## 5 Handmade Holiday Gift Ideas\n\n1. **Cozy Beanie** — Quick to make, universally loved\n2. **Amigurumi Animal** — A keepsake for kids and adults alike\n3. **Granny Square Coaster Set** — Practical and pretty\n4. **Baby Booties** — Adorable for new parents\n5. **Lace Bookmark** — A small, elegant touch for book lovers\n\nEach of these can be completed in a weekend or less. Pair them with a handwritten note and a ball of the same yarn, and you've got a gift that keeps on giving.", date: "2025-12-05", imageId: null },
];

// --- Upload images ---
const imageIds = [];
for (let i = 0; i < items.length; i++) {
  const [r, g, b] = palettes[i % palettes.length];
  const png = makePng(400, 300, r, g, b);
  const id = randomUUID();
  await media.getBlockBlobClient(id).uploadData(png, {
    blobHTTPHeaders: { blobContentType: "image/png" },
  });
  imageIds.push(id);
  console.log(`  image ${i + 1}/${items.length}: ${id}`);
}

// --- Upload catalog items ---
for (let i = 0; i < items.length; i++) {
  const item = items[i];
  const doc = {
    draft: { ...item, imageId: imageIds[i], imageIds: [imageIds[i]] },
    published: { ...item, imageId: imageIds[i], imageIds: [imageIds[i]] },
    publishedAt: new Date().toISOString(),
  };
  const body = JSON.stringify(doc);
  await content.getBlockBlobClient(`items/${item.slug}.json`).uploadData(Buffer.from(body), {
    blobHTTPHeaders: { blobContentType: "application/json" },
  });
  console.log(`  item: ${item.slug}`);
}

// --- Upload pages ---
for (const page of pages) {
  const doc = { draft: page, published: page, publishedAt: new Date().toISOString() };
  const body = JSON.stringify(doc);
  await content.getBlockBlobClient(`pages/${page.slug}.json`).uploadData(Buffer.from(body), {
    blobHTTPHeaders: { blobContentType: "application/json" },
  });
  console.log(`  page: ${page.slug}`);
}

// --- Upload posts ---
for (const post of posts) {
  const doc = { draft: post, published: post, publishedAt: new Date().toISOString() };
  const body = JSON.stringify(doc);
  await content.getBlockBlobClient(`posts/${post.slug}.json`).uploadData(Buffer.from(body), {
    blobHTTPHeaders: { blobContentType: "application/json" },
  });
  console.log(`  post: ${post.slug}`);
}

// --- Set theme ---
const theme = JSON.stringify({ palette: "sage" });
await content.getBlockBlobClient("settings/theme.json").uploadData(Buffer.from(theme), {
  blobHTTPHeaders: { blobContentType: "application/json" },
});
console.log("  theme: sage");

console.log("\nDone! Seeded:", items.length, "items,", pages.length, "pages,", posts.length, "posts,", imageIds.length, "images.");
