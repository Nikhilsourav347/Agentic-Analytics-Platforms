export interface QueryValidationResult {
  valid: boolean;
  risk: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  violations: string[];
  sanitizedPipeline?: any[];
  error?: string;
}

export class QueryGuardian {
  private static ALLOWED_COLLECTIONS = ['sales'];

  private static ALLOWED_STAGES = new Set([
    '$match',
    '$group',
    '$project',
    '$sort',
    '$limit',
    '$unwind',
    '$count',
  ]);

  private static ALLOWED_OPERATORS = new Set([
    '$dateToString',
    '$sum',
    '$avg',
    '$min',
    '$max',
    '$count',
    '$first',
    '$last',
    '$push',
    '$addToSet',
    '$eq',
    '$ne',
    '$gt',
    '$gte',
    '$lt',
    '$lte',
    '$in',
    '$nin',
    '$and',
    '$or',
    '$not',
    '$cond',
    '$ifNull',
    '$multiply',
    '$divide',
    '$add',
    '$subtract',
    '$concat',
    '$substr',
    '$toUpper',
    '$toLower',
    '$filter',
    '$map',
    '$size',
    '$type',
    '$arrayElemAt',
    '$meta',
  ]);

  private static FORBIDDEN_KEYWORDS = [
    '$where',
    '$function',
    '$accumulator',
    '$out',
    '$merge',
    '$lookup',
    '$graphLookup',
    'mapreduce',
    'eval',
    'system.',
    'javascript:',
  ];

  private static SCHEMA_FIELDS: Record<string, Set<string>> = {
    sales: new Set([
      '_id',
      'date',
      'region',
      'product',
      'category',
      'revenue',
      'unitsSold',
      'customerSegment',
      'createdAt',
      'updatedAt',
    ]),
  };

  public static validate(collection: string, pipeline: any[] = []): QueryValidationResult {
    const violations: string[] = [];

    // 1. Validate collection existence
    if (!collection || typeof collection !== 'string' || !this.ALLOWED_COLLECTIONS.includes(collection.toLowerCase())) {
      violations.push(`Unknown collection: "${collection}". Allowed collections: ${this.ALLOWED_COLLECTIONS.join(', ')}.`);
    }

    // 2. Validate pipeline is array
    if (!Array.isArray(pipeline) || pipeline.length === 0) {
      violations.push('Pipeline must be a non-empty array of aggregation stage objects.');
      return {
        valid: false,
        risk: 'HIGH',
        violations,
      };
    }

    // 3. Validate pipeline complexity (max 10 stages)
    if (pipeline.length > 10) {
      violations.push(`Pipeline complexity exceeded: maximum allowed stages is 10, got ${pipeline.length}.`);
    }

    const pipelineStr = JSON.stringify(pipeline);
    const pipelineStrLower = pipelineStr.toLowerCase();

    // 4. Check forbidden keywords ($where, $function, $out, $merge, eval, etc.)
    for (const kw of this.FORBIDDEN_KEYWORDS) {
      if (pipelineStrLower.includes(kw.toLowerCase())) {
        violations.push(`Forbidden operator or JavaScript execution detected: "${kw}". Read-only analytics operations enforced.`);
      }
    }

    const validFields = this.SCHEMA_FIELDS[collection.toLowerCase()] || new Set<string>();
    const computedAliases = new Set<string>(['_id']);

    // 5. Inspect individual pipeline stages
    pipeline.forEach((stage, idx) => {
      if (typeof stage !== 'object' || stage === null) {
        violations.push(`Stage ${idx} is invalid: must be an object.`);
        return;
      }

      const stageKeys = Object.keys(stage);
      if (stageKeys.length === 0) {
        violations.push(`Stage ${idx} is empty.`);
        return;
      }

      for (const stageKey of stageKeys) {
        // Stage whitelist check
        if (!this.ALLOWED_STAGES.has(stageKey)) {
          violations.push(`Unrecognized or forbidden stage: "${stageKey}". Allowed stages: $match, $group, $project, $sort, $limit, $unwind, $count.`);
          continue;
        }

        const stageVal = stage[stageKey];

        // Specific stage checks
        if (stageKey === '$limit') {
          if (typeof stageVal !== 'number' || stageVal > 1000 || stageVal < 1) {
            violations.push(`Limit exceeded or invalid: requested limit ${stageVal} violates bounds (1 - 1000).`);
          }
        } else if (stageKey === '$group' || stageKey === '$project') {
          // Register created aliases
          if (typeof stageVal === 'object' && stageVal !== null) {
            Object.keys(stageVal).forEach((alias) => computedAliases.add(alias));
          }
        }
      }

      // Traverse stage object to check operators & fields
      this.traverseStage(stage, validFields, computedAliases, violations);
    });

    const isValid = violations.length === 0;
    const sanitizedPipeline = [...pipeline];

    // Enforce default limit if missing
    const hasLimit = pipeline.some((stg) => typeof stg === 'object' && stg !== null && '$limit' in stg);
    if (isValid && !hasLimit) {
      sanitizedPipeline.push({ $limit: 1000 });
    }

    return {
      valid: isValid,
      risk: isValid ? 'LOW' : 'HIGH',
      violations,
      sanitizedPipeline,
      error: violations.length > 0 ? violations.join(' | ') : undefined,
    };
  }

  private static traverseStage(
    obj: any,
    validFields: Set<string>,
    computedAliases: Set<string>,
    violations: string[],
    parentKey?: string
  ): void {
    if (obj === null || obj === undefined) return;

    if (typeof obj === 'string') {
      // Check field references like "$revenue", "$unknownField"
      if (obj.startsWith('$') && !obj.startsWith('$$')) {
        const fieldName = obj.slice(1).split('.')[0];
        // Ignore operators like $sum or valid schema/computed fields
        if (
          !this.ALLOWED_OPERATORS.has(obj) &&
          !this.ALLOWED_STAGES.has(obj) &&
          !validFields.has(fieldName) &&
          !computedAliases.has(fieldName)
        ) {
          violations.push(`Unknown field: "${fieldName}".`);
        }
      }
      return;
    }

    if (Array.isArray(obj)) {
      obj.forEach((item) => this.traverseStage(item, validFields, computedAliases, violations, parentKey));
      return;
    }

    if (typeof obj === 'object') {
      for (const [key, val] of Object.entries(obj)) {
        if (key.startsWith('$')) {
          // Check if operator is allowed
          if (!this.ALLOWED_STAGES.has(key) && !this.ALLOWED_OPERATORS.has(key)) {
            violations.push(`Unrecognized operator: "${key}".`);
          }
        } else if (parentKey === '$match' || parentKey === '$sort') {
          // In $match or $sort, object keys are field names
          const fieldName = key.split('.')[0];
          if (!validFields.has(fieldName) && !computedAliases.has(fieldName)) {
            violations.push(`Unknown field: "${fieldName}".`);
          }
        }
        this.traverseStage(val, validFields, computedAliases, violations, key);
      }
    }
  }
}
