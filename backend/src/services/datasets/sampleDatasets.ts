import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DatasetConfig, findDataset } from '../../config/dataset.js';
import { aliasesOf } from '../../config/semantics.js';
import { buildCsvDataset } from './csvDataset.js';

const directory = process.env.SAMPLE_DATASETS_DIR ?? path.resolve(__dirname, '../../../../sample-datasets');
export const sampleDatasets = [
  { key: 'sales', id: 'sample_sales', file: 'sales.csv', title: 'Sample Sales', builtin: 'sales' },
  { key: 'hr', id: 'sample_hr', file: 'hr_monthly.csv', title: 'Sample HR', builtin: 'hr' },
  { key: 'inventory', id: 'sample_inventory', file: 'inventory.csv', title: 'Sample Inventory' },
  { key: 'expenses', id: 'sample_expenses', file: 'expenses.csv', title: 'Sample Expenses' },
] as const;

export function applySampleMetricOrder(dataset: DatasetConfig): void {
  const collection = dataset.collections[dataset.primaryCollection];
  const primary = dataset.id === 'sample_sales' ? 'revenue' : dataset.id === 'sample_hr' ? 'payroll' : undefined;
  if (primary) collection.fields.sort((a, b) => Number(b.name === primary) - Number(a.name === primary));
}

export async function readSample(sample: typeof sampleDatasets[number]) {
  const csv = await readFile(path.join(directory, sample.file), 'utf8');
  const built = buildCsvDataset(sample.title, csv);
  const dataset = built.dataset;
  const collection = dataset.collections[dataset.primaryCollection];
  const builtin = 'builtin' in sample ? findDataset(sample.builtin) : undefined;
  if (builtin) {
    dataset.intents = builtin.intents;
    dataset.sampleQuestions = builtin.sampleQuestions;
    for (const field of collection.fields) {
      const original = builtin.collections[builtin.primaryCollection].fields.find((f) => f.name === field.name);
      if (original) field.aliases = aliasesOf(original);
    }
  }
  dataset.id = sample.id;
  dataset.primaryCollection = sample.id;
  dataset.source = 'sample';
  dataset.description = `Synthetic ${sample.key} data · 12 months · ${built.documents.length.toLocaleString()} records`;
  dataset.collections = { [sample.id]: collection };
  applySampleMetricOrder(dataset);
  return { ...built, csv };
}
