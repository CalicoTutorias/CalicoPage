'use client';

import { useState, useEffect, useLayoutEffect, Suspense, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Search, SlidersHorizontal } from 'lucide-react';
import { TutorSearchService } from '../../services/utils/TutorSearchService';
import { createCourseSearcher } from '../../services/utils/CourseSearch';
import { useAuth } from '../../context/SecureAuthContext';
import NotifyMeButton from '../../components/NotifyMeButton/NotifyMeButton';
import { CourseCard } from '@/components/ui/course-card';
import { EmptyState } from '@/components/ui/empty-state';
import { FilterSelect } from '@/components/ui/filters';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { COURSE_LEVELS } from '@/shared/payments/course-level-pricing';
import { isKnownUniversity } from '@/shared/universities/universities';
import routes from '@/routes';
import { useI18n } from '@/lib/i18n';
import CourseAvailabilitySummary from '../../components/CourseAvailabilitySummary/CourseAvailabilitySummary';
import SuggestCourseLine from '../../components/SuggestCourseModal/SuggestCourseLine';
import CourseAvailability from '../../components/CourseAvailability/CourseAvailability';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import {
    DEFAULT_SORT, SORT_MODES, UNIVERSITY_OFF, careersOf, filterCourses, readListParams, sortCourses, tutorCountOf, urlWith,
} from './courseList';
import './BuscarTutores.css';

// Tope de materias mostradas al buscar. Fuse ordena por relevancia, así que lo
// que cae fuera del corte es ruido; sin término de búsqueda se lista todo el
// catálogo para poder explorarlo.
const MAX_SEARCH_RESULTS = 20;

// The catalogue opens in batches: all of it at once was a 45,000px page on a phone.
const COURSES_PER_BATCH = 12;

const SEARCH_DELAY_MS = 300;

const ALL = 'all';
const NO_COURSES = new Set();

// The browser's own history calls, which Next keeps in step with
// useSearchParams: router.replace would ask the server for the page again on
// every filter and every search.
const replaceUrl = (changes) => window.history.replaceState(null, '', urlWith(window.location, changes));
const pushUrl = (changes) => window.history.pushState(null, '', urlWith(window.location, changes));

/**
 * El catálogo completo, descargado una vez por visita: la búsqueda corre en el
 * navegador. Guarda también el índice de Fuse, que es lo caro de armar.
 *
 * An admin also gets the test courses, so the download belongs to who asked:
 * when we learn the visitor is an admin, the public one is replaced. `null`
 * until it is ready and we know who is looking (the order depends on it).
 */
function useCatalogue() {
    const { user, loading: authLoading } = useAuth();
    const isAdmin = Boolean(user?.isAdmin);
    const [loaded, setLoaded] = useState(null);
    // Signing in from the calendar reads the session again: the open course has
    // to stay on screen, or its sign-in window goes away before it can continue.
    const [knowsVisitor, setKnowsVisitor] = useState(!authLoading);
    if (!authLoading && !knowsVisitor) setKnowsVisitor(true);

    useEffect(() => {
        let active = true;
        TutorSearchService.getMaterias({ includeTest: isAdmin })
            .catch((error) => {
                console.error('Error cargando materias:', error);
                return [];
            })
            .then((courses) => {
                if (active) setLoaded({ isAdmin, courses, searcher: createCourseSearcher(courses) });
            });
        return () => { active = false; };
    }, [isAdmin]);

    // The courses of their university decide the order: the first list waits for
    // them, so it does not jump. Later (they sign in here) it no longer does.
    const university = isKnownUniversity(user?.university) ? user.university : null;
    const [own, setOwn] = useState({ university: null, courses: NO_COURSES });
    useEffect(() => {
        if (!university) return undefined;
        let active = true;
        TutorSearchService.getUniversityCourseIds()
            .catch(() => [])
            .then((ids) => { if (active) setOwn({ university, courses: new Set(ids) }); });
        return () => { active = false; };
    }, [university]);
    const [knowsOwn, setKnowsOwn] = useState(false);
    if (knowsVisitor && !knowsOwn && own.university === university) setKnowsOwn(true);

    const catalogue = knowsVisitor && knowsOwn && loaded?.isAdmin === isAdmin ? loaded : null;
    return {
        catalogue,
        careerId: user?.careerId ?? null,
        universityCourses: own.university === university ? own.courses : NO_COURSES,
        hasUniversity: Boolean(university),
        // Who chose "another one" already answered: do not ask again.
        asksUniversity: Boolean(user?.isLoggedIn) && !user.university,
    };
}

/**
 * Agendar: el estudiante busca una materia y, al elegirla, ve directamente las
 * calendario del mes con las horas y los tutores de cada una (plan F8.5–F8.6). No
 * hay búsqueda de tutores: a los estudiantes les importa más agendar pronto. El
 * perfil de cada tutor sigue enlazado desde el calendario.
 *
 * The search, the filters, the order and the open course live in the URL, so
 * the list can be shared and the browser's back button goes from a course to
 * the list it was opened from.
 */
function BuscarTutoresContent() {
    const { t, formatCurrency } = useI18n();
    const searchParams = useSearchParams();
    const { catalogue, careerId, universityCourses, hasUniversity, asksUniversity } = useCatalogue();

    const { search, career: careerParam, complexity, sort, courseId, ownUniversityFirst } = useMemo(
        () => readListParams(searchParams),
        [searchParams],
    );

    // What is typed goes to the URL after a pause; the list follows the URL.
    const [searchTerm, setSearchTerm] = useState(search);
    const typing = useRef(null);
    useEffect(() => () => clearTimeout(typing.current), []);
    useEffect(() => {
        // The URL changed by itself (back, or a link to this same page).
        if (typing.current === null) setSearchTerm((term) => (term.trim() === search ? term : search));
    }, [search]);

    const onSearch = (event) => {
        const { value } = event.target;
        setSearchTerm(value);
        clearTimeout(typing.current);
        typing.current = setTimeout(() => {
            typing.current = null;
            replaceUrl({ search: value.trim() });
        }, SEARCH_DELAY_MS);
    };

    const careers = useMemo(() => careersOf(catalogue?.courses ?? []), [catalogue]);
    const career = careers.some(({ code }) => code === careerParam) ? careerParam : null;

    const results = useMemo(() => {
        if (!catalogue) return [];
        if (!search) {
            return sortCourses(filterCourses(catalogue.courses, { career, complexity }), sort, {
                careerId, universityCourses: ownUniversityFirst ? universityCourses : NO_COURSES,
            });
        }
        // Al buscar manda la relevancia de Fuse: ordenar por tutores hundía la
        // coincidencia exacta. Se recorta antes de aplicar un orden elegido.
        const found = filterCourses(catalogue.searcher.search(search), { career, complexity }).slice(0, MAX_SEARCH_RESULTS);
        return sort === DEFAULT_SORT ? found : sortCourses(found, sort);
    }, [catalogue, search, career, complexity, sort, careerId, universityCourses, ownUniversityFirst]);

    // How many batches are open, remembered per list: another search or filter
    // starts again from the first one.
    const listKey = [search, career, complexity, sort].join('|');
    const [opened, setOpened] = useState({ key: '', batches: 1 });
    const batches = opened.key === listKey ? opened.batches : 1;
    const shownCourses = results.slice(0, batches * COURSES_PER_BATCH);
    const hiddenCount = results.length - shownCourses.length;

    const selectedCourse = useMemo(
        () => (courseId && catalogue?.courses.find((c) => c.id === courseId || c.code === courseId)) || null,
        [catalogue, courseId],
    );
    useEffect(() => {
        if (catalogue && courseId && !selectedCourse) replaceUrl({ courseId: null });
    }, [catalogue, courseId, selectedCourse]);

    const [showFilters, setShowFilters] = useState(false);

    // Where the list was when a course was opened from it; null when the course
    // came in the link and there is no list to go back to.
    const listScroll = useRef(null);

    // The joint view replaces the list: start it from the top, not from
    // wherever the student had scrolled to in the catalogue.
    const openCourse = (course) => {
        listScroll.current = window.scrollY;
        pushUrl({ courseId: course.id });
        window.scrollTo({ top: 0, behavior: 'instant' });
    };
    const closeCourse = () => {
        if (listScroll.current === null) replaceUrl({ courseId: null });
        else window.history.back();
    };
    const showsCourse = Boolean(selectedCourse);
    const showedCourse = useRef(showsCourse);
    useLayoutEffect(() => {
        if (showedCourse.current && !showsCourse && listScroll.current !== null) {
            window.scrollTo({ top: listScroll.current, behavior: 'instant' });
            listScroll.current = null;
        }
        showedCourse.current = showsCourse;
    }, [showsCourse]);

    if (selectedCourse) {
        const label = selectedCourse.label || selectedCourse.name;
        return (
            <div className="min-h-screen">
                <div className="page-container">
                    <CourseAvailabilitySummary course={selectedCourse} onBack={closeCourse} />
                    <CourseAvailability key={selectedCourse.id} courseId={selectedCourse.id} courseName={label} ownUniversityFirst={ownUniversityFirst} />
                </div>
            </div>
        );
    }

    // Until the URL has what was typed, the list still answers the previous search.
    const isLoading = !catalogue || Boolean(courseId) || searchTerm.trim() !== search;
    const filterCount = [career, complexity, sort !== DEFAULT_SORT, hasUniversity && !ownUniversityFirst].filter(Boolean).length;
    const allOption = { value: ALL, label: t('search.filters.all') };
    const onFilter = (key, none = ALL) => (value) => replaceUrl({ [key]: value === none ? null : value });

    return (
        <div className="min-h-screen">
            <div className="page-container">
                <PageHeader title={t('search.header.title')} subtitle={t('search.header.subtitle')} />

                <div className="mb-[var(--space-3)] flex flex-col gap-[var(--space-2)]">
                    <div className="flex flex-col gap-[var(--space-2)] sm:flex-row sm:items-center">
                        <div className="search-container">
                            <Search className="search-icon" aria-hidden="true" />
                            <Input
                                type="text"
                                placeholder={t('search.placeholders.search')}
                                aria-label={t('search.placeholders.search')}
                                value={searchTerm}
                                onChange={onSearch}
                                className="search-input h-11"
                            />
                        </div>
                        <Button
                            type="button"
                            variant={showFilters || filterCount > 0 ? 'primary' : 'secondary'}
                            aria-expanded={showFilters}
                            aria-controls="course-filters"
                            onClick={() => setShowFilters((value) => !value)}
                        >
                            <SlidersHorizontal aria-hidden="true" />
                            {t('search.filters.toggle')}
                            {filterCount > 0 && <span className="tabular-nums">({filterCount})</span>}
                        </Button>
                    </div>

                    <div id="course-filters" hidden={!showFilters}>
                        <div role="group" aria-label={t('search.filters.label')} className="course-filters">
                            <FilterSelect
                                label={t('search.filters.career')}
                                value={career ?? ALL}
                                onChange={onFilter('career')}
                                options={[allOption, ...careers.map(({ code, name }) => ({ value: code, label: name }))]}
                            />
                            <FilterSelect
                                label={t('search.filters.complexity')}
                                value={complexity ?? ALL}
                                onChange={onFilter('complexity')}
                                options={[allOption, ...COURSE_LEVELS.map((level) => ({ value: level, label: t(`courseLevel.${level}`) }))]}
                            />
                            <FilterSelect
                                label={t('search.filters.sort')}
                                value={sort}
                                onChange={onFilter('sort', DEFAULT_SORT)}
                                options={SORT_MODES.map((mode) => ({ value: mode, label: t(`search.filters.sortOptions.${mode}`) }))}
                            />
                            {hasUniversity && (
                                <FilterSelect
                                    label={t('search.filters.university')}
                                    value={ownUniversityFirst ? 'on' : UNIVERSITY_OFF}
                                    onChange={onFilter('university', 'on')}
                                    options={['on', UNIVERSITY_OFF].map((value) => ({ value, label: t(`search.filters.universityOptions.${value}`) }))}
                                />
                            )}
                            {asksUniversity && (
                                <Button asChild variant="link" size="sm" className="justify-self-start">
                                    <Link href={routes.PROFILE}>{t('search.filters.chooseUniversity')}</Link>
                                </Button>
                            )}
                            {filterCount > 0 && (
                                <Button
                                    type="button"
                                    variant="text"
                                    className="justify-self-start"
                                    onClick={() => replaceUrl({ career: null, complexity: null, sort: null, university: null })}
                                >
                                    {t('search.filters.clear')}
                                </Button>
                            )}
                        </div>
                    </div>

                    <SuggestCourseLine />
                </div>

                {/* Resultados */}
                {isLoading ? (
                    <div className="results-loading">
                        <YarnLoader label={t('search.states.searching')} />
                    </div>
                ) : results.length === 0 ? (
                    <EmptyState
                        scene="noResults"
                        title={search || filterCount > 0 ? t('search.states.noResults') : t('search.states.start')}
                    />
                ) : (
                    <>
                    <div className="course-cards-grid">
                        {shownCourses.map((course) => (
                            <CourseCard
                                key={course.id}
                                course={course}
                                tutorCount={tutorCountOf(course)}
                                priceFrom={course.priceFrom ? formatCurrency(course.priceFrom) : undefined}
                                onSelect={() => openCourse(course)}
                                action={tutorCountOf(course) === 0 && (
                                    <NotifyMeButton courseId={course.id} source="course_card" />
                                )}
                            />
                        ))}
                    </div>
                    {hiddenCount > 0 && (
                        <div className="mt-6 flex justify-center">
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setOpened({ key: listKey, batches: batches + 1 })}
                            >
                                {t('search.showMore', { count: Math.min(hiddenCount, COURSES_PER_BATCH) })}
                            </Button>
                        </div>
                    )}
                    </>
                )}
            </div>
        </div>
    );
}

export default function BuscarTutores() {
    return (
        <Suspense fallback={
            <div className="min-h-screen">
                <div className="page-container !py-6 sm:!py-8">
                    <YarnLoader className="py-8 sm:py-12" />
                </div>
            </div>
        }>
            <BuscarTutoresContent />
        </Suspense>
    );
}
