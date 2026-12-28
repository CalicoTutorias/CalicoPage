"use client";

import LegalPage from "../components/LegalPage/LegalPage";
import { useTermsOfUse } from "../components/LegalPage/useTermsOfUse";

export default function TermsAndConditionsPage() {
  return <LegalPage {...useTermsOfUse()} />;
}
