import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { fullKey, getObject, storageConfig, thumbKey } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * Serves a stored picture to somebody on the team it belongs to — and a person's own
 * picture to anybody who shares a team with them, wherever it happens to be filed, and a
 * club post's pictures to everybody on the teams it is shown to. The
 * super admin, who may look into every team, is served every picture.
 * Anything else is "not found", the same as an id that never existed.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return new Response("Not found", { status: 404 });

  const thumb = new URL(request.url).searchParams.get("size") === "thumb";
  // Who may see it is asked first, of the row without its bytes: a picture somebody may not
  // see is never read out of the database. Reached by id across teams on purpose, then checked.
  const photo = await prisma.photo.findUnique({ where: { id }, select: { teamId: true, contentType: true, storageKey: true } });
  if (!photo) return new Response("Not found", { status: 404 });

  const teamIds = user.teams.map((team) => team.id);
  const reachable = user.role === "SUPER_ADMIN" || photo.teamId === user.teamId || teamIds.includes(photo.teamId);
  const teammatesOwn =
    !reachable &&
    teamIds.length > 0 &&
    (await prisma.user.count({
      where: { photoId: id, memberships: { some: { teamId: { in: teamIds } } } },
    })) > 0;
  // A club post's pictures are filed under the team they were uploaded on, and shown to
  // every team the post is shared with.
  const onClubPost =
    !reachable &&
    !teammatesOwn &&
    teamIds.length > 0 &&
    (await prisma.postPhoto.count({ where: { photoId: id, post: { teams: { some: { teamId: { in: teamIds } } } } } })) > 0;
  if (!reachable && !teammatesOwn && !onClubPost) return new Response("Not found", { status: 404 });

  const headers: Record<string, string> = {
    "content-type": photo.contentType,
    // A picture is never edited in place: replacing one stores a new row.
    "cache-control": "private, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  };

  if (photo.storageKey) {
    // The session has been checked above; the bucket itself is private, so this is the only way in.
    const storage = storageConfig();
    if (!storage) return new Response("Storage is not configured", { status: 503 });
    let object: Response | null;
    try {
      object = await getObject(storage, thumb ? thumbKey(photo.storageKey) : fullKey(photo.storageKey));
    } catch {
      return new Response("Storage failed", { status: 502, headers: { "cache-control": "no-store" } });
    }
    if (!object?.body) return new Response("Not found", { status: 404 });
    const length = object.headers.get("content-length");
    if (length) headers["content-length"] = length;
    return new Response(object.body, { headers });
  }

  const stored = thumb
    ? (await prisma.photo.findUnique({ where: { id }, select: { thumbBytes: true } }))?.thumbBytes
    : (await prisma.photo.findUnique({ where: { id }, select: { bytes: true } }))?.bytes;
  if (!stored) return new Response("Not found", { status: 404 });
  const bytes = stored;
  headers["content-length"] = String(bytes.length);
  return new Response(new Uint8Array(bytes), { headers });
}
