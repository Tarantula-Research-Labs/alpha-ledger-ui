import type { Metadata } from "next";
import { SortPage } from "@/features/playlists/SortPage";

export const metadata: Metadata = { title: "Sort playlists" };

export default function PlaylistsSort() {
  return <SortPage />;
}
