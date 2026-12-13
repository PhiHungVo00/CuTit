import { kindFromFilename, TableRows } from './table.js';
import { ImportReadError, type ImportReader } from './types.js';

export const csvReader: ImportReader = {
  formats: ['csv'],
  async read({ name, bytes }) {
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new ImportReadError('invalid_utf8');
    }
    if (content.includes('\uFFFD')) throw new ImportReadError('invalid_utf8');
    const { default: Papa } = await import('papaparse');
    const table = new TableRows(kindFromFilename(name));
    Papa.parse<string[]>(content, {
      delimiter: '',
      delimitersToGuess: [',', ';'],
      skipEmptyLines: 'greedy',
      step({ data, errors }) {
        if (errors.some(({ code }) => code !== 'UndetectableDelimiter')) throw new ImportReadError('invalid_csv');
        table.add(data);
      },
    });
    return table.finish();
  },
};
