import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChristmasPreview } from "./preview";

export const metadata: Metadata = {
  title: "Weihnachtsfeier · Designvorschau",
  robots: { index: false, follow: false },
};

export default function ChristmasPreviewPage() {
  // This design review is deliberately local-only, never a public invitation route.
  if (process.env.NODE_ENV !== "development") notFound();
  return <ChristmasPreview />;
}
