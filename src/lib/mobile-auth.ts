import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./db";
import { createSessionResponse } from "./auth-session";

export const mobileSecretPattern = /^[A-Za-z0-9_-]{43}$/;

function hash(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

export async function issueMobileCode(userId: string, challenge: string) {
  const code = randomBytes(32).toString("base64url");
  const now = new Date();
  await prisma.verificationToken.deleteMany({ where: { identifier: { startsWith: "android:" }, expires: { lte: now } } });
  await prisma.verificationToken.create({ data: {
    identifier: `android:${challenge}:${userId}`, token: hash(code), expires: new Date(now.getTime() + 120_000),
  } });
  return code;
}

export async function exchangeMobileCode(code: string, verifier: string) {
  const token = hash(code);
  const prefix = `android:${hash(verifier)}:`;
  return prisma.$transaction(async tx => {
    const entry = await tx.verificationToken.findUnique({ where: { token } });
    if (!entry?.identifier.startsWith(prefix)) return null;
    const removed = await tx.verificationToken.deleteMany({
      where: { token, identifier: entry.identifier, expires: { gt: new Date() } },
    });
    if (removed.count !== 1) return null;
    return createSessionResponse(entry.identifier.slice(prefix.length), tx);
  });
}
