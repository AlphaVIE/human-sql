const fs = require("fs");
const path = require("path");

function extractPrismaSchema(schemaPath, prismaVersion) {
  if (!fs.existsSync(schemaPath)) {
    throw new Error(`[human-sql] prisma schema file not found: ${schemaPath}`);
  }
  const raw = fs.readFileSync(schemaPath, "utf-8");
  console.log(`[human-sql] prisma schema loaded (${raw.length} chars)`);
  return { format: "prisma", raw, prismaVersion: prismaVersion || null };
}

function extractDrizzleSchema(schemaPath) {
  if (!schemaPath || !fs.existsSync(schemaPath)) {
    throw new Error(
      "[human-sql] drizzle schema path not found. " +
        "Pass schemaPath manually: humanSql(query, { schemaPath })",
    );
  }
  const raw = fs.readFileSync(schemaPath, "utf-8");
  console.log(`[human-sql] drizzle schema loaded (${raw.length} chars)`);
  return { format: "drizzle", raw };
}

async function extractSchemaFromUrl(url) {
  const dialect = detectDialect(url);
  console.log(`[human-sql] introspecting ${dialect} schema...`);

  if (dialect === "postgresql") return introspectPostgres(url);
  if (dialect === "mysql") return introspectMysql(url);
  if (dialect === "sqlite") return introspectSqlite(url);

  throw new Error(`[human-sql] unsupported database type: ${url}`);
}

function detectDialect(url) {
  if (url.startsWith("postgresql://") || url.startsWith("postgres://"))
    return "postgresql";
  if (url.startsWith("mysql://")) return "mysql";
  if (url.startsWith("file:") || url.endsWith(".db") || url.endsWith(".sqlite"))
    return "sqlite";
  return "unknown";
}

async function introspectPostgres(url) {
  const { Client } = requireDriver("pg", "PostgreSQL", "pg");
  const client = new Client({ connectionString: url });
  await client.connect();

  try {
    const { rows: columns } = await client.query(`
      SELECT table_name, column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position
    `);

    const { rows: fks } = await client.query(`
      SELECT tc.table_name, kcu.column_name,
             ccu.table_name AS foreign_table, ccu.column_name AS foreign_column
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
    `);

    return buildSchemaDescription(columns, fks, "postgresql");
  } finally {
    await client.end();
  }
}

async function introspectMysql(url) {
  const mysql = requireDriver("mysql2/promise", "MySQL", "mysql2");
  const conn = await mysql.createConnection(url);

  try {
    const dbName = new URL(url).pathname.replace("/", "");
    const [columns] = await conn.query(
      `
      SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name,
             DATA_TYPE AS data_type, IS_NULLABLE AS is_nullable,
             COLUMN_DEFAULT AS column_default
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ?
      ORDER BY TABLE_NAME, ORDINAL_POSITION
    `,
      [dbName],
    );

    const [fks] = await conn.query(
      `
      SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name,
             REFERENCED_TABLE_NAME AS foreign_table, REFERENCED_COLUMN_NAME AS foreign_column
      FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL
    `,
      [dbName],
    );

    return buildSchemaDescription(columns, fks, "mysql");
  } finally {
    await conn.end();
  }
}

async function introspectSqlite(url) {
  const Database = requireDriver("better-sqlite3", "SQLite", "better-sqlite3");
  const filePath = url.replace(/^file:/, "");
  const db = new Database(filePath, { readonly: true });

  const tables = db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`,
    )
    .all();

  const columns = [];
  const fks = [];

  for (const { name: table_name } of tables) {
    const cols = db.prepare(`PRAGMA table_info(${table_name})`).all();
    for (const col of cols) {
      columns.push({
        table_name,
        column_name: col.name,
        data_type: col.type,
        is_nullable: col.notnull ? "NO" : "YES",
        column_default: col.dflt_value,
      });
    }
    const refs = db.prepare(`PRAGMA foreign_key_list(${table_name})`).all();
    for (const ref of refs) {
      fks.push({
        table_name,
        column_name: ref.from,
        foreign_table: ref.table,
        foreign_column: ref.to,
      });
    }
  }

  db.close();
  return buildSchemaDescription(columns, fks, "sqlite");
}

function buildSchemaDescription(columns, fks, dialect) {
  const tables = {};

  for (const col of columns) {
    if (!tables[col.table_name])
      tables[col.table_name] = { columns: [], foreignKeys: [] };
    tables[col.table_name].columns.push({
      name: col.column_name,
      type: col.data_type,
      nullable: col.is_nullable === "YES",
      default: col.column_default || null,
    });
  }

  for (const fk of fks) {
    if (tables[fk.table_name]) {
      tables[fk.table_name].foreignKeys.push({
        column: fk.column_name,
        references: `${fk.foreign_table}.${fk.foreign_column}`,
      });
    }
  }

  const raw = JSON.stringify(tables, null, 2);
  console.log(
    `[human-sql] schema extracted: ${Object.keys(tables).length} tables`,
  );
  return { format: "introspected", dialect, tables, raw };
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

async function extractSchema(orm, options = {}) {
  if (orm.type === "prisma")
    return extractPrismaSchema(orm.schemaPath, orm.prismaVersion);
  if (orm.type === "drizzle")
    return extractDrizzleSchema(options.schemaPath || orm.schemaPath);
  if (orm.type === "url") return extractSchemaFromUrl(orm.url);
  throw new Error(`[human-sql] unknown orm type: ${orm.type}`);
}

module.exports = { extractSchema, detectDialect };
