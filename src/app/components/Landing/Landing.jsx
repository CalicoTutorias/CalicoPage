"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen, Calculator, Cat, CheckCircle, FlaskConical, GraduationCap, Lightbulb, PawPrint, Pencil, Sigma,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import Logo from "../../../../public/CalicoLogo.png";
import routes from "../../../routes";
import styles from "./Landing.module.css";
import LandingYarn from "./LandingYarn";
import AnimatedLogo from "../BrandMotion/AnimatedLogo";
import BrandPrint from "../BrandMotion/BrandPrint";
import CalicoCat from "../BrandMotion/CalicoCat";
import LandingStats from "./LandingStats";
import SubjectsExplorer from "./SubjectsExplorer";
import PackageHighlight from "../PackageOffer/PackageHighlight";
import { useAuth } from "../../context/SecureAuthContext";
import { useI18n } from "../../../lib/i18n";
import LocaleSwitcher from "../LocaleSwitcher";

const STUDENT_STEPS = ['step1', 'step2', 'step3'];
const TUTOR_STEPS = ['tutorStep1', 'tutorStep2', 'tutorStep3'];
const HERO_COURSES = 4;

/** The print behind the hero (see BrandPrint). */
const STAMPS = [
  { Icon: PawPrint, x: 3, y: 20, size: 36, tilt: -18 },
  { Icon: Sigma, x: 88, y: 13, size: 38, tilt: 10, phone: true },
  { Icon: BookOpen, x: 24, y: 14, size: 36, tilt: 8 },
  { Icon: Pencil, x: 44, y: 19, size: 34, tilt: -24 },
  { Icon: Cat, x: 2, y: 58, size: 42, tilt: 12 },
  { Icon: Calculator, x: 6, y: 80, size: 36, tilt: -10, phone: true },
  { Icon: Lightbulb, x: 48, y: 52, size: 32, tilt: 14 },
  { Icon: FlaskConical, x: 30, y: 82, size: 34, tilt: 18, phone: true },
  { Icon: GraduationCap, x: 41, y: 70, size: 38, tilt: -8 },
];

const VIEW_BENEFITS = ['benefit1', 'benefit2', 'benefit3', 'benefit4'];

export default function Landing() {
  // Start as false so server and client agree on the initial render (no hydration mismatch).
  // The useEffect below updates this on the client after hydration.
  const [hasToken, setHasToken] = useState(false);

  const [scrolled, setScrolled] = useState(false);
  const [view, setView] = useState('student');
  const [courses, setCourses] = useState([]);
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const rootRef = useRef(null);
  const showLoggedIn = !loading && user?.isLoggedIn;

  // Read localStorage only on the client, after hydration.
  useEffect(() => {
    setHasToken(!!localStorage.getItem('calico_auth_token'));
  }, []);

  // The real catalogue feeds both the hero card and the subjects section.
  // Public endpoint — no auth needed.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/courses');
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) setCourses((json?.courses ?? []).filter((course) => course?.name));
      } catch (err) {
        console.error('[Landing] Failed to load subjects:', err);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const heroCourses = useMemo(
    () => courses
      .filter((course) => course.approvedTutorCount > 0)
      .sort((a, b) => b.approvedTutorCount - a.approvedTutorCount || a.name.localeCompare(b.name, 'es'))
      .slice(0, HERO_COURSES),
    [courses],
  );

  // router is intentionally excluded from deps: useRouter() is stable and
  // including it caused the effect to re-run only on scroll-triggered re-renders.
  useEffect(() => {
    if (!loading && user.isLoggedIn) {
      router.replace(routes.HOME);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, user.isLoggedIn]);

  useEffect(() => {
    const handleScroll = () => {
      const now = window.scrollY > 10;
      if (now !== scrolled) setScrolled(now);
    };
    document.addEventListener("scroll", handleScroll, { passive: true });
    return () => document.removeEventListener("scroll", handleScroll);
  }, [scrolled]);

  // While a token exists and auth is still resolving (or already confirmed),
  // render nothing — the redirect effect will fire as soon as loading settles.
  // This prevents painting the landing page before the redirect happens.
  if (hasToken && (loading || user.isLoggedIn)) return null;

  const isStudent = view === 'student';
  return (
    <div ref={rootRef} className={styles.landingRoot}>
      <LandingYarn rootRef={rootRef} />

      {/* ─── HEADER ──────────────────────────────── */}
      <header className={`${styles.header} ${scrolled ? styles.scrolled : ""}`}>
        <div className={styles.headerInner}>
          <Image src={Logo} alt="Calico" className={styles.logoImg} priority />
          <nav className={styles.actions}>
            {/* Catálogo público: navegable sin cuenta (el registro llega al reservar) */}
            <Link className={styles.navLink} href={routes.SEARCH_TUTORS}>
              {t('landing.header.explore')}
            </Link>
            <Link className={styles.navLink} href={routes.TERMS_AND_CONDITIONS}>
              {t('landing.header.termsAndConditions')}
            </Link>
            <Link className={styles.navLink} href={routes.PRIVACY_POLICY}>
              {t('landing.header.privacyPolicy')}
            </Link>
            <div className={styles.headerLocaleWrap}>
              <LocaleSwitcher />
            </div>
            {showLoggedIn ? (
              <Link
                className={`${styles.btn} ${scrolled ? styles.btnPrimaryScrolled : styles.btnPrimary}`}
                href={routes.HOME}
              >
                {t('landing.header.viewProfile')}
              </Link>
            ) : (
              <>
                <Link
                  className={`${styles.btn} ${scrolled ? styles.btnPrimaryScrolled : styles.btnPrimary} ${loading ? styles.headerBtnLoading : ''}`}
                  href={routes.REGISTER}
                >
                  {t('landing.header.signUp')}
                </Link>
                <Link
                  className={`${styles.btn} ${scrolled ? styles.btnSecondaryScrolled : styles.btnSecondary} ${loading ? styles.headerBtnLoading : ''}`}
                  href={routes.LOGIN}
                >
                  {t('landing.header.login')}
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* ─── HERO ────────────────────────────────── */}
      <section id="hero-section" className={styles.hero}>
        <BrandPrint stamps={STAMPS} />
        <div className={styles.heroStage} aria-hidden="true" />
        <div className={styles.heroInner}>
          <div className={styles.heroContent}>
            <h1 className={styles.heroTitle}>
              {t('landing.hero.titleBefore')} {t('landing.hero.titleAccent')}
            </h1>
            <p className={styles.heroSubtitle}>{t('landing.hero.subtitle')}</p>

            <div className={styles.heroCTAs}>
              {/* Browse-first: el CTA principal muestra la oferta real sin
                  pedir cuenta; el registro se pide recién al reservar. */}
              <Button asChild variant="outline" size="xl" className={styles.heroMain}>
                <Link href={routes.SEARCH_TUTORS}>{t('landing.hero.cta.startLearning')}</Link>
              </Button>
              <Button asChild variant="outline" size="xl" className={styles.heroSecond}>
                <Link href={routes.REGISTER}>{t('landing.hero.cta.becomeTutor')}</Link>
              </Button>
            </div>
          </div>
          {/* Where the ball of yarn stops after rolling in. */}
          <span className={styles.heroRest} data-yarn="rest" />
          <AnimatedLogo className={styles.heroLogo} />
        </div>

        <div className={styles.heroWave} aria-hidden="true">
          <svg viewBox="0 0 1440 80" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M0,30 C240,80 480,0 720,40 C960,80 1200,8 1440,45 L1440,80 L0,80 Z" style={{ fill: "var(--app-body-bg)" }}/>
          </svg>
        </div>
      </section>

      {/* ─── REAL FIGURES + COURSES WITH MORE TUTORS ─ */}
      <section className={styles.proof}>
        <div className={styles.proofInner} data-yarn="left" data-yarn-narrow="right">
          <LandingStats />
          {heroCourses.length > 0 && (
            <div className={styles.heroCard}>
              <h2 className={styles.heroCardTitle}>{t('landing.hero.card.title')}</h2>
              <ul className={styles.heroCourses}>
                {heroCourses.map((course) => (
                  <li key={course.id}>
                    <Link
                      className={styles.heroCourse}
                      href={`${routes.SEARCH_TUTORS}?search=${encodeURIComponent(course.name)}`}
                    >
                      <span className={styles.heroCourseText}>
                        <span className={styles.heroCourseName}>{course.name}</span>
                        <span className={styles.heroCourseCareer}>{course.career?.name}</span>
                      </span>
                      <span className={styles.heroCourseTutors}>
                        {t(`landing.hero.card.${course.approvedTutorCount === 1 ? 'tutorsOne' : 'tutorsOther'}`, {
                          count: course.approvedTutorCount,
                        })}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* ─── HOUR PACKAGES ───────────────────────── */}
      <div className={styles.packages}>
        <PackageHighlight />
      </div>

      {/* ─── STUDENT / TUTOR TOGGLE ─────────────── */}
      <section id="student-section" className={styles.toggleSection} data-view={view}>
        <div className={styles.toggleWrap} data-yarn="right" data-yarn-narrow="left">
          <div className={styles.toggleBar}>
            <button
              className={`${styles.toggleBtn} ${isStudent ? styles.toggleBtnStudentActive : ''}`}
              onClick={() => setView('student')}
            >
              {t('landing.toggle.studentTab')}
            </button>
            <button
              className={`${styles.toggleBtn} ${!isStudent ? styles.toggleBtnTutorActive : ''}`}
              onClick={() => setView('tutor')}
            >
              {t('landing.toggle.tutorTab')}
            </button>
          </div>

          <div key={view} className={styles.toggleContent}>
              <div className={styles.toggleTextSide}>
                <h2 className={styles.toggleHeading}>
                  {isStudent ? t('landing.forStudents.title') : t('landing.forTutors.title')}
                </h2>
                <p className={styles.toggleSubtitle}>
                  {isStudent ? t('landing.forStudents.subtitle') : t('landing.forTutors.subtitle')}
                </p>
                <ul className={styles.benefitsList}>
                  {VIEW_BENEFITS.map((k) => (
                    <li key={`${view}-${k}`} className={styles.benefit}>
                      <CheckCircle className={styles.benefitCheck} aria-hidden="true" />
                      <span>{t(`landing.${isStudent ? 'forStudents' : 'forTutors'}.${k}`)}</span>
                    </li>
                  ))}
                </ul>
                {/* "Buscar tutor ahora" lleva al catálogo real; ser tutor sí
                    exige cuenta desde el inicio. */}
                <Button asChild variant={isStudent ? 'cta' : 'tutor'} size="xl" className="self-start">
                  <Link href={isStudent ? routes.SEARCH_TUTORS : routes.REGISTER}>
                    {isStudent ? t('landing.forStudents.cta') : t('landing.forTutors.cta')}
                  </Link>
                </Button>
              </div>

              <div className={styles.toggleVisual}>
                {/* A new key replays the hop when the tab changes. */}
                <CalicoCat key={view} pose={isStudent ? 'graduado' : 'gafas'} className={styles.toggleMascot} />
              </div>
          </div>
        </div>
      </section>

      {/* wave: toggle (#fff) → how-it-works (cream) */}
      <div className={styles.waveDownWarm} aria-hidden="true">
        <svg viewBox="0 0 1440 60" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,40 C480,0 960,60 1440,20 L1440,60 L0,60 Z" style={{ fill: "var(--app-body-bg)" }}/>
        </svg>
      </div>

      {/* ─── HOW IT WORKS (students + tutors) ───── */}
      <section className={styles.howItWorks}>
        <div className={styles.sectionWrap} data-yarn="left">
          <h2 className={styles.sectionHeading}>
            {t('landing.howItWorks.title')}
          </h2>
          <p className={styles.sectionSub}>
            {t('landing.howItWorks.subtitle')}
          </p>
        </div>

        <div className={styles.howItWorksGrid}>
          <div data-yarn="steps">
            <h3 className={styles.howItWorksBlockTitle}>{t('landing.howItWorks.studentBlock')}</h3>
            <ol className={styles.stepsTrack}>
              {STUDENT_STEPS.map((step, index) => (
                <li key={step} className={styles.stepRow}>
                  <span className={styles.stepNum} data-yarn-step aria-hidden="true">{index + 1}</span>
                  <div className={styles.stepBody}>
                    <h4 className={styles.stepTitle}>{t(`landing.howItWorks.${step}.title`)}</h4>
                    <p className={styles.stepDesc}>{t(`landing.howItWorks.${step}.description`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className={styles.howItWorksColumnTutor} data-yarn="steps">
            <h3 className={styles.howItWorksBlockTitle}>{t('landing.howItWorks.tutorBlock')}</h3>
            <ol className={styles.stepsTrack}>
              {TUTOR_STEPS.map((step, index) => (
                <li key={step} className={styles.stepRow}>
                  <span className={styles.stepNum} data-yarn-step aria-hidden="true">{index + 1}</span>
                  <div className={styles.stepBody}>
                    <h4 className={styles.stepTitle}>{t(`landing.howItWorks.${step}.title`)}</h4>
                    <p className={styles.stepDesc}>{t(`landing.howItWorks.${step}.description`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* wave: how-it-works (cream) → subjects (#fff) */}
      <div className={styles.waveDownWhite} aria-hidden="true">
        <svg viewBox="0 0 1440 60" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,20 C360,60 1080,0 1440,50 L1440,60 L0,60 Z" fill="#fff"/>
        </svg>
      </div>

      {/* ─── SUBJECTS / COVERAGE ───────────────── */}
      <section className={styles.subjectsSection}>
        <div className={`${styles.sectionWrap} ${styles.subjectsSectionInner}`} data-yarn="right">
          <h2 className={styles.sectionHeading}>
            {t('landing.subjects.title')}
          </h2>
          <p className={styles.sectionSub}>
            {t('landing.subjects.subtitle')}
          </p>

          <SubjectsExplorer courses={courses} />

          <p className={styles.subjectBreadthNote}>
            {t('landing.subjects.breadthNote')}
          </p>
        </div>
      </section>

      {/* wave: subjects (#fff) → closing (cream) */}
      <div className={styles.waveDownWarm} aria-hidden="true">
        <svg viewBox="0 0 1440 60" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M0,40 C480,0 960,60 1440,20 L1440,60 L0,60 Z" style={{ fill: "var(--app-body-bg)" }}/>
        </svg>
      </div>

      {/* ─── CLOSING — the thread ends here, with the cat ─ */}
      <section className={styles.closing}>
        <div className={styles.closingInner}>
          <div className={styles.closingText} data-yarn="right">
            <h2 className={styles.toggleHeading}>{t('landing.closing.title')}</h2>
            <p className={styles.toggleSubtitle}>{t('landing.closing.text')}</p>
            <Button asChild variant="cta" size="xl">
              <Link href={routes.REGISTER}>{t('landing.footer.getStarted.register')}</Link>
            </Button>
          </div>
          <div className={styles.closingVisual} data-yarn-finale>
            <CalicoCat pose="celebrando" move="none" className={styles.closingCat} />
            <span className={styles.closingRest} data-yarn="end" />
          </div>
        </div>
      </section>

      {/* ─── FOOTER ─────────────────────────────── */}
      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerContent}>
            <div className={styles.footerBrand}>
              <Image src={Logo} alt="Calico" className={styles.footerLogo} width={120} height={40} />
              <p className={styles.footerTagline}>{t('landing.footer.tagline')}</p>
            </div>
            <div className={styles.footerLinks}>
              <h4 className={styles.footerLinksTitle}>{t('landing.footer.links.title')}</h4>
              <ul className={styles.footerLinksList}>
                <li>
                  <Link href={routes.TERMS_AND_CONDITIONS} className={styles.footerLink}>
                    {t('landing.footer.links.termsAndConditions')}
                  </Link>
                </li>
                <li>
                  <Link href={routes.PRIVACY_POLICY} className={styles.footerLink}>
                    {t('landing.footer.links.privacyPolicy')}
                  </Link>
                </li>
                {/* News live here, not in the landing body: the page above must
                    stay focused on converting, without competing exit points.
                    TEMPORAL (2026-11-20): link oculto por decisión de Felipe;
                    descomentar para volver a mostrarlo.
                <li>
                  <Link href={routes.NEWS} className={styles.footerLink}>
                    {t('landing.footer.links.news')}
                  </Link>
                </li>
                */}
                <li>
                  <Link href={routes.EVENTS} className={styles.footerLink}>
                    {t('landing.footer.links.events')}
                  </Link>
                </li>
                <li>
                  <Link href={routes.SEARCH_TUTORS} className={styles.footerLink}>
                    {t('landing.footer.links.findTutors')}
                  </Link>
                </li>
                <li>
                  <Link href={routes.REGISTER} className={styles.footerLink}>
                    {t('landing.footer.links.register')}
                  </Link>
                </li>
              </ul>
            </div>
            <div className={styles.footerGetStarted}>
              <h4 className={styles.footerLinksTitle}>{t('landing.footer.getStarted.title')}</h4>
              <ul className={styles.footerLinksList}>
                <li>
                  <Link href={routes.REGISTER} className={`${styles.footerLink} ${styles.footerLinkHighlight}`}>
                    {t('landing.footer.getStarted.register')}
                  </Link>
                </li>
                <li>
                  <Link href={routes.SEARCH_TUTORS} className={styles.footerLink}>
                    {t('landing.footer.getStarted.findTutors')}
                  </Link>
                </li>
                <li>
                  <Link href={routes.REGISTER} className={styles.footerLink}>
                    {t('landing.footer.getStarted.becomeTutor')}
                  </Link>
                </li>
              </ul>
            </div>
          </div>
          <div className={styles.footerBottom}>
            <p className={styles.footerCopyright}>
              © 2026 Calico Tutorías. {t('landing.footer.rights')}
            </p>
            <div className={styles.footerLocale}>
              <LocaleSwitcher variant="onDark" />
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
