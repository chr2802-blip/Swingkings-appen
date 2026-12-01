import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { discardPhoto, discardPhotos, discardReplaced, readPhotoChoice, readPhotoChoices, storePhoto, sweepUnclaimedPhotos } from "@/lib/photos";
import { createPost, deleteChatMessage, sendChatMessage } from "@/app/actions/social";
import { POST as upload } from "@/app/api/photos/route";
import { GET as serve } from "@/app/api/photos/[id]/route";
import { PHOTO_FIELD, formData, joinTeam, makeMember, makePhoto, makeSquad, makeTeam, makeUser, signIn } from "../helpers/factories";
import { jpegBytes, pngBytes } from "../helpers/images";

const request = (parts: Record<string, Uint8Array | string>) => {
  const body = new FormData();
  for (const [name, value] of Object.entries(parts)) {
    body.append(name, typeof value === "string" ? value : new File([value as Uint8Array<ArrayBuffer>], `${name}.bin`));
  }
  return new Request("http://localhost/api/photos", { method: "POST", body });
};

const fetchPhoto = (id: string, thumb = false) =>
  serve(new Request(`http://localhost/api/photos/${id}${thumb ? "?size=thumb" : ""}`), { params: Promise.resolve({ id }) });

describe("storePhoto", () => {
  it("measures the bytes themselves and files the picture under the team", async () => {
    const team = await makeTeam();
    const stored = await storePhoto(team.id, jpegBytes(800, 600), pngBytes(80, 60));
    expect(stored.ok).toBe(true);
    const row = await prisma.photo.findUniqueOrThrow({ where: { id: (stored as { id: string }).id } });
    expect(row).toMatchObject({ teamId: team.id, contentType: "image/jpeg", width: 800, height: 600, thumbWidth: 80, thumbHeight: 60 });
  });

  it("refuses a file that is not a picture, and one too large in pixels", async () => {
    const team = await makeTeam();
    expect(await storePhoto(team.id, new TextEncoder().encode("<svg/>"), pngBytes())).toEqual({ ok: false, error: "Billedet skal være JPEG, PNG eller WebP." });
    expect(await storePhoto(team.id, pngBytes(5000, 10), pngBytes())).toEqual({ ok: false, error: "Billedet har for mange pixels." });
    expect(await storePhoto(team.id, pngBytes(), new Uint8Array())).toEqual({ ok: false, error: "Billedet er tomt." });
    expect(await prisma.photo.count()).toBe(0);
  });
});

describe("choosing pictures in a form", () => {
  it("tells apart no field, a cleared field and a picture, and never finds another team's", async () => {
    const team = await makeTeam();
    const other = await makeTeam("Andre");
    const mine = await makePhoto(team.id);
    const theirs = await makePhoto(other.id);
    expect(await readPhotoChoice(formData({}), team.id)).toEqual({ ok: true, photoId: undefined });
    expect(await readPhotoChoice(formData({ [PHOTO_FIELD]: " " }), team.id)).toEqual({ ok: true, photoId: null });
    expect(await readPhotoChoice(formData({ [PHOTO_FIELD]: mine.id }), team.id)).toEqual({ ok: true, photoId: mine.id });
    expect((await readPhotoChoice(formData({ [PHOTO_FIELD]: theirs.id }), team.id)).ok).toBe(false);

    expect(await readPhotoChoices(formData({ [PHOTO_FIELD]: [mine.id, mine.id] }), team.id, 10)).toEqual({ ok: true, photoIds: [mine.id] });
    expect(await readPhotoChoices(formData({}), team.id, 10)).toEqual({ ok: true, photoIds: [] });
  });

  it("throws away only a picture actually replaced", async () => {
    const team = await makeTeam();
    const old = await makePhoto(team.id);
    await discardReplaced(team.id, old.id, undefined);
    await discardReplaced(team.id, old.id, old.id);
    expect(await prisma.photo.count()).toBe(1);
    await discardReplaced(team.id, old.id, null);
    expect(await prisma.photo.count()).toBe(0);
  });

  it("sweeps uploads older than an hour that nothing points at", async () => {
    const { team, anna } = await makeSquad();
    const hourAgo = new Date(Date.now() - 61 * 60 * 1000);
    const abandoned = await makePhoto(team.id, { createdAt: hourAgo });
    const fresh = await makePhoto(team.id);
    const avatar = await makePhoto(team.id, { createdAt: hourAgo });
    const inChat = await makePhoto(team.id, { createdAt: hourAgo });
    await prisma.user.update({ where: { id: anna.id }, data: { photoId: avatar.id } });
    await prisma.chatMessage.create({ data: { teamId: team.id, authorId: anna.id, body: "", photos: { create: { photoId: inChat.id, position: 0 } } } });

    expect(await sweepUnclaimedPhotos(team.id)).toBe(1);
    expect((await prisma.photo.findMany({ select: { id: true } })).map((p) => p.id).sort()).toEqual([fresh.id, avatar.id, inChat.id].sort());
    expect(await prisma.photo.count({ where: { id: abandoned.id } })).toBe(0);
  });
});

describe("POST /api/photos", () => {
  it("stores an upload and answers with its id", async () => {
    const { team, anna } = await makeSquad();
    await signIn(anna);
    const response = await upload(request({ photo: jpegBytes(400, 300), thumb: pngBytes(40, 30) }));
    expect(response.status).toBe(200);
    const { id } = await response.json();
    expect((await prisma.photo.findUniqueOrThrow({ where: { id } })).teamId).toBe(team.id);
  });

  it("refuses the signed-out, a missing part and a file that is not a picture", async () => {
    expect((await upload(request({ photo: pngBytes(), thumb: pngBytes() }))).status).toBe(401);
    const { anna } = await makeSquad();
    await signIn(anna);
    expect((await upload(request({ photo: pngBytes() }))).status).toBe(400);
    expect((await upload(request({ photo: "tekst", thumb: pngBytes() }))).status).toBe(400);
    const bad = await upload(request({ photo: new TextEncoder().encode("GIF89a........................"), thumb: pngBytes() }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "Billedet skal være JPEG, PNG eller WebP." });
    expect((await upload(new Request("http://localhost/api/photos", { method: "POST", body: "x" }))).status).toBe(400);
  });

  it("stops at sixty uploads a quarter of an hour", async () => {
    const { anna } = await makeSquad();
    await signIn(anna);
    for (let i = 0; i < 60; i++) await upload(request({ photo: pngBytes(), thumb: pngBytes() }));
    expect((await upload(request({ photo: pngBytes(), thumb: pngBytes() }))).status).toBe(429);
  }, 30_000);
});

describe("GET /api/photos/<id>", () => {
  it("serves the team's picture and its thumbnail, privately and for a year", async () => {
    const { team, anna } = await makeSquad();
    const photo = await makePhoto(team.id);
    await signIn(anna);
    const full = await fetchPhoto(photo.id);
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("image/png");
    expect(full.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(full.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await full.arrayBuffer())).toEqual(new Uint8Array(photo.bytes!));
    expect(new Uint8Array(await (await fetchPhoto(photo.id, true)).arrayBuffer())).toEqual(new Uint8Array(photo.thumbBytes!));
  });

  it("answers 404 to the signed-out, to another team and to an id that never was", async () => {
    const { team } = await makeSquad();
    const outsider = await makeSquad("Andre");
    const photo = await makePhoto(team.id);
    expect((await fetchPhoto(photo.id)).status).toBe(404);
    await signIn(outsider.anna);
    expect((await fetchPhoto(photo.id)).status).toBe(404);
    expect((await fetchPhoto("findes-ikke")).status).toBe(404);
  });

  it("never reads a picture's bytes out of the database for somebody who may not see it", async () => {
    const { team, anna } = await makeSquad();
    const outsider = await makeSquad("Andre");
    const photo = await makePhoto(team.id);
    const reads = vi.spyOn(prisma.photo, "findUnique");
    const readBytes = () =>
      reads.mock.calls.filter(([args]) => {
        const select = (args as { select?: Record<string, unknown> }).select ?? {};
        return "bytes" in select || "thumbBytes" in select;
      }).length;
    try {
      await signIn(outsider.anna);
      for (const thumb of [false, true]) expect((await fetchPhoto(photo.id, thumb)).status).toBe(404);
      expect(readBytes()).toBe(0);
      // Somebody who may see it gets the bytes, read once the check is passed.
      await signIn(anna);
      expect((await fetchPhoto(photo.id, true)).status).toBe(200);
      expect(readBytes()).toBe(1);
    } finally {
      reads.mockRestore();
    }
  });

  it("serves a person's own picture to anybody who shares a team with them", async () => {
    const first = await makeTeam("Første");
    const second = await makeTeam("Anden");
    const anna = await makeMember(first.id, "Anna");
    await joinTeam(anna.id, second.id);
    const bo = await makeMember(second.id, "Bo");
    const avatar = await makePhoto(first.id);
    await prisma.user.update({ where: { id: anna.id }, data: { photoId: avatar.id } });
    await signIn(bo);
    expect((await fetchPhoto(avatar.id)).status).toBe(200);

    await signIn(await makeUser());
    expect((await fetchPhoto(avatar.id)).status).toBe(404);
  });

  it("serves every picture to the super admin, on whichever team it is filed", async () => {
    const { team } = await makeSquad();
    const other = await makeSquad("Andre");
    const teamPicture = await makePhoto(team.id);
    const avatar = await makePhoto(other.team.id);
    await prisma.user.update({ where: { id: other.anna.id }, data: { photoId: avatar.id } });
    const root = await makeUser({ role: "SUPER_ADMIN" });
    await signIn(root);
    expect((await fetchPhoto(teamPicture.id)).status).toBe(200);
    expect((await fetchPhoto(avatar.id)).status).toBe(200);
    expect((await fetchPhoto("findes-ikke")).status).toBe(404);
  });

  it("never reads a picture's bytes out of the database for somebody who may not see it", async () => {
    const { team, anna } = await makeSquad();
    const outsider = await makeSquad("Andre");
    const photo = await makePhoto(team.id);
    const reads = vi.spyOn(prisma.photo, "findUnique");
    const readBytes = () =>
      reads.mock.calls.filter(([args]) => {
        const select = (args as { select?: Record<string, unknown> }).select ?? {};
        return "bytes" in select || "thumbBytes" in select;
      }).length;
    try {
      await signIn(outsider.anna);
      for (const thumb of [false, true]) expect((await fetchPhoto(photo.id, thumb)).status).toBe(404);
      expect(readBytes()).toBe(0);
      // Somebody who may see it gets the bytes, read once the check is passed.
      await signIn(anna);
      expect((await fetchPhoto(photo.id, true)).status).toBe(200);
      expect(readBytes()).toBe(1);
    } finally {
      reads.mockRestore();
    }
  });
});

describe("pictures already in use", () => {
  it("cannot be attached to a message or a post, so a player cannot delete them by deleting that", async () => {
    const { team, anna, bo } = await makeSquad();
    const logo = await makePhoto(team.id);
    const inPost = await makePhoto(team.id);
    const avatar = await makePhoto(team.id);
    await prisma.team.update({ where: { id: team.id }, data: { photoId: logo.id } });
    await prisma.post.create({ data: { teamId: team.id, authorId: bo.id, photos: { create: { photoId: inPost.id, position: 0 } } } });
    await prisma.user.update({ where: { id: bo.id }, data: { photoId: avatar.id } });

    for (const id of [logo.id, inPost.id, avatar.id]) {
      expect((await readPhotoChoice(formData({ [PHOTO_FIELD]: id }), team.id)).ok).toBe(false);
      expect((await readPhotoChoices(formData({ [PHOTO_FIELD]: id }), team.id, 10)).ok).toBe(false);
    }
    expect((await readPhotoChoice(formData({ [PHOTO_FIELD]: logo.id }), team.id, logo.id)).ok).toBe(true);

    await signIn(anna);
    expect((await sendChatMessage(undefined, formData({ [PHOTO_FIELD]: logo.id })))?.ok).toBe(false);
    expect((await createPost(undefined, formData({ [PHOTO_FIELD]: inPost.id })))?.ok).toBe(false);
    expect(await prisma.photo.count()).toBe(3);
  });

  it("are never deleted by a discard, whoever asks", async () => {
    const { team, anna } = await makeSquad();
    const logo = await makePhoto(team.id);
    await prisma.team.update({ where: { id: team.id }, data: { photoId: logo.id } });
    await discardPhoto(team.id, logo.id);
    await discardPhotos(team.id, [logo.id, null, undefined]);
    expect(await prisma.photo.count({ where: { id: logo.id } })).toBe(1);

    // The ordinary route still works: a message's own picture goes with the message.
    const own = await makePhoto(team.id);
    await signIn(anna);
    await sendChatMessage(undefined, formData({ [PHOTO_FIELD]: own.id }));
    const message = await prisma.chatMessage.findFirstOrThrow({ where: { authorId: anna.id } });
    expect(await deleteChatMessage(undefined, formData({ id: message.id }))).toEqual({ ok: true });
    expect(await prisma.photo.count({ where: { id: own.id } })).toBe(0);
    expect(await prisma.team.findUniqueOrThrow({ where: { id: team.id } })).toMatchObject({ photoId: logo.id });
  });
});
