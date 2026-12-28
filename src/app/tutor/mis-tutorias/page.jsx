import { Suspense } from "react";
import MySessions from "../../components/MySessions/MySessions";

// Suspense: the list reads its filters from the address.
export default function TutorSessionsPage() {
  return <Suspense fallback={null}><MySessions role="tutor" /></Suspense>;
}
