#!/usr/bin/env node
// Generates a printable PDF of station QR codes.
//
// Each QR encodes the permanent report URL  https://<host>/s/{n}  and is clearly
// labeled with its station number. Output is a labeled grid, several per page,
// ready to print, cut, and tape to each station.
//
// Usage:
//   node scripts/generate-qr.mjs --base-url https://report.yourdomain.com --count 100
//   node scripts/generate-qr.mjs --base-url https://report.yourdomain.com --csv ./stations.csv
//
// Options:
//   --base-url <url>   Required. Origin the QR points at (no trailing /s). e.g.
//                      https://report.yourdomain.com
//   --count <n>        Generate stations 1..n. Default 100. Ignored if --csv set.
//   --csv <path>       Read station numbers from a CSV (published Sheet export).
//                      Uses the "Station #"-style column; falls back to column 1.
//   --out <path>       Output PDF path. Default ./station-qrcodes.pdf
//   --cols <n>         QR codes per row. Default 3.
//   --rows <n>         QR rows per page. Default 4.
//   --title <text>     Header printed on each page. Default "Retro Game Museum".

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import QRCode from "qrcode";
import PDFDocument from "pdfkit";

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

// Minimal CSV reader for station numbers. Handles quotes and picks the column
// whose header looks like a station number, else the first column.
function readStationsFromCsv(csvPath) {
  const text = fs.readFileSync(csvPath, "utf8").replace(/^﻿/, "");
  const rows = [];
  let field = "";
  let row = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = ""; rows.push(row); row = [];
    } else field += c;
  }
  if (field !== "" || row.length > 0) { row.push(field); rows.push(row); }

  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (nonEmpty.length === 0) return [];

  const headers = nonEmpty[0].map((h) => h.trim().toLowerCase());
  let col = headers.findIndex((h) => h.includes("station") || h === "#");
  if (col === -1) col = 0;

  const seen = new Set();
  const stations = [];
  for (let i = 1; i < nonEmpty.length; i++) {
    const raw = (nonEmpty[i][col] ?? "").trim();
    const m = raw.match(/\d+/);
    if (!m) continue;
    const n = String(parseInt(m[0], 10));
    if (!seen.has(n)) { seen.add(n); stations.push(n); }
  }
  return stations;
}

async function main() {
  const args = parseArgs(process.argv);

  const baseUrl = args["base-url"];
  if (!baseUrl || baseUrl === true) {
    console.error(
      "Error: --base-url is required, e.g. --base-url https://report.yourdomain.com",
    );
    process.exit(1);
  }
  const origin = String(baseUrl).replace(/\/+$/, "");

  let stations;
  if (args.csv) {
    stations = readStationsFromCsv(String(args.csv));
    if (stations.length === 0) {
      console.error(`Error: no station numbers found in ${args.csv}`);
      process.exit(1);
    }
  } else {
    const count = parseInt(args.count ?? "100", 10);
    stations = Array.from({ length: count }, (_, i) => String(i + 1));
  }

  const outPath = String(args.out ?? "station-qrcodes.pdf");
  const cols = Math.max(1, parseInt(args.cols ?? "3", 10));
  const rows = Math.max(1, parseInt(args.rows ?? "4", 10));
  const title = String(args.title ?? "Retro Game Museum");
  const perPage = cols * rows;

  const doc = new PDFDocument({ size: "LETTER", margin: 36 });
  const outStream = fs.createWriteStream(outPath);
  doc.pipe(outStream);

  const pageW = doc.page.width;
  const margin = doc.page.margins.left;
  const headerH = 28;
  const usableW = pageW - margin * 2;
  const cellW = usableW / cols;

  for (let idx = 0; idx < stations.length; idx++) {
    const posInPage = idx % perPage;
    if (idx > 0 && posInPage === 0) doc.addPage();

    if (posInPage === 0) {
      doc
        .fontSize(16)
        .fillColor("#111111")
        .text(title + " — Station QR Codes", margin, margin, {
          width: usableW,
          align: "center",
        });
    }

    const gridTop = margin + headerH;
    const usableH = doc.page.height - gridTop - margin;
    const cellH = usableH / rows;

    const col = posInPage % cols;
    const rowIdx = Math.floor(posInPage / cols);
    const x = margin + col * cellW;
    const y = gridTop + rowIdx * cellH;

    const station = stations[idx];
    const target = `${origin}/s/${station}`;

    // Render the QR as a PNG data URL, then embed it.
    const qrSize = Math.min(cellW, cellH) - 44;
    const dataUrl = await QRCode.toDataURL(target, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: Math.round(qrSize * 2), // 2x for crisp print
    });
    const pngBuffer = Buffer.from(dataUrl.split(",")[1], "base64");

    const qrX = x + (cellW - qrSize) / 2;
    const qrY = y + 6;
    doc.image(pngBuffer, qrX, qrY, { width: qrSize, height: qrSize });

    doc
      .fontSize(15)
      .fillColor("#111111")
      .text(`Station ${station}`, x, qrY + qrSize + 6, {
        width: cellW,
        align: "center",
      });
    doc
      .fontSize(7)
      .fillColor("#666666")
      .text(target, x, qrY + qrSize + 24, { width: cellW, align: "center" });
  }

  doc.end();

  await new Promise((resolve, reject) => {
    outStream.on("finish", resolve);
    outStream.on("error", reject);
  });

  console.log(
    `Wrote ${stations.length} QR code(s) to ${path.resolve(outPath)} ` +
      `(${cols}×${rows} per page, pointing at ${origin}/s/{n}).`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
