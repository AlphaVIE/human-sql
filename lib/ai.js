const https = require("https");
const http = require("http");

function buildSystemPrompt(schema) {
  const ormType = schema.format;
  const prismaVersion = schema.prismaVersion || null;
  const prismaV = prismaVersion
    ? parseInt(prismaVersion.split(".")[0], 10)
    : null;

  const sqlRules = `
Generate raw PostgreSQL SQL only. No comments or explanations — just the query.

CRITICAL: Every non-aggregated column in SELECT must appear in GROUP BY.
WRONG: SELECT id, name, COUNT(*) FROM t GROUP BY name
CORRECT: SELECT id, name, COUNT(*) FROM t GROUP BY id, name

Example: SELECT * FROM users WHERE created_at > NOW() - INTERVAL '7 days'
  `.trim();

  const ormInstructions = {
    prisma: `
Generate Prisma Client JavaScript only. No imports, no variable declarations — just the method call.
${prismaV ? `Use Prisma Client v${prismaV} API.` : ""}

CRITICAL RULES (violations cause runtime errors):
1. Never use TypeScript type names (Int, String, Boolean, Float, DateTime) as values.
   WRONG: where: { id: { not: Int } }   CORRECT: where: { id: { not: null } }
2. The "not" field always requires a concrete JavaScript value or null — never a type name.
3. Nested relation filters must use valid Prisma syntax:
   WRONG: where: { relation: { field: Int } }   CORRECT: where: { relation: { some: { field: { gt: 0 } } } }
4. Use "some", "every", "none" for one-to-many relations.
5. Use "is", "isNot" for nullable one-to-one relations.

Examples:
- prisma.user.findMany({ where: { orders: { some: {} } }, include: { orders: true } })
- prisma.order.findMany({ where: { userId: { not: null } }, include: { user: true } })
- prisma.user.findMany({ where: { id: { in: [1, 2, 3] } } })
    `.trim(),

    drizzle: `
Generate Drizzle ORM JavaScript only. No imports, no variable declarations — just the method call.
Available helpers (already imported): eq, ne, and, or, gt, gte, lt, lte, like, isNull, isNotNull, inArray, notInArray, count, sum, avg, max, min, sql, asc, desc

CRITICAL RULES (violations cause SQL errors):
1. GROUP BY: every non-aggregated column in select() must appear in groupBy().
   WRONG: db.select({ id: t.id, name: t.name, cnt: count() }).from(t).groupBy(t.name)
   CORRECT: db.select({ id: t.id, name: t.name, cnt: count() }).from(t).groupBy(t.id, t.name)
2. Use count(), sum(), avg(), max(), min() for aggregates — not raw strings like count(*).
3. Joins: .innerJoin(table2, eq(table1.fk, table2.id)) — use foreign keys from the schema.
4. Use the sql\`...\` template tag for complex expressions.

Examples:
- db.select().from(users).where(eq(users.active, true))
- db.select({ userId: orders.userId, total: count() }).from(orders).groupBy(orders.userId)
- db.select().from(orders).innerJoin(users, eq(orders.userId, users.id)).where(gt(orders.amount, 100))
    `.trim(),

    url: sqlRules,
    introspected: sqlRules,
  };

  return `
You are a database expert. You will receive a database schema and a request in natural language.
Your task is to translate the request into a precise database query.

${ormInstructions[ormType] || sqlRules}

General rules:
- Reply ONLY with the code — no markdown backticks, no explanations.
- Only use tables and fields that exist in the schema.
- Use the foreign keys defined in the schema for relations.
  `.trim();
}

function buildUserPrompt(query, schema) {
  return `
Database schema:
${schema.raw}

Request: ${query}
  `.trim();
}

function httpPost(url, headers, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === "https:" ? https : http;

    const payload = JSON.stringify(body);

    const req = transport.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(data));
            } catch {
              resolve(data);
            }
          } else {
            reject(
              new Error(`[human-sql] AI API error ${res.statusCode}: ${data}`),
            );
          }
        });
      },
    );

    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function callAi(messages, aiConfig) {
  const { apiKey, model, baseUrl } = aiConfig;

  const endpoint = baseUrl.endsWith("/chat/completions")
    ? baseUrl
    : `${baseUrl.replace(/\/$/, "")}/chat/completions`;

  const response = await httpPost(
    endpoint,
    { Authorization: `Bearer ${apiKey}` },
    { model, temperature: 0, messages },
  );

  const generated = response?.choices?.[0]?.message?.content?.trim();
  if (!generated) throw new Error("[human-sql] AI returned an empty response.");

  // strip markdown fences if model adds them
  return generated
    .replace(/^```[\w]*\n?/, "")
    .replace(/\n?```$/, "")
    .trim();
}

async function queryAi(userQuery, schema, aiConfig) {
  console.log(`[human-sql] sending query to ai (${aiConfig.model})...`);

  const messages = [
    { role: "system", content: buildSystemPrompt(schema) },
    { role: "user", content: buildUserPrompt(userQuery, schema) },
  ];

  const code = await callAi(messages, aiConfig);
  console.log(`[human-sql] generated code:\n${code}`);
  return code;
}

// sends error back so ai can self-correct
async function fixAiCode(
  previousCode,
  errorMessage,
  userQuery,
  schema,
  aiConfig,
) {
  console.log(`[human-sql] sending error for ai correction...`);

  const messages = [
    { role: "system", content: buildSystemPrompt(schema) },
    { role: "user", content: buildUserPrompt(userQuery, schema) },
    { role: "assistant", content: previousCode },
    {
      role: "user",
      content: `The generated code produced the following error:\n\n${errorMessage}\n\nPlease fix the code. Reply ONLY with the corrected code — no explanations, no backticks.`,
    },
  ];

  const code = await callAi(messages, aiConfig);
  console.log(`[human-sql] corrected code:\n${code}`);
  return code;
}

module.exports = { queryAi, fixAiCode };
