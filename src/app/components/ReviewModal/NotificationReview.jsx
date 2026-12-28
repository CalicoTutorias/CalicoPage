"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "../../../lib/i18n";
import CalicoCat from "../BrandMotion/CalicoCat";

export default function SuccessModal({ onClose }) {
  const { t } = useI18n(); 

  return (
    <div
      className="modal-overlay success-overlay"
      onClick={onClose}
      style={{ zIndex: 10000 }}
      data-testid="success-modal"
    >
      <div
        className="modal-content large success-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: "var(--calico-neutral-900)" }}>
          {t("successModal.title")}
        </h3>

        <div style={{ marginTop: 14, marginBottom: 12, textAlign: "center" }}>
          <CalicoCat scene="reviewThanks" move="cheer" />
        </div>

        <p
          style={{
            margin: 0,
            whiteSpace: "pre-line",
            fontSize: 14,
            color: "var(--calico-neutral-700)",
            lineHeight: 1.4,
          }}
        >
          {t("successModal.message")}
        </p>

        <Button className="mt-4" onClick={onClose}>{t("successModal.close")}</Button>
      </div>
    </div>
  );

}
