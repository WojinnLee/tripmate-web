import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as {
    prisma?: PrismaClient;
};

function buildSslConfig() {
    const sslEnabled =
        process.env.DATABASE_SSL === "true" || process.env.DATABASE_SSL === "1";
    if (!sslEnabled) {
        return undefined;
    }

    const ca = process.env.DATABASE_SSL_CA?.trim();
    return {
        rejectUnauthorized:
            process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false",
        ...(ca ? { ca: ca.replace(/\\n/g, "\n") } : {}),
    };
}

function resolveConnectionLimit() {
    const configured = Number(process.env.DATABASE_CONNECTION_LIMIT);
    if (Number.isInteger(configured) && configured >= 1 && configured <= 20) {
        return configured;
    }

    const isServerlessOrProd =
        process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
    return isServerlessOrProd ? 2 : 5;
}

function createPrismaClient() {
    const ssl = buildSslConfig();
    const adapter = new PrismaMariaDb({
        host: process.env.DATABASE_HOST!,
        port: Number(process.env.DATABASE_PORT || 3306),
        user: process.env.DATABASE_USER!,
        password: process.env.DATABASE_PASSWORD!,
        database: process.env.DATABASE_NAME!,
        connectionLimit: resolveConnectionLimit(),
        connectTimeout: 10000,
        idleTimeout: 30,
        ...(ssl ? { ssl } : {}),
    });

    return new PrismaClient({ adapter });
}

export const prisma =
    globalForPrisma.prisma ?? createPrismaClient();

globalForPrisma.prisma = prisma;
