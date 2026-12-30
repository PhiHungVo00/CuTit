import { CONTENT_LIMITS } from '../limits.js';
import { readArchive } from './archive.js';
import { kindFromFilename, tableKind, TableRows } from './table.js';
import { ImportReadError, type ImportReader } from './types.js';

export const xlsxReader: ImportReader = {
  formats: ['xlsx'],
  async read({ name, bytes }) {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    try {
      await readArchive(bytes, (path) => path.endsWith('/') ? 0 : CONTENT_LIMITS.xlsxExtractedBytes, undefined,
        CONTENT_LIMITS.xlsxExtractedBytes);
      await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0], {
        ignoreNodes: ['mergeCells', 'dataValidations', 'drawing', 'picture', 'rowBreaks', 'conditionalFormatting', 'cols'],
      });
    } catch (err) {
      if (err instanceof ImportReadError && err.code === 'zip_limit') throw err;
      throw new ImportReadError('invalid_xlsx');
    }
    const preferred = kindFromFilename(name);
    const named = workbook.worksheets.find((item) => {
      const kind = tableKind(item.name);
      return kind && (!preferred || preferred === kind);
    });
    const sheet = named ?? workbook.worksheets[0];
    if (!sheet) throw new ImportReadError('invalid_shape');
    const table = new TableRows(preferred ?? tableKind(sheet.name));
    sheet.eachRow((row) => {
      const cells: string[] = [];
      let invalidCell = false;
      row.eachCell((cell, column) => {
        if (cell.type === ExcelJS.ValueType.Formula || cell.type === ExcelJS.ValueType.Error || column > 16_384) {
          invalidCell = true;
        } else {
          cells[column - 1] = cell.text;
        }
      });
      table.add(cells, invalidCell);
    });
    return table.finish();
  },
};
