import JSZip from "jszip";

// Only visible sheet cell values are read. No macros, formulas or external links run.
export async function spreadsheet(file, limit) {
  const archive = await JSZip.loadAsync(await file.arrayBuffer());
  let remaining = 12000000;
  async function xml(path) {
    const entry = archive.file(path);
    if (!entry) throw Error("Missing worksheet data");
    const text = await new Promise((resolve, reject) => {
      let output = "";
      const stream = entry.internalStream("string");
      stream
        .on("data", (chunk) => {
          remaining -= chunk.length;
          if (remaining < 0) {
            stream.pause();
            reject(Error("Workbook exceeds the import limit"));
            return;
          }
          output += chunk;
        })
        .on("error", reject)
        .on("end", () => resolve(output))
        .resume();
    });
    if (/<!DOCTYPE/i.test(text)) throw Error("Unsupported workbook XML");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.querySelector("parsererror")) throw Error("Invalid worksheet XML");
    return doc;
  }
  const workbook = await xml("xl/workbook.xml");
  const links = await xml("xl/_rels/workbook.xml.rels");
  const shared = archive.file("xl/sharedStrings.xml")
    ? Array.from(
        (await xml("xl/sharedStrings.xml")).querySelectorAll("si"),
        (v) => v.textContent,
      )
    : [];
  let output = "",
    total = 0;
  for (const sheet of workbook.querySelectorAll("sheet")) {
    if ((sheet.getAttribute("state") || "visible") !== "visible") continue;
    const id = sheet.getAttribute("r:id");
    const rel = [...links.querySelectorAll("Relationship")].find(
      (r) => r.getAttribute("Id") === id,
    );
    const target = rel?.getAttribute("Target")?.replace(/^\/xl\//, "");
    if (
      !/^worksheets\/[^/]+\.xml$/.test(target) ||
      rel.getAttribute("TargetMode") === "External"
    )
      continue;
    if (++total > 100) throw Error("Choose up to 100 worksheets");
    const data = await xml("xl/" + target);
    const hidden = new Int32Array(16386);
    for (const col of data.querySelectorAll("cols col")) {
      if (!["1", "true"].includes(col.getAttribute("hidden"))) continue;
      const first = Number(col.getAttribute("min")),
        last = Number(col.getAttribute("max"));
      if (first >= 1 && last >= first && last <= 16384) {
        hidden[first]++;
        hidden[last + 1]--;
      }
    }
    for (let i = 1; i <= 16384; i++) hidden[i] += hidden[i - 1];
    let rows = "";
    for (const row of data.querySelectorAll("sheetData row")) {
      if (["1", "true"].includes(row.getAttribute("hidden"))) continue;
      let line = "";
      for (const cell of row.querySelectorAll("c")) {
        const letters = cell.getAttribute("r")?.match(/^[A-Z]{1,3}/)?.[0];
        if (!letters) continue;
        const index = [...letters].reduce(
          (n, ch) => n * 26 + ch.charCodeAt(0) - 64,
          0,
        );
        if (hidden[index]) continue;
        const t = cell.getAttribute("t");
        const raw = cell.querySelector("v")?.textContent;
        const value =
          t === "s"
            ? shared[Number(raw)]
            : t === "inlineStr"
              ? cell.querySelector("is")?.textContent
              : raw;
        if (!value) continue;
        line += (cell.getAttribute("r") || "") + ": " + value + "\t";
        if (line.length + rows.length + output.length > limit)
          throw Error("Select a smaller workbook");
      }
      if (line) rows += line.trim() + "\n";
    }
    if (rows) output += "[Sheet " + sheet.getAttribute("name") + "]\n" + rows;
  }
  return output;
}
