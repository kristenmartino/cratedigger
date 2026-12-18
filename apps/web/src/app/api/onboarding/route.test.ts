import { expect, it, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { POST as parse } from "./parse-playlist/route";
import { mergeArtists, uniqueNames } from "../../../lib/taste";

const { save, auth } = vi.hoisted(() => ({ save: vi.fn(), auth: vi.fn() }));
vi.mock("@clerk/nextjs/server", () => ({ auth }));
vi.mock("@cratedigger/db", () => ({
  schema: { users: { clerkId: "test" }, tasteProfiles: { userId: "test" } },
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [{id:"fixture"}] }) }) }),
    insert: () => ({ values: (value: unknown) => ({ onConflictDoUpdate: () => save(value) }) }),
  },
}));
const artists = Array.from({length:10}, (_,i) => "Artist " + i);
const tags = ["jazz","rock","folk"];
const req = (body: unknown) => new NextRequest("https://example.test/api/onboarding", {
  method:"POST", body:JSON.stringify(body),
});
beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({userId:"fictional"});
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}")));
  vi.stubEnv("PIPELINE_API_KEY", "test-only");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("saves a distinct seed and dispatches only the profile builder to a mock",async () => {
  const r = await POST(req({artists:[...artists," artist 0 "],tags}));
  expect(r.status).toBe(200);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({seed: {version:1,kind:"manual",artists,tags}}));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/v1\/build-taste-profile$/),expect.anything());
});
it("rejects duplicate-padded artists and tags before saving", async () => {
  expect((await POST(req({artists:[...artists.slice(1),"ARTIST 1"],tags}))).status).toBe(400);
  expect((await POST(req({artists,tags:["jazz","Jazz","folk"]}))).status).toBe(400);
  expect(save).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
it("keeps manual choices and caps distinct imports", () => {
  const result = mergeArtists(artists, ["artist 0",...Array.from({length:44},(_,i)=>"New "+i)]);
  expect(result.added).toBe(40);
  expect(result.skipped).toBe(4);
  expect(result.result.slice(0,10)).toEqual(artists);
  expect(uniqueNames(["  ", "One","one "])).toEqual(["One"]);
});
it("does not show the agent's raw error to readers",async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response('{"detail":"fixture"}',{status:400}));
  const r=await parse(req({playlist_url:"example"}));
  expect(r.status).toBe(400);
  expect((await r.json()).error).toMatch(/^Enter a Spotify playlist/);
});
