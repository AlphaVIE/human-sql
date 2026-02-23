# human-sql 🧠🗄️

Query any SQL database in plain human language — powered by AI.  
Works with **Prisma**, **Drizzle ORM**, or a raw **`DATABASE_URL`** — no config required.

```bash
npm install human-sql
```

---

## Setup

Add the following to your `.env`:

```env
HUMANSQL_API_KEY=sk-...       # required — OpenAI or compatible API key
HUMANSQL_MODEL=gpt-4o         # optional — default: gpt-4o
HUMANSQL_OPEN_AI_URL=...      # optional — default: https://api.openai.com/v1
```

Works with any OpenAI-compatible provider: OpenRouter, Azure OpenAI, Ollama, DeepSeek, etc.

---

## Usage

### Raw SQL (no ORM needed)

```js
const humanSql = require("human-sql");

const { result, generatedCode } = await humanSql(
  "get all users who placed at least 2 orders",
);

console.log(generatedCode); // SELECT u.* FROM users u JOIN ...
console.log(result); // [{ id: 1, name: "Alice", ... }, ...]
```

Just set `DATABASE_URL` (or `POSTGRES_URL` / `MYSQL_URL` / `SQLITE_URL`) in your `.env` — human-sql auto-detects the dialect and introspects your schema.

---

### With Prisma

```js
const humanSql = require("human-sql");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const { result } = await humanSql("get all active products sorted by price", {
  prismaClient: prisma,
});
```

---

### With Drizzle ORM

```js
const humanSql = require("human-sql");
const { db } = require("./lib/drizzle");
const schema = require("./lib/schema");

const { result } = await humanSql("top 5 customers by total order value", {
  drizzleClient: db,
  drizzleSchema: schema,
});
```

---

### Express.js

```js
const express = require("express");
const humanSql = require("human-sql");

const app = express();
app.use(express.json());

app.post("/query", async (req, res) => {
  try {
    const result = await humanSql(req.body.query);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});
```

---

### Next.js (App Router)

```js
// app/api/query/route.js
import humanSql from "human-sql";

export async function POST(req) {
  const { query } = await req.json();
  const result = await humanSql(query);
  return Response.json({ data: result });
}
```

---

## Options

| Option          | Type            | Description                                                    |
| --------------- | --------------- | -------------------------------------------------------------- |
| `cwd`           | `string`        | Working directory for ORM detection (default: `process.cwd()`) |
| `prismaClient`  | `PrismaClient`  | Your Prisma client instance                                    |
| `drizzleClient` | `DrizzleClient` | Your Drizzle client instance                                   |
| `drizzleSchema` | `object`        | Your Drizzle schema (all table exports)                        |
| `schemaPath`    | `string`        | Manual path to schema file (overrides auto-detection)          |
| `dryRun`        | `boolean`       | Return generated code without executing it                     |
| `forceOrm`      | `object`        | Fully override ORM auto-detection                              |

---

## Environment Variables

| Variable                                                     | Required       | Default                     |
| ------------------------------------------------------------ | -------------- | --------------------------- |
| `HUMANSQL_API_KEY`                                           | ✅             | —                           |
| `HUMANSQL_MODEL`                                             | ❌             | `gpt-4o`                    |
| `HUMANSQL_OPEN_AI_URL`                                       | ❌             | `https://api.openai.com/v1` |
| `DATABASE_URL` / `POSTGRES_URL` / `MYSQL_URL` / `SQLITE_URL` | ✅ (if no ORM) | —                           |

---

## How It Works

1. **Detects** your setup — Prisma schema, Drizzle config, or `DATABASE_URL` in `.env`
2. **Extracts** your schema — tables, columns, relations (via file or live DB introspection)
3. **Sends** your natural language query + schema to the AI
4. **Executes** the generated code against your database
5. **Auto-retries** up to 3 times if the AI generates invalid code, feeding the error back for self-correction

---

## Supported Databases

| Database   | Raw SQL | Prisma | Drizzle |
| ---------- | ------- | ------ | ------- |
| PostgreSQL | ✅      | ✅     | ✅      |
| MySQL      | ✅      | ✅     | ✅      |
| SQLite     | ✅      | ✅     | ✅      |
| MSSQL      | ✅      | ✅     | ❌      |

---

## License

MIT © [AlphaVIE](https://github.com/AlphaVIE)
