function escapeCsvCell(value: unknown): string {
  const s = String(value ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

function escapeHtmlCell(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRowsToCsv(rows: string[][], filename: string): void {
  const csv = "\uFEFF" + rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
  triggerDownload(
    new Blob([csv], { type: "text/csv;charset=utf-8;" }),
    filename.endsWith(".csv") ? filename : `${filename}.csv`
  );
}

export function exportRowsToExcel(
  sheetTitle: string,
  rows: string[][],
  filename: string
): void {
  const tableRows = rows
    .map((row, idx) => {
      if (row.length === 0) return "<tr><td></td></tr>";
      const tag = idx === 0 ? "th" : "td";
      const cells = row.map((c) => `<${tag}>${escapeHtmlCell(c)}</${tag}>`).join("");
      return `<tr>${cells}</tr>`;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head>
<meta charset="UTF-8" />
<title>${escapeHtmlCell(sheetTitle)}</title>
<style>
  table { border-collapse: collapse; font-family: Arial, sans-serif; font-size: 12px; }
  th, td { border: 1px solid #d1d5db; padding: 6px 10px; text-align: left; }
  th { background-color: #f3f4f6; font-weight: bold; }
</style>
</head>
<body>
  <table>${tableRows}</table>
</body>
</html>`;

  triggerDownload(
    new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8;" }),
    filename.endsWith(".xls") ? filename : `${filename}.xls`
  );
}
