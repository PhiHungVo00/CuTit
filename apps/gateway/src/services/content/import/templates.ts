import type { ContentImportTableFormat, ContentImportTemplate } from '@vietlearning/contracts/api/content-import';
import { templateRows } from './table.js';

export async function importTemplate(kind: ContentImportTemplate, format: ContentImportTableFormat) {
  const rows = templateRows[kind].map((row) => [...row]);
  if (format === 'csv') {
    const { default: Papa } = await import('papaparse');
    return Buffer.from('\uFEFF' + Papa.unparse(rows, { escapeFormulae: true }) + '\r\n');
  }
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(kind);
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((column) => { column.width = 20; });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
