const { detect } = require("./lib/detect");
const { extractSchema } = require("./lib/schema");
const { queryAi, fixAiCode } = require("./lib/ai");
const { execute } = require("./lib/execute");

async function humanSql(query, options = {}) {
  const cwd = options.cwd || process.cwd();
  const { orm: detectedOrm, ai } = detect(cwd);
  const orm = options.forceOrm || detectedOrm;

  const schema = await extractSchema(orm, { schemaPath: options.schemaPath });

  if (options.dryRun) {
    const dryCode = await queryAi(query, schema, ai);
    console.log("[human-sql] dry run — skipping execution");
    return { query, generatedCode: dryCode, result: null };
  }

  // retry loop with ai self-correction
  const MAX_RETRIES = 2;
  let generatedCode = await queryAi(query, schema, ai);
  let lastError;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (attempt > 0) {
        console.log(`[human-sql] correction attempt ${attempt}/${MAX_RETRIES}`);
        generatedCode = await fixAiCode(
          generatedCode,
          lastError.message,
          query,
          schema,
          ai,
        );
      }

      const result = await execute(generatedCode, orm, {
        prismaClient: options.prismaClient,
        drizzleClient: options.drizzleClient,
        drizzleSchema: options.drizzleSchema,
      });

      return { query, generatedCode, result };
    } catch (err) {
      lastError = err;
      console.warn(`[human-sql] attempt ${attempt + 1} failed: ${err.message}`);
      if (attempt === MAX_RETRIES) throw err;
    }
  }
}

module.exports = humanSql;
