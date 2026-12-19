import { redirect } from "next/navigation";

/** The tab's old address: the members table is now the Spillere tab of the team settings. */
export default function OldRightsPage() {
  redirect("/hold/spillere");
}
