import { listAuditRecords, saveAuditRecord } from '../services/persistence/persistence.js';

export interface AuditRecord {
  requestId: string;
  timestamp: string;
  userId?: string;
  datasetId?: string;
  userQuestion: string;
  generatedPipeline: string;
  validationStatus: string;
  rowsReturned: number;
  durationMs: number;
}

export class AuditLogger {
  private static logs: AuditRecord[] = [];

  public static log(record: AuditRecord): void {
    this.logs.unshift(record);
    if (this.logs.length > 100) this.logs.pop();
    void saveAuditRecord(record);
  }

  /** Recent records from MongoDB when connected, otherwise from memory (this process only). */
  public static async getLogs(): Promise<AuditRecord[]> {
    return (await listAuditRecords(100)) ?? this.logs;
  }
}
