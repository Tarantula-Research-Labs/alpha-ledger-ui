import type { Metadata } from "next";
import { ChatsPage } from "@/features/chats/ChatsPage";

export const metadata: Metadata = { title: "Chat" };

export default function Chat() {
  return <ChatsPage />;
}
