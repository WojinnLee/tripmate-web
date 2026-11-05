import dotenv from "dotenv";
import { hash } from "@node-rs/argon2";
dotenv.config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  if (!process.env.ADMIN_NAME?.trim()) throw new Error("ADMIN_NAME required");
  const { registerSchema } = await import("../src/lib/validations/business");
  const input = registerSchema.parse({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD, fullName: process.env.ADMIN_NAME });
  delete process.env.ADMIN_PASSWORD;
  const { prisma } = await import("../src/lib/prisma");
  try {
    if (await prisma.users.findUnique({ where: { email: input.email } })) throw new Error("Account already exists; no automatic promotion or password overwrite");
    const user = await prisma.users.create({ data: { email: input.email, full_name: input.fullName, password_hash: await hash(input.password), role: "ADMIN" }, select: { id: true, email: true, role: true } });
    console.log(JSON.stringify(user));
  } finally { await prisma.$disconnect(); }
}
main().catch(() => { console.error("Admin creation failed: required ADMIN_EMAIL, ADMIN_NAME, unique email, password 8–12 characters. Secrets suppressed."); process.exitCode = 1; });
