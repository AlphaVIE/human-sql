const { detectDialect } = require("./schema");

async function executePrisma(generatedCode, prismaClient) {
  if (!prismaClient) {
    throw new Error(
      "[human-sql] no prismaClient provided. Pass it as: humanSql(query, { prismaClient })",
    );
  }

  console.log("[human-sql] running prisma query...");

  // replace prisma. prefix with injected client
  const code = generatedCode.replace(/^prisma\./, "client.");
  // eslint-disable-next-line no-new-func
  const fn = new Function("client", `return ${code}`);
  const result = await fn(prismaClient);

  console.log(`[human-sql] prisma ok, ${result?.length ?? 1} rows`);
  return result;
}

async function executeDrizzle(generatedCode, drizzleClient, drizzleSchema) {
  if (!drizzleClient) {
    throw new Error(
      "[human-sql] no drizzleClient provided. Pass it as: humanSql(query, { drizzleClient, drizzleSchema })",
    );
  }
  if (!drizzleSchema) {
    throw new Error(
      "[human-sql] no drizzleSchema provided. Pass it as: humanSql(query, { drizzleClient, drizzleSchema })",
    );
  }

  console.log("[human-sql] running drizzle query...");

  let drizzleOps = {};
  try {
    drizzleOps = require("drizzle-orm");
  } catch {
    /* optional peer dep */
  }

  // replace db. prefix with injected client
  const code = generatedCode.replace(/^db\./, "client.");
  // eslint-disable-next-line no-new-func
  const fn = new Function(
    "client",
    "schema",
    "ops",
    `const { ${Object.keys(drizzleOps).join(", ")} } = ops;
     const { ${Object.keys(drizzleSchema).join(", ")} } = schema;
     return ${code}`,
  );

  const result = await fn(drizzleClient, drizzleSchema, drizzleOps);
  console.log(`[human-sql] drizzle ok, ${result?.length ?? 1} rows`);
  return result;
}

async function executeSql(generatedSql, dbUrl) {
  const dialect = detectDialect(dbUrl);
  console.log(`[human-sql] running sql query (${dialect})...`);

  if (dialect === "postgresql") return executePostgres(generatedSql, dbUrl);
  if (dialect === "mysql") return executeMysql(generatedSql, dbUrl);
  if (dialect === "sqlite") return executeSqlite(generatedSql, dbUrl);

  throw new Error(`[human-sql] unsupported database type: ${dbUrl}`);
}

async function executePostgres(sql, url) {
  const { Client } = requireDriver("pg", "PostgreSQL", "pg");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(sql);
    console.log(`[human-sql] sql ok, ${rows.length} rows`);
    return rows;
  } finally {
    await client.end();
  }
}

async function executeMysql(sql, url) {
  const mysql = requireDriver("mysql2/promise", "MySQL", "mysql2");
  const conn = await mysql.createConnection(url);
  try {
    const [rows] = await conn.query(sql);
    console.log(`[human-sql] sql ok, ${rows.length} rows`);
    return rows;
  } finally {
    await conn.end();
  }
}

async function executeSqlite(sql, url) {
  const Database = requireDriver("better-sqlite3", "SQLite", "better-sqlite3");
  const filePath = url.replace(/^file:/, "");
  const db = new Database(filePath);
  try {
    const rows = db.prepare(sql).all();
    console.log(`[human-sql] sql ok, ${rows.length} rows`);
    return rows;
  } finally {
    db.close();
  }
}

function requireDriver(module, dbName, packageName) {
  try {
    return require(module);
  } catch {
    throw new Error(
      `[human-sql] "${packageName}" is required for ${dbName}. Run: npm install ${packageName}`,
    );
  }
}

async function execute(generatedCode, orm, options = {}) {
  if (orm.type === "prisma")
    return executePrisma(generatedCode, options.prismaClient);
  if (orm.type === "drizzle")
    return executeDrizzle(
      generatedCode,
      options.drizzleClient,
      options.drizzleSchema,
    );
  if (orm.type === "url") return executeSql(generatedCode, orm.url);
  throw new Error(`[human-sql] unknown orm type: ${orm.type}`);
}

module.exports = { execute };
