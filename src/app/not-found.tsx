import Link from "next/link";
import { BUTTON_OUTLINE, PageHeader } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader title="There's no page here">
        <p>The link may be old, or have a letter missing.</p>
      </PageHeader>
      <Link href="/" className={`mt-6 ${BUTTON_OUTLINE}`}>
        Go to the overview
      </Link>
    </div>
  );
}
