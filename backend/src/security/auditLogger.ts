export interface AuditRecord {
  requestId: string;
  timestamp: string;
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
    console.log(`🔒 [AUDIT LOG] [${record.timestamp}] MQL: "${record.generatedPipeline}" Status: ${record.validationStatus} Rows: ${record.rowsReturned} Time: ${record.durationMs}ms`);
  }

  public static getLogs(): AuditRecord[] {
    return this.logs;
  }
}
