import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getClientSessionsPaginated } from "@/lib/db/workouts";
import { formatHeight, formatWeight } from "@/lib/units";
import { createSession } from "@/app/actions/sessions";
import { listExerciseCatalog } from "@/app/actions/exercises";
import { listTrainerExercisesForClient } from "@/app/actions/trainer-exercises";
import { requireUser, assertClientAccess } from "@/lib/authz";
import { AddSessionButton } from "@/app/clients/[id]/AddSessionButton";
import { AddBiometricsButton } from "@/app/clients/[id]/AddBiometricsButton";
import { SessionBlock } from "@/app/clients/[id]/SessionBlock";
import { LoadMoreSessions } from "@/app/clients/[id]/LoadMoreSessions";
import { ClientSessionsEmptyState } from "@/app/clients/[id]/ClientSessionsEmptyState";
import { getPersonalAccess, listGymsForClient, listMyExercises } from "@/lib/personal";

export default async function ClientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ take?: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();
  await assertClientAccess(id);
  const isClient = user.role === "CLIENT";

  const { take: takeParam } = await searchParams;
  const take = Math.min(
    Math.max(parseInt(takeParam ?? "20", 10) || 20, 20),
    100
  );

  const client = await prisma.client.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      age: true,
      heightCm: true,
      bodyWeightKg: true,
      trainerId: true,
    },
  });
  if (!client) notFound();

  // Personal tools: the client's own clean exercise list and gyms. Only the
  // client themselves gets these controls; their trainer's view is unchanged.
  const access = await getPersonalAccess(id);
  const personalList = access.isOwner;
  const [{ sessions, hasMore }, catalog, gyms] = await Promise.all([
    getClientSessionsPaginated({ clientId: id, take }),
    personalList
      ? listMyExercises(id)
      : client.trainerId
        ? listTrainerExercisesForClient(client.trainerId)
        : listExerciseCatalog(),
    access.isOwner ? listGymsForClient(id) : Promise.resolve([]),
  ]);
  const personal = access.enabled ? { isOwner: access.isOwner, gyms } : null;

  return (
    <div>
      {!isClient && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Link
            href="/"
            className="text-secondary hover:text-secondary-hover hover:underline outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 rounded shrink-0 text-sm"
          >
            ← Clients
          </Link>
          <Link
            href={`/charts?clientId=${id}`}
            className="btn-primary text-sm"
          >
            View Charts
          </Link>
          <Link
            href={`/clients/${id}/calendar`}
            className="btn-primary text-sm"
          >
            Calendar
          </Link>
          <Link
            href={`/clients/${id}/edit`}
            className="btn-primary text-sm"
          >
            Manage This Account
          </Link>
        </div>
      )}
      {/* Client name and bio */}
      <h1 className="mb-1 break-words text-2xl font-bold text-[var(--text)]">
        {client.name}
      </h1>
      <p className="mb-6 text-sm text-muted">
        {client.age}y · {formatHeight(client.heightCm)} ·{" "}
        {formatWeight(client.bodyWeightKg)}
      </p>
      <div className="mb-8 flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:gap-4">
        <AddSessionButton
          clientId={id}
          createSession={createSession}
          className="w-full md:w-auto"
          canUseTemplates={!isClient}
        />
        <AddBiometricsButton clientId={id} className="w-full md:w-auto" />
      </div>
      <div className="space-y-8">
        {sessions.length === 0 ? (
          <ClientSessionsEmptyState isClient={isClient} />
        ) : (
          <>
            {sessions.map((session) => (
              <SessionBlock
                key={session.id}
                session={session}
                catalog={catalog}
                trainerId={client.trainerId}
                showPreviousBest
                canAddNewExercise={!isClient || personalList}
                isClient={isClient}
                clientName={client.name}
                personal={personal}
                personalList={personalList}
              />
            ))}
            <LoadMoreSessions
              clientId={id}
              hasMore={hasMore}
              currentTake={take}
            />
          </>
        )}
      </div>
    </div>
  );
}
