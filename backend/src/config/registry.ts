import { registerDataset } from './dataset.js';
import { hrDataset } from './hrDataset.js';

/**
 * Registers the built-in datasets other than sales (which dataset.ts registers itself). Imported for
 * its side effect by app.ts, before any request reads the active dataset.
 */
registerDataset(hrDataset);
