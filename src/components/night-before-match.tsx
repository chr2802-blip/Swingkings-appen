"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Modal, ModalBody, ModalFooter } from "@/components/modal";
import { Button } from "@/components/ui";
import { nightBeforeMatch } from "@/lib/easter-eggs";
import { readInZone } from "@/lib/time";

type Fixture = { id: string; opponent: string; startsAt: string };

/**
 * On the front page between midnight and six, when the team plays later that day: "Burde du
 * ikke sove?", with the same picture as "Fortsæt uden appen". Read on the phone's own clock,
 * once a night per match.
 */
export function NightBeforeMatch({ match }: { match: Fixture | null }) {
  const [open, setOpen] = useState(false);
  const [kickoff, setKickoff] = useState("");
  useEffect(() => {
    if (!match) return;
    const tonight = nightBeforeMatch(new Date(), [{ ...match, startsAt: new Date(match.startsAt) }]);
    if (!tonight) return;
    const key = `swingkings:night:${match.id}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      // Without storage it may come again tonight; that is all.
    }
    setKickoff(readInZone(tonight.startsAt, "HH:mm"));
    setOpen(true);
  }, [match]);
  if (!match) return null;
  return (
    <Modal open={open} onClose={() => setOpen(false)} title="Burde du ikke sove?" size="drawer">
      <ModalBody className="space-y-4 text-center">
        <Image
          src="/glem-det.jpg"
          alt=""
          width={600}
          height={1336}
          className="animate-pop mx-auto h-[45vh] w-auto max-w-full rounded-2xl object-cover shadow-md"
        />
        <p className="font-display text-2xl leading-tight">
          Der er kamp mod {match.opponent} kl. {kickoff} i dag. Læg telefonen og sov!
        </p>
      </ModalBody>
      <ModalFooter>
        <Button className="w-full py-3" onClick={() => setOpen(false)}>
          Ja ja, godnat 😴
        </Button>
      </ModalFooter>
    </Modal>
  );
}
