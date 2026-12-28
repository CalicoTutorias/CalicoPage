"use client";

import LegalPage from "../components/LegalPage/LegalPage";
import { usePrivacyPolicy } from "../components/LegalPage/usePrivacyPolicy";

export default function PrivacyPolicy() {
  return <LegalPage {...usePrivacyPolicy()} />;
}
