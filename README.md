# human-sql 🧠🗄️

Query any SQL database in plain human language — powered by AI.

```bash
npm install human-sql
```

Works with **Prisma (v5, v6, v7+)**, **Drizzle ORM**, or a raw **`DATABASE_URL`** — no configuration required beyond your `.env`. Supports **JavaScript and TypeScript** out of the box.

---

## Table of Contents

- [How It Works](#how-it-works)
- [Requirements](#requirements)
- [Setup](#setup)
  - [AI Provider](#ai-provider)
  - [Database](#database)
- [Usage](#usage)
  - [Raw SQL](#raw-sql-no-orm)
  - [With Prisma](#with-prisma-v5-v6-v7)
  - [With Drizzle ORM](#with-drizzle-orm)
  - [TypeScript](#typescript)
  - [Express.js](#expressjs)
  - [Next.js App Router](#nextjs-app-router)
  - [Nuxt.js](#nuxtjs)
  - [Dry Run](#dry-run--inspect-generated-code)
- [Options Reference](#options-reference)
- [Environment Variables](#environment-variables)
- [Supported Databases](#supported-databases)
- [AI Providers](#ai-providers)
- [Auto-Detection Logic](#auto-detection-logic)
- [Error Handling & Self-Correction](#error-handling--self-correction)
- [Troubleshooting](#troubleshooting)

---

## How It Works

1. **Detects** your setup automatically — reads your `prisma/schema.prisma`, `drizzle.config.js`, or `DATABASE_URL` from `.env`
2. **Extracts** your database schema — tables, columns, types, and foreign keys (from the schema file or via live DB introspection)
3. **Sends** your natural language query + schema to the AI
4. **Executes** the generated Prisma call, Drizzle query, or raw SQL against your database
5. **Auto-retries** up to 3 times if the AI generates invalid code — the error is sent back so the AI can self-correct

---

## Requirements

- Node.js **≥ 18**
- An API key for an OpenAI-compatible AI provider (OpenAI, OpenRouter, DeepSeek, Azure, Ollama, etc.)
- One of: a Prisma schema, a Drizzle config, or a database URL

---

## Setup

### AI Provider

Add the following to your `.env`:

```env
# required — your API key
HUMANSQL_API_KEY=sk-...

# optional — AI model to use (default: gpt-4o)
HUMANSQL_MODEL=gpt-4o

# optional — base URL of the AI API (default: https://api.openai.com/v1)
HUMANSQL_OPEN_AI_URL=https://api.openai.com/v1
```

human-sql works with any OpenAI-compatible API. See [AI Providers](#ai-providers) for examples.

### Database

human-sql auto-detects your database from your project. Depending on your setup, add one of the following to your `.env`:

**PostgreSQL:**
```env
DATABASE_URL=postgresql://user:password@localhost:5432/mydb
```

**MySQL:**
```env
DATABASE_URL=mysql://user:password@localhost:3306/mydb
```

**SQLite:**
```env
DATABASE_URL=file:./dev.db
```

---

## Usage

### Raw SQL (no ORM)

```js
const humanSql = require("human-sql");

const { result, generatedCode } = await humanSql(
  "get all users who placed at least 2 orders, sorted by name"
);

console.log(generatedCode);
// SELECT u.* FROM users u
// JOIN orders o ON o.user_id = u.id
// GROUP BY u.id, u.name
// HAVING COUNT(o.id) >= 2
// ORDER BY u.name

console.log(result);
// [{ id: 1, name: "Alice", email: "alice@example.com" }, ...]
```

---

### With Prisma (v5, v6, v7+)

human-sql supports all modern Prisma versions. It reads your `prisma/schema.prisma` automatically and detects the installed version to generate version-appropriate code.

**Install:**
```bash
npm install human-sql @prisma/client
```

**Usage:**
```js
const humanSql = require("human-sql");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const { result, generatedCode } = await humanSql(
  "get all orders from the last 30 days including the user and items",
  { prismaClient: prisma }
);

console.log(generatedCode);
// prisma.order.findMany({
//   where: { createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
//   include: { user: true, items: true }
// })

await prisma.$disconnect();
```

**Prisma version compatibility:**

| Version  | Supported | Notes                                                         |
|----------|-----------|---------------------------------------------------------------|
| Prisma 5 | ✅        |                                                               |
| Prisma 6 | ✅        |                                                               |
| Prisma 7 | ✅        | Version auto-detected, AI prompt adjusted accordingly         |

---

### With Drizzle ORM

**Install:**
```bash
npm install human-sql drizzle-orm pg
```

**Usage:**
```js
const humanSql = require("human-sql");
const { db } = require("./lib/db");
const schema = require("./lib/schema");

const { result } = await humanSql("top 5 customers by total order value", {
  drizzleClient: db,
  drizzleSchema: schema,
});
```

Make sure your schema exports all tables at the top level:

```js
// lib/schema.js
const { pgTable, serial, text, integer } = require("drizzle-orm/pg-core");

const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name"),
});
const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id),
});

module.exports = { users, orders };
```

---

### TypeScript

human-sql ships with full TypeScript type definitions — no `@types/` package needed.

```ts
import humanSql, { HumanSqlOptions, HumanSqlResult } from "human-sql";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const options: HumanSqlOptions = { prismaClient: prisma };

const { result, generatedCode }: HumanSqlResult = await humanSql(
  "get all users with more than 3 orders",
  options
);
```

---

### Express.js

```js
const express = require("express");
const humanSql = require("human-sql");
const { PrismaClient } = require("@prisma/client");

const app = express();
const prisma = new PrismaClient();
app.use(express.json());

app.post("/api/query", async (req, res) => {
  const { query } = req.body;
  if (!query) return res.status(400).json({ error: "query is required" });
  try {
    const { result, generatedCode } = await humanSql(query, { prismaClient: prisma });
    res.json({ result, generatedCode });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(3000);
```

---

### Next.js (App Router)

```ts
// app/api/query/route.ts
import humanSql from "human-sql";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request) {
  const { query } = await req.json();
  try {
    const { result, generatedCode } = await humanSql(query, { prismaClient: prisma });
    return Response.json({ result, generatedCode });
  } catch (err: any) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
```

> Place your `HUMANSQL_API_KEY` and database URL in `.env.local` for Next.js projects.

---

### Nuxt.js

```ts
// server/api/query.post.ts
import humanSql from "human-sql";

export default defineEventHandler(async (event) => {
  const { query } = await readBody(event);
  const { result, generatedCode } = await humanSql(query);
  return { result, generatedCode };
});
```

---

### Dry Run — inspect generated code

```js
const { generatedCode, result } = await humanSql(
  "delete all users who have never placed an order",
  { dryRun: true }
);

console.log(generatedCode); // DELETE FROM users WHERE id NOT IN (SELECT DISTINCT user_id FROM orders)
console.log(result); // null — nothing was executed
```

---

## Options Reference

| Option          | Type            | Default          | Description                                              |
|-----------------|-----------------|------------------|----------------------------------------------------------|
| `cwd`           | `string`        | `process.cwd()`  | Working directory used for ORM and `.env` detection      |
| `prismaClient`  | `PrismaClient`  | —                | Your Prisma client instance (required when using Prisma) |
| `drizzleClient` | `DrizzleClient` | —                | Your Drizzle client instance (required when using Drizzle) |
| `drizzleSchema` | `object`        | —                | All your Drizzle table exports (required when using Drizzle) |
| `schemaPath`    | `string`        | auto             | Manual path to your schema file — overrides auto-detection |
| `dryRun`        | `boolean`       | `false`          | If `true`, returns generated code without executing      |
| `forceOrm`      | `object`        | auto             | Fully override ORM auto-detection                        |

---

## Environment Variables

| Variable             | Required     | Default                       | Description                          |
|----------------------|--------------|-------------------------------|--------------------------------------|
| `HUMANSQL_API_KEY`   | ✅           | —                             | API key for your AI provider         |
| `HUMANSQL_MODEL`     | ❌           | `gpt-4o`                      | Model name to use                    |
| `HUMANSQL_OPEN_AI_URL` | ❌         | `https://api.openai.com/v1`   | Base URL of the AI API               |
| `DATABASE_URL`       | ✅*          | —                             | Database connection string           |
| `POSTGRES_URL`       | ✅*          | —                             | Alternative for PostgreSQL           |
| `MYSQL_URL`          | ✅*          | —                             | Alternative for MySQL                |
| `SQLITE_URL`         | ✅*          | —                             | Alternative for SQLite               |

\* One database URL is required when not using Prisma or Drizzle.

---

## Supported Databases

| Database   | Raw SQL | Prisma | Drizzle | Required package   |
|------------|---------|--------|---------|--------------------|
| PostgreSQL | ✅      | ✅     | ✅      | `pg`               |
| MySQL      | ✅      | ✅     | ✅      | `mysql2`           |
| SQLite     | ✅      | ✅     | ✅      | `better-sqlite3`   |
| MSSQL      | —       | ✅     | —       | —                  |

---

## AI Providers

**OpenAI (default):**
```env
HUMANSQL_API_KEY=sk-...
HUMANSQL_MODEL=gpt-4o
```

**OpenRouter:**
```env
HUMANSQL_API_KEY=sk-or-...
HUMANSQL_MODEL=deepseek/deepseek-chat
HUMANSQL_OPEN_AI_URL=https://openrouter.ai/api/v1/chat/completions
```

**DeepSeek:**
```env
HUMANSQL_API_KEY=sk-...
HUMANSQL_MODEL=deepseek-chat
HUMANSQL_OPEN_AI_URL=https://api.deepseek.com/v1
```

**Azure OpenAI:**
```env
HUMANSQL_API_KEY=your-azure-key
HUMANSQL_MODEL=gpt-4o
HUMANSQL_OPEN_AI_URL=https://YOUR_RESOURCE.openai.azure.com/openai/deployments/YOUR_DEPLOYMENT/chat/completions?api-version=2024-02-15-preview
```

**Ollama (local, free):**
```env
HUMANSQL_API_KEY=ollama
HUMANSQL_MODEL=llama3
HUMANSQL_OPEN_AI_URL=http://localhost:11434/v1
```

---

## Auto-Detection Logic

When you call `humanSql()`, it scans your project in this order:

1. **Prisma** — looks for `prisma/schema.prisma` or `schema.prisma`
2. **Drizzle** — looks for `drizzle.config.js/ts` or a schema file that imports `drizzle-orm`
3. **Database URL** — reads `DATABASE_URL`, `POSTGRES_URL`, `MYSQL_URL`, or `SQLITE_URL` from `.env`

The first match wins. You can override detection with `forceOrm` or `schemaPath`.

---

## Error Handling & Self-Correction

If the AI generates invalid code, human-sql automatically sends the error message back to the AI and asks it to correct the code — up to **3 attempts** total.

```js
try {
  const { result } = await humanSql("your query", { prismaClient: prisma });
} catch (err) {
  // only thrown after all 3 attempts failed
  console.error("could not generate valid code:", err.message);
}
```

---

## Troubleshooting

**`HUMANSQL_API_KEY is not set`**
Add `HUMANSQL_API_KEY=your-key` to your `.env` file in the project root.

**`No database configuration found`**
Make sure one of the following exists in your project root:
- `prisma/schema.prisma`
- `drizzle.config.js`
- `DATABASE_URL` in `.env`

**`"pg" is required for PostgreSQL`**
Install the missing driver: `npm install pg`

**AI generates wrong table/column names**
The AI only knows what's in your schema. Make sure it's accurate and up to date — e.g. run `npx prisma db push` if using Prisma.

**Prisma: `Argument 'not' must not be null`**
Known AI mistake — the self-correction loop will automatically retry and fix it.

**Drizzle: `column must appear in GROUP BY`**
The retry loop catches this. If it fails repeatedly, try rephrasing your query to be more specific.

---

## License

MIT © [AlphaVIE](https://github.com/AlphaVIE)
