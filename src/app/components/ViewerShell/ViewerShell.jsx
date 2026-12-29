"use client";

import { useAuth } from "../../context/SecureAuthContext";
import useViewRole from "../../hooks/useViewRole";
import { useI18n } from "@/lib/i18n";
import Header from "../Header/Header";
import PublicFooter from "../PublicShell/PublicFooter";
import PublicHeader from "../PublicShell/PublicHeader";
import "../../tutor/tutor-shell.css";

const ZONES = {
  student: { root: "student-app-root min-h-screen flex flex-col", content: "app-shell-content flex-1 w-full min-h-0" },
  tutor: { root: "tutor-app-root tutor-app-canvas-fill", content: "tutor-content" },
};

/**
 * Frame of the pages that people with and without an account share (/eventos,
 * /repasos): with a session, the same bar, menu and colour as the rest of the
 * app in the view they are in, student or tutor; without one, the top and
 * bottom of the public pages. The content keeps its place in the tree, so what
 * it has loaded survives when the session is known.
 */
export default function ViewerShell({ children }) {
  const { t } = useI18n();
  const { user, loading } = useAuth();
  const role = useViewRole(Boolean(user?.isTutorApproved));
  const zone = ZONES[role];
  const visitor = !loading && !user?.isLoggedIn;

  return (
    <div className={zone.root}>
      {loading && <div className="min-h-16 border-b border-[var(--calico-slate-200)] bg-[var(--card)]" aria-hidden="true" />}
      {!loading && (visitor ? <PublicHeader /> : <Header />)}
      <main className={zone.content}>{children}</main>
      {visitor && <PublicFooter copyright={`© 2026 Calico Tutorías. ${t("landing.footer.rights")}`} />}
    </div>
  );
}
