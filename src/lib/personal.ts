import { prisma } from "@/lib/db";
import type { AuthUser } from "@/lib/authz";
import { canonicalExerciseName } from "@/lib/my-exercises";

/**
 * Personal tools (own exercise list, gyms, start-day dates) are switched on per
 * client. Only the client themselves can pick a gym or change these settings;
 * their trainer sees the gym on a workout but never gets the controls.
 */

export type PersonalAccess = {
  /** personalTools is on for this client. */
  enabled: boolean;
  /** The signed-in user is this client (not their trainer). */
  isOwner: boolean;
};

type Db = Pick<typeof prisma, "client">;

export async function isPersonalClient(clientId: string, db: Db = prisma): Promise<boolean> {
  const client = await db.client.findUnique({
    where: { id: clientId },
    select: { personalTools: true },
  });
  return client?.personalTools === true;
}

export async function getPersonalAccess(clientId: string): Promise<PersonalAccess> {
  // Imported lazily (as elsewhere) so modules that only need the pure helpers stay light.
  const { auth } = await import("@/auth");
  const [session, client] = await Promise.all([
    auth(),
    prisma.client.findUnique({
      where: { id: clientId },
      select: { personalTools: true, userId: true },
    }),
  ]);
  const enabled = client?.personalTools === true;
  const user = session?.user as AuthUser | undefined;
  const isOwner =
    enabled && !!user?.id && user.role === "CLIENT" && client?.userId === user.id;
  return { enabled, isOwner };
}

/** Owner-only guard for gym and exercise-setting writes. */
export async function assertPersonalOwner(clientId: string): Promise<void> {
  const access = await getPersonalAccess(clientId);
  if (!access.isOwner) throw new Error("Only available on your own account.");
}

/** Gyms for the picker, most recently used first (that one is the default). */
export async function listGymsForClient(clientId: string) {
  return prisma.gym.findMany({
    where: { clientId },
    orderBy: [{ lastUsedAt: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }],
    select: { id: true, name: true, lastUsedAt: true },
  });
}

/**
 * The owner's own exercise list: every exercise in their history under its
 * clean name, alphabetical. Built from what they've actually done, so it grows
 * on its own as new exercises are logged.
 */
export async function listMyExercises(clientId: string): Promise<{ id: string; name: string }[]> {
  const rows = await prisma.exercise.findMany({
    where: { deletedAt: null, session: { clientId } },
    distinct: ["name"],
    select: { name: true },
  });
  const byKey = new Map<string, string>();
  for (const r of rows) {
    const clean = canonicalExerciseName(r.name);
    const key = clean.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, clean);
  }
  return [...byKey.values()]
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }))
    .map((name) => ({ id: `my:${name}`, name }));
}
