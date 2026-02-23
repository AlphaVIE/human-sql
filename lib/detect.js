const fs = require("fs");
const path = require("path");

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};

  const result = {};
  const lines = fs.readFileSync(filePath, "utf-8").split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key, ...rest] = trimmed.split("=");
    const raw = rest.join("=").trim();
    result[key.trim()] = raw.replace(/^["']|["']$/g, "");
  }

  return result;
}

function loadEnv(cwd) {
  const envFiles = [
    ".env",
    ".env.local",
    ".env.development",
    ".env.production",
  ];
  let merged = {};
  for (const file of envFiles) {
    merged = { ...merged, ...parseEnvFile(path.join(cwd, file)) };
  }
  return { ...merged, ...process.env };
}

// reads installed @prisma/client version
function detectPrismaVersion(cwd) {
  try {
    const pkgPath = path.join(
      cwd,
      "node_modules",
      "@prisma",
      "client",
      "package.json",
    );
    if (!fs.existsSync(pkgPath)) return null;
    return JSON.parse(fs.readFileSync(pkgPath, "utf-8")).version || null;
  } catch {
    return null;
  }
}

function detectPrisma(cwd) {
  const candidates = ["prisma/schema.prisma", "schema.prisma"];
  for (const candidate of candidates) {
    const fullPath = path.join(cwd, candidate);
    if (fs.existsSync(fullPath)) {
      const version = detectPrismaVersion(cwd);
      const vLabel = version ? ` (v${version})` : "";
      console.log(`[human-sql] prisma schema found${vLabel}: ${fullPath}`);
      return { type: "prisma", schemaPath: fullPath, prismaVersion: version };
    }
  }
  return null;
}

function detectDrizzle(cwd) {
  const configCandidates = [
    "drizzle.config.ts",
    "drizzle.config.js",
    "drizzle.config.mjs",
    "drizzle.config.cjs",
  ];
  for (const candidate of configCandidates) {
    const fullPath = path.join(cwd, candidate);
    if (fs.existsSync(fullPath)) {
      console.log(`[human-sql] drizzle config found: ${fullPath}`);
      return { type: "drizzle", configPath: fullPath, schemaPath: null };
    }
  }

  const schemaCandidates = [
    "src/db/schema.ts",
    "src/db/schema.js",
    "src/schema.ts",
    "src/schema.js",
    "db/schema.ts",
    "db/schema.js",
    "schema.ts",
    "schema.js",
  ];
  for (const candidate of schemaCandidates) {
    const fullPath = path.join(cwd, candidate);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, "utf-8");
      if (content.includes("drizzle-orm") || content.includes("drizzle-zod")) {
        console.log(`[human-sql] drizzle schema found: ${fullPath}`);
        return { type: "drizzle", configPath: null, schemaPath: fullPath };
      }
    }
  }
  return null;
}

function detectDatabaseUrl(env) {
  const candidates = [
    "DATABASE_URL",
    "DB_URL",
    "POSTGRES_URL",
    "MYSQL_URL",
    "SQLITE_URL",
    "MSSQL_URL",
  ];
  for (const key of candidates) {
    if (env[key]) {
      console.log(`[human-sql] database url found: ${key}`);
      return { type: "url", envKey: key, url: env[key] };
    }
  }

  return null;
}

function detectAiConfig(env) {
  const apiKey = env["HUMANSQL_API_KEY"];
  const model = env["HUMANSQL_MODEL"] || "gpt-4o";
  const baseUrl = env["HUMANSQL_OPEN_AI_URL"] || "https://api.openai.com/v1";

  if (!apiKey) {
    throw new Error(
      "[human-sql] HUMANSQL_API_KEY is not set. Please add it to your .env file.",
    );
  }

  console.log(`[human-sql] ai config: model=${model}, url=${baseUrl}`);
  return { apiKey, model, baseUrl };
}

function detect(cwd) {
  cwd = cwd || process.cwd();
  const env = loadEnv(cwd);

  const prisma = detectPrisma(cwd);
  const drizzle = !prisma ? detectDrizzle(cwd) : null;
  const dbUrl = !prisma && !drizzle ? detectDatabaseUrl(env) : null;
  const orm = prisma || drizzle || dbUrl;

  if (!orm) {
    throw new Error(
      "[human-sql] No database configuration found. " +
        "Please provide a Prisma schema, a Drizzle schema, or a DATABASE_URL.",
    );
  }

  const ai = detectAiConfig(env);
  return { orm, ai, env };
}

module.exports = { detect, loadEnv };
