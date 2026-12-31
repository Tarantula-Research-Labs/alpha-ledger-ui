import type { Metadata } from "next";
import { HistoryPage } from "@/features/playlists/HistoryPage";

export const metadata: Metadata = { title: "Playlists history" };

export default function PlaylistsHistory() {
  return <HistoryPage />;
}
