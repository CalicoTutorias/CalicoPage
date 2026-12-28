"use client";

import React, { useEffect, useRef, useState } from "react";
// Header.css is imported from the root server layout (src/app/layout.jsx) so it
// lands in the initial critical CSS and is applied before the first paint.
// Keeping the import only there avoids the first-load FOUC on this client
// component, which renders nothing until `mounted`.
import {
  UserRound,
  Menu,
  X,
  Home,
  CalendarCheck2,
  CalendarPlus,
  BarChart3,
  Calendar,
  GraduationCap,
  Shield,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import CalicoLogo from "../../../../public/CalicoLogo.png";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "../../context/SecureAuthContext";
import { refreshTutorSetup, useTutorSetup } from "../../hooks/useTutorSetup";
import NotificationDropdown from "../NotificationDropdown/NotificationDropdown";
import routes from "../../../routes";
import { HAS_ADMIN_PANEL } from "../../../config/app-target";
import { useI18n } from "../../../lib/i18n";
import { isProfileComplete } from "@/shared/utils/profile";
import LocaleSwitcher from "../LocaleSwitcher";

// Changing role reloads the page. Let the label change color first
// (a bit over --duration-slow, which drives the transition in Header.css).
const ROLE_SWITCH_ANIMATION_MS = 320;

// ─── Header Avatar ─────────────────────────────────────────────────────────
// Shown in the top-right when the user is logged in. Renders their profile
// picture if available, falling back to initials on the orange chip. Sized
// to fill the existing 40×40 .profile-btn circle (35×35 on smaller screens
// via the existing media queries — the inner content scales via 100%).
//
// `key` on <img> tied to the URL ensures we don't keep showing a stale
// cached image after the user removes / re-uploads their picture.
function HeaderAvatar({ user }) {
  const name = user?.name || '';
  const initials = name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || <UserRound size={20} />;

  if (user?.profilePictureUrl) {
    return (
      <img
        key={user.profilePictureUrl}
        src={user.profilePictureUrl}
        alt={name || 'Perfil'}
        className="header-avatar-img"
      />
    );
  }
  return <span className="header-avatar-initials">{initials}</span>;
}

/** Something on "Inicio" waits for this user; the page itself says what. */
function PendingDot({ show, label }) {
  if (!show) return null;
  return (
    <span className="pending-dot">
      <span className="sr-only">{label}</span>
    </span>
  );
}

export default function Header() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout, loading } = useAuth();
  const { t } = useI18n();

  const [mounted, setMounted] = useState(false);
  const [role, setRole] = useState("student"); // 'student' | 'tutor'
  const [menuOpen, setMenuOpen] = useState(false);   // ⟵ estado del menú
  const roleNavigationTimer = useRef(null);

  const tutorId = !loading && user.isLoggedIn && user.isTutorApproved ? user.uid : null;
  const { needsAttention } = useTutorSetup(tutorId);
  const payoutKey = user.tutorProfile?.llave;

  // What is saved on other pages (a course, the payout key) puts the dot out
  // without reloading. Nothing is asked while everything is in order.
  const visited = useRef(`${pathname} ${payoutKey}`);
  useEffect(() => {
    const visit = `${pathname} ${payoutKey}`;
    if (visited.current === visit) return;
    visited.current = visit;
    if (tutorId && needsAttention) refreshTutorSetup(tutorId);
  }, [pathname, payoutKey, tutorId, needsAttention]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;

    // Determine role from persisted preference for approved tutors.
    // This allows switching between tutor/student views without being overridden.
    if (user.isLoggedIn) {
      if (user.isTutorApproved) {
        const stored = typeof window !== "undefined" ? localStorage.getItem("rol") || "student" : "student";
        setRole(stored);
      } else {
        setRole("student");
      }
    } else {
      // If not logged in, check localStorage as fallback
      const stored = typeof window !== "undefined" ? localStorage.getItem("rol") || "student" : "student";
      setRole(stored);
    }
  }, [mounted, user.isLoggedIn, user.isTutorApproved]);

  useEffect(() => {
    if (!mounted) return;

    const onRoleChange = (e) => {
      setRole(e?.detail || localStorage.getItem("rol") || "student");
    };
    window.addEventListener("role-change", onRoleChange);

    const onStorage = (e) => {
      if (e.key === "rol") setRole(e.newValue || "student");
    };
    window.addEventListener("storage", onStorage);

    // cerrar menú si ensanchas la pantalla
    const onResize = () => {
      if (window.innerWidth > 950) setMenuOpen(false);
    };
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("role-change", onRoleChange);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("resize", onResize);
    };
  }, [mounted]);


  if (!mounted) return null;

  const tutorMode = user.isLoggedIn && role === "tutor";

  const roleLabel = tutorMode ? t('header.roles.tutor') : t('header.roles.student');
  const switchRoleLabel = tutorMode ? t('header.roles.switchToStudent') : t('header.roles.switchToTutor');

  // Navigation items configuration
  const studentNavItems = [
    { href: routes.HOME, label: t('header.navigation.home'), icon: Home },
    { href: routes.SEARCH_TUTORS, label: t('header.navigation.book'), icon: CalendarPlus },
    { href: routes.HISTORY, label: t('header.navigation.sessions'), icon: CalendarCheck2 }
  ];

  const tutorNavItems = [
    { href: routes.TUTOR_INICIO, label: t('header.navigation.home'), icon: Home },
    { href: routes.TUTOR_DISPONIBILIDAD, label: t('header.navigation.availability'), shortLabel: t('header.navigation.availabilityShort'), icon: Calendar },
    { href: routes.TUTOR_MIS_TUTORIAS, label: t('header.navigation.sessions'), shortLabel: t('header.navigation.sessionsShort'), icon: CalendarCheck2 },
    { href: routes.TUTOR_COURSES, label: t('header.navigation.courses'), icon: GraduationCap },
    { href: routes.TUTOR_STATISTICS, label: t('header.navigation.earnings'), icon: BarChart3 },
  ];

  // Tutors who are looking at the student side get the dot on the role label:
  // that is the way to the page that explains it.
  const homeNeedsAttention = tutorMode ? needsAttention : user.isLoggedIn && !loading && !isProfileComplete(user);
  const switchNeedsAttention = !tutorMode && needsAttention;
  const isHome = (href) => href === routes.HOME || href === routes.TUTOR_INICIO;

  // Check if current path matches navigation item
  const isActiveRoute = (href) => {
    // Special handling for home routes
    if (href === routes.HOME) {
      return pathname === routes.HOME || pathname === "/";
    }
    if (href === routes.TUTOR_INICIO) {
      return pathname === routes.TUTOR_INICIO;
    }
    // For other routes, check if pathname starts with the href
    return pathname.startsWith(href);
  };

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error("Error during logout:", error);
    } finally {
      router.push(routes.LOGIN);
    }
  };

  // Función para cambiar rol con refresh y redirección
  const handleRoleChange = (newRole) => {
    localStorage.setItem("rol", newRole);
    window.dispatchEvent(
      new CustomEvent("role-change", { detail: newRole })
    );
    
    // Determinar la ruta de home según el rol
    const homeRoute = newRole === "tutor" ? routes.TUTOR_INICIO : routes.HOME;
    
    // Refrescar la página y redirigir al home correspondiente, después de que se
    // vea el cambio de la etiqueta. Si lo tocan dos veces seguidas gana el último rol.
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    clearTimeout(roleNavigationTimer.current);
    roleNavigationTimer.current = setTimeout(() => {
      window.location.href = homeRoute;
    }, reducedMotion ? 0 : ROLE_SWITCH_ANIMATION_MS);
  };

  return (
    <>
    <header className={`header ${menuOpen ? "is-open" : ""} ${tutorMode ? "header--tutor-mode" : ""}`.trim()}>
      <Link href="/" className="logo">
        {/* Class name is intentionally specific (not ".logoImg") because the
            auth pages' stylesheets (Login.css, register.css) also define a
            ".logoImg" rule at 6rem for their branding panel. When navigating
            client-side from /login → /home, the login page's CSS stays loaded
            and its .logoImg wins the cascade against Header.css, blowing the
            header logo up to 96px until a hard reload drops that stylesheet. */}
        <Image src={CalicoLogo} alt="Calico" className="header-logo-img" priority />
      </Link>

      {/* Botón hamburguesa solo móvil */}
      {/* eslint-disable-next-line no-restricted-syntax -- part of the navigation bar, not an action */}
      <button
        className="hamburger"
        aria-label={menuOpen ? t('header.menu.close') : t('header.menu.open')}
        aria-expanded={menuOpen}
        aria-controls="site-nav"
        onClick={() => setMenuOpen((v) => !v)}
      >
        {menuOpen ? <X size={20} /> : <Menu size={20} />}
      </button>

      <nav
        id="site-nav"
        className={`navbar ${tutorMode ? "navbar-tutor" : "navbar-student"}`}
        onClick={() => setMenuOpen(false)} // cerrar al elegir una opción
      >
        {(tutorMode ? tutorNavItems : studentNavItems).map(
          ({ href, label, icon: IconComponent }) => (
            <Link
              key={href}
              href={href}
              className={`nav-item ${isActiveRoute(href) ? "active" : ""}`}
            >
              <div className="nav-icon-container">
                <IconComponent
                  size={24}
                  strokeWidth={isActiveRoute(href) ? 2.4 : 1.85}
                  className="nav-icon"
                />
                <PendingDot show={homeNeedsAttention && isHome(href)} label={t('header.pending')} />
              </div>
              <span className="nav-label">{label}</span>
            </Link>
          )
        )}
      </nav>

      <div className="right-block">
        <div className="header-locale-wrap">
          <LocaleSwitcher />
        </div>
        {!loading && (user.isLoggedIn ? (
          <div className="user-actions">
            {/* Admin shortcut — only visible to users with role=ADMIN, and only
                where the panel is part of this app (the monolith). The split
                public site never links to the panel. UX-only; the real guard
                is server-side in requireAdminUser. */}
            {HAS_ADMIN_PANEL && user.isAdmin && (
              <Link
                href={routes.ADMIN}
                className="profile-btn"
                title={t('admin.shell.tooltip')}
                aria-label={t('admin.shell.tooltip')}
                onClick={() => setMenuOpen(false)}
              >
                <Shield size={20} />
              </Link>
            )}
            <NotificationDropdown />
            {user.isTutorApproved ? (
              // Approved tutor: the label says the current role; pressing it changes role.
              // eslint-disable-next-line no-restricted-syntax -- role switch: part of the navigation bar, not an action
              <button
                type="button"
                aria-label={[roleLabel, switchRoleLabel, switchNeedsAttention && t('header.pending')].filter(Boolean).join('. ')}
                title={switchRoleLabel}
                className={`role-switch ${tutorMode ? "role-switch--tutor" : "role-switch--student"}`}
                onClick={() => handleRoleChange(tutorMode ? "student" : "tutor")}
              >
                {roleLabel}
                <PendingDot show={switchNeedsAttention} />
              </button>
            ) : user.tutorApplicationStatus === "Pending" ? (
              // Application in review: disabled badge
              <span className="role-badge role-badge--pending" title={t('header.roles.pendingHint')}>
                {t('header.roles.pending')}
              </span>
            ) : null}
            <Link
              href={routes.PROFILE}
              className="profile-btn profile-btn--avatar"
              onClick={() => setMenuOpen(false)}
              aria-label={t('header.navigation.profile') || 'Perfil'}
            >
              <HeaderAvatar user={user} />
            </Link>
          </div>
        ) : (
          <div className="auth-buttons">
            <Link
              href={routes.LOGIN}
              className="btn-header"
              onClick={() => setMenuOpen(false)}
            >
              {t('header.auth.login')}
            </Link>
            <Link
              href={routes.REGISTER}
              className="btn-header btn-header--primary"
              onClick={() => setMenuOpen(false)}
            >
              {t('header.auth.register')}
            </Link>
          </div>
        ))}
      </div>
    </header>
    {/* Bottom mobile nav — fuera del header para evitar que backdrop-filter atrape position:fixed */}
    <nav className={`bottom-nav ${tutorMode ? 'bottom-nav-tutor' : 'bottom-nav-student'}`} aria-label="Mobile bottom navigation">
      {(tutorMode ? tutorNavItems : studentNavItems).map(({ href, label, shortLabel, icon: IconComponent }) => (
        <Link
          key={`bottom-${href}`}
          href={href}
          className={`bottom-nav-item ${isActiveRoute(href) ? 'active' : ''}`}
        >
          <div className="bottom-nav-icon-container">
            <IconComponent
              size={22}
              className="bottom-nav-icon"
              strokeWidth={isActiveRoute(href) ? 2.4 : 1.85}
            />
            <PendingDot show={homeNeedsAttention && isHome(href)} label={t('header.pending')} />
          </div>
          <span className="bottom-nav-label">{shortLabel ?? label}</span>
        </Link>
      ))}
    </nav>
    </>
  );
}

