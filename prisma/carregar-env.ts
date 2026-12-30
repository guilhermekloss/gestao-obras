import { existsSync } from "node:fs";

// O Prisma 7 não lê mais o .env sozinho. Variável já definida no ambiente prevalece.
if (existsSync(".env")) process.loadEnvFile(".env");
