import { readFileSync } from "fs";
import { join } from "path";

let logo: Buffer | null | undefined;

/** Company logo for the PDFs; null when the file is not there */
export function loadPdfLogo(): Buffer | null {
  if (logo !== undefined) return logo;
  const paths = [
    join(process.cwd(), "assets", "logo.png"),
    join(__dirname, "..", "..", "..", "assets", "logo.png"),
    join(process.cwd(), "dist", "assets", "logo.png"),
  ];
  logo = null;
  for (const path of paths) {
    try {
      logo = readFileSync(path);
      break;
    } catch {
      continue;
    }
  }
  return logo;
}
