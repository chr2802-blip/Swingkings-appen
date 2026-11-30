import { requireTeamUser } from "@/lib/auth";
import { canAdministerTeam } from "@/lib/access";
import { latestMessages, markChatSeen } from "@/lib/chat";
import { ChatRoom } from "@/components/chat-room";
import { teamRoster } from "@/lib/roster";

export default async function ChatPage() {
  const user = await requireTeamUser();
  const [page, roster] = await Promise.all([latestMessages(user.teamId, user.id), teamRoster(user.teamId), markChatSeen(user.teamId, user.id)]);
  const members = roster.map((m) => ({ userId: m.userId, name: m.name, photoId: m.photoId }));
  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold">Chat</h1>
      <ChatRoom initial={page} viewerId={user.id} canModerate={canAdministerTeam(user, user.teamId)} members={members} />
    </div>
  );
}
