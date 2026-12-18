"use client";

/**
 * Onboarding form — client component.
 *
 * Two inputs:
 *   - Artists: textarea, one per line (10-50 required)
 *   - Tags: multi-select chips from a fixed list (at least 3 required)
 *
 * On submit, POST to /api/onboarding which persists the seed and kicks
 * off the agent's centroid build. On success, route to /onboarding/done.
 *
 * Validation is duplicated in the API route — client-side is friction
 * reduction (highlight problems before submit), server-side is the real
 * gate. Both use the same min/max constants.
 */
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { MAX_ARTISTS, MIN_ARTISTS, MIN_TAGS, mergeArtists, uniqueNames } from "../../lib/taste";

// Curated chip vocabulary. Tags here MUST match what the scoring layer
// boosts on — tags from sources' genre_affinity and LLM-extracted blurbs
// are normalized to this shortlist. Adding a chip here without backing
// it in the source taxonomy means the user picks something that never
// matches a release.
//
// Order is by family (electronic → guitar-driven → soul/jazz/r&b →
// country/folk → metal/punk → niche/experimental) so users can scan.
const TAG_OPTIONS = [
  // Electronic
  "electronic",
  "techno",
  "house",
  "minimal",
  "trance",
  "drum & bass",
  "breakbeat",
  "jungle",
  "garage",
  "idm",
  "downtempo",
  "trip-hop",
  "ambient",
  "drone",
  "dub",
  "experimental",
  "noise",
  // Indie / rock
  "indie",
  "alternative",
  "rock",
  "psych",
  "shoegaze",
  "dream pop",
  "post-rock",
  "post-punk",
  "new wave",
  "prog",
  "math rock",
  // Pop / soul / jazz
  "pop",
  "soul",
  "r&b",
  "hip-hop",
  "jazz",
  "gospel",
  "blues",
  "afrobeats",
  // Folk / country / Americana
  "folk",
  "country",
  "americana",
  "bluegrass",
  // Metal / punk / hardcore
  "metal",
  "punk",
  "hardcore",
  "emo",
  // World / classical / niche
  "world",
  "latin",
  "classical",
  "field recording",
];

// Effective cap is the vocabulary size — picking every chip is "I am
// a generalist." Anything below MIN_TAGS still surfaces as an error
// but there's no upper bound the user can hit.
const MAX_TAGS = TAG_OPTIONS.length;

export function OnboardingForm() {
  const router = useRouter();
  const [artistsText, setArtistsText] = useState("");
  const [tags, setTags] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Spotify playlist import — optional shortcut to pre-fill the textarea
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [playlistStatus, setPlaylistStatus] = useState<string | null>(null);
  const [playlistLoading, setPlaylistLoading] = useState(false);

  const lines = artistsText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

  const artists = uniqueNames(lines);

  const importFromPlaylist = async () => {
    if (!playlistUrl.trim()) {
      setPlaylistStatus("Paste a Spotify playlist URL first.");
      return;
    }
    setPlaylistStatus(null);
    setPlaylistLoading(true);
    try {
      const res = await fetch("/api/onboarding/parse-playlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playlist_url: playlistUrl.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        artists?: string[];
        error?: string;
      };
      if (!res.ok) {
        setPlaylistStatus(body.error || `Couldn't load (${res.status}).`);
        return;
      }
      const fetched = body.artists ?? [];
      if (fetched.length === 0) {
        setPlaylistStatus(
          "No artists available. Try a public playlist created by a listener, or enter artists below.",
        );
        return;
      }
      const { result, added, skipped } = mergeArtists(artists, fetched);
      setArtistsText(result.join("\n"));
      setError(null);
      setPlaylistStatus(
        `Added ${added} ${added === 1 ? "artist" : "artists"} from the playlist.` +
        (skipped ? ` Skipped ${skipped} to stay within the 50-artist limit.` : ""),
      );
    } catch (e) {
      setPlaylistStatus(e instanceof Error ? e.message : "Network error");
    } finally {
      setPlaylistLoading(false);
    }
  };

  const toggleTag = (tag: string) => {
    setError(null);
    setTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) {
        next.delete(tag);
      } else if (next.size < MAX_TAGS) {
        // Refuse the add when at the cap. Without this, users picked
        // 20 chips, ran straight into the artists-too-few message,
        // and never saw the tag-count violation surfaced.
        next.add(tag);
      }
      return next;
    });
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Collect ALL validation problems so the user sees every issue in
    // one pass — first-fail returns made the form feel like a
    // whack-a-mole.
    const problems: string[] = [];
    if (artists.length < MIN_ARTISTS) {
      problems.push(
        `Need ${MIN_ARTISTS - artists.length} more artist${
          MIN_ARTISTS - artists.length === 1 ? "" : "s"
        }.`,
      );
    } else if (artists.length > MAX_ARTISTS) {
      problems.push(`Trim to ${MAX_ARTISTS} artists or fewer.`);
    }
    if (tags.size < MIN_TAGS) {
      problems.push(
        `Pick ${MIN_TAGS - tags.size} more tag${
          MIN_TAGS - tags.size === 1 ? "" : "s"
        }.`,
      );
    } else if (tags.size > MAX_TAGS) {
      // Belt-and-suspenders: toggleTag prevents reaching this state on
      // new selections, but a stale form (e.g. constants tightened
      // after the user loaded the page) could still trip it.
      problems.push(`Deselect ${tags.size - MAX_TAGS} tags.`);
    }
    if (problems.length > 0) {
      setError(problems.join(" "));
      return;
    }

    startTransition(async () => {
      try {
        const res = await fetch("/api/onboarding", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ artists, tags: [...tags] }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          setError(body.error || `Server returned ${res.status}`);
          return;
        }
        router.push("/onboarding/done");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Network error");
      }
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-10">
      {/* Spotify playlist import (optional shortcut) */}
      <div>
        <label
          htmlFor="playlist"
          className="block font-display italic text-[20px] text-ink"
        >
          Have a playlist? Paste it.
        </label>
        <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-soft">
          Optional · Public Spotify playlist link, URI or ID
        </p>
        <div className="mt-3 flex flex-col sm:flex-row gap-2">
          <input
            id="playlist"
            type="text"
            disabled={playlistLoading || pending}
            value={playlistUrl}
            onChange={(e) => { setPlaylistUrl(e.target.value); setPlaylistStatus(null); }}
            placeholder="https://open.spotify.com/playlist/…"
            className="flex-1 rounded border border-ink/20 bg-paper px-3 py-2 font-body text-[15px] text-ink focus:border-coral focus:outline-none"
          />
          <button
            type="button"
            onClick={importFromPlaylist}
            disabled={playlistLoading || pending}
            className="px-4 py-2 rounded-full border border-ink text-ink font-mono text-[11px] uppercase tracking-[0.18em] disabled:opacity-50 hover:bg-ink hover:text-paper transition-colors"
          >
            {playlistLoading ? "Loading…" : "Import artists"}
          </button>
        </div>
        {playlistStatus && (
          <p role="status" className="mt-2 font-body italic text-[13px] text-ink-soft">
            {playlistStatus}
          </p>
        )}
      </div>

      {/* Artists */}
      <div>
        <label
          htmlFor="artists"
          className="block font-display italic text-[20px] text-ink"
        >
          Artists you actually listen to
        </label>
        <p
          className={
            "mt-1 font-mono text-[11px] uppercase tracking-[0.18em] " +
            (artists.length > MAX_ARTISTS ||
            (artists.length > 0 && artists.length < MIN_ARTISTS)
              ? "text-coral"
              : "text-ink-soft")
          }
        >
          One per line · {artists.length}/{MAX_ARTISTS} unique
          {lines.length > artists.length && " · duplicates ignored"}
          {artists.length < MIN_ARTISTS &&
            artists.length > 0 &&
            ` · need ${MIN_ARTISTS - artists.length} more`}
        </p>
        <textarea
          id="artists"
          name="artists"
          rows={12}
          value={artistsText}
          disabled={playlistLoading || pending}
          onChange={(e) => { setArtistsText(e.target.value); setError(null); setPlaylistStatus(null); }}
          className="mt-3 w-full rounded border border-ink/20 bg-paper px-3 py-2 font-body text-[15px] leading-relaxed text-ink focus:border-coral focus:outline-none"
          placeholder={"Burial\nFour Tet\nBuilt to Spill\n..."}
        />
      </div>

      {/* Tags */}
      <div>
        <span className="block font-display italic text-[20px] text-ink">
          Genres that feel honest
        </span>
        <p
          className={
            "mt-1 font-mono text-[11px] uppercase tracking-[0.18em] " +
            (tags.size > 0 && tags.size < MIN_TAGS
              ? "text-coral"
              : "text-ink-soft")
          }
        >
          Pick at least {MIN_TAGS} · {tags.size} selected
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {TAG_OPTIONS.map((tag) => {
            const on = tags.has(tag);
            // At the cap, unselected chips dim out — the click is a
            // no-op (toggleTag refuses). Selected chips stay clickable
            // so the user can deselect to make room.
            const atCap = !on && tags.size >= MAX_TAGS;
            return (
              <button
                type="button"
                key={tag}
                onClick={() => toggleTag(tag)}
                aria-pressed={on}
                disabled={atCap || pending}
                className={
                  "px-3 py-1.5 rounded-full text-[13px] font-body border transition-colors " +
                  (on
                    ? "bg-coral text-paper border-coral"
                    : atCap
                    ? "bg-paper text-ink/30 border-ink/10 cursor-not-allowed"
                    : "bg-paper text-ink border-ink/25 hover:border-ink/50")
                }
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <p role="alert" className="font-body text-[14px] text-coral italic">{error}</p>
      )}

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={pending || playlistLoading}
          className="px-6 py-2.5 rounded-full bg-ink text-paper font-mono text-[12px] uppercase tracking-[0.18em] disabled:opacity-50"
        >
          {pending ? "Saving…" : "Set my taste"}
        </button>
        <span className="font-body italic text-[13px] text-ink-soft">
          Saving sets up your weekly email digest.
        </span>
      </div>
    </form>
  );
}
