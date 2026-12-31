import type { Metadata } from "next";
import { GoalPage } from "@/features/goals/GoalPage";

export const metadata: Metadata = { title: "Goal" };

export default async function Goal({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GoalPage key={id} id={id} />;
}
