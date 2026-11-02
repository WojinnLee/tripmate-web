import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export type Tx = Prisma.TransactionClient;
export async function transaction<T>(action: (tx: Tx) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try { return await prisma.$transaction(action, { isolationLevel: "ReadCommitted", maxWait: 10000, timeout: 20000 }); }
    catch (error) {
      if (attempt < 2 && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") continue;
      throw error;
    }
  }
}
