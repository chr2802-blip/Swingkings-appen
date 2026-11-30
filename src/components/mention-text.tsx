import { PlayerLink } from "@/components/player-link";
import { mentionSegments, type MentionMember } from "@/lib/mentions";

/**
 * Words with the teammates tagged in them ("@Anna") as links to their page, and "@alle"
 * in bold. Read against the team's roster, as when the words were saved. `onAccent` for
 * words on the team's colour (one's own chat message), where the accent would not show.
 */
export function MentionText({ body, members, onAccent = false }: { body: string; members: MentionMember[]; onAccent?: boolean }) {
  const tone = onAccent ? "font-semibold underline underline-offset-2" : "font-semibold text-[var(--accent-text)]";
  return (
    <>
      {mentionSegments(body, members).map((segment, index) =>
        segment.userId ? (
          <PlayerLink key={index} userId={segment.userId} className={tone}>
            {segment.text}
          </PlayerLink>
        ) : segment.everyone ? (
          <strong key={index} className={tone}>
            {segment.text}
          </strong>
        ) : (
          segment.text
        ),
      )}
    </>
  );
}
