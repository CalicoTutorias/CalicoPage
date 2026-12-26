'use client';

import React, { useState, useEffect, Suspense, useCallback, useMemo, useRef } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { TutorSearchService } from '../../services/utils/TutorSearchService';
import { createCourseSearcher } from '../../services/utils/CourseSearch';
import { useAuth } from '../../context/SecureAuthContext';
import { useDebounce } from '../../hooks/useDebounce';
import CourseCard from '../../components/CourseCard/CourseCard';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Lightbulb, Search, SlidersHorizontal } from 'lucide-react';
import './BuscarTutores.css';
import { useI18n } from '../../../lib/i18n';
import PageSectionHeader from '../../components/PageSectionHeader/PageSectionHeader';
import CourseAvailabilitySummary from '../../components/CourseAvailabilitySummary/CourseAvailabilitySummary';
import SuggestCourseModal from '../../components/SuggestCourseModal/SuggestCourseModal';
import CourseAvailability from '../../components/CourseAvailability/CourseAvailability';
import CalicoCat from '@/app/components/BrandMotion/CalicoCat';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';

// Tope de materias mostradas al buscar. Fuse ordena por relevancia, así que lo
// que cae fuera del corte es ruido; sin término de búsqueda se lista todo el
// catálogo para poder explorarlo.
const MAX_SEARCH_RESULTS = 20;

// The catalogue opens in batches: all of it at once was a 45,000px page on a phone.
const COURSES_PER_BATCH = 12;

function getCourseTutorCount(course) {
    return Number(course?.availableTutorCount ?? course?._count?.tutorCourses ?? course?.tutorCount ?? 0) || 0;
}

// `id` (Prisma PK) and `code` (DB-unique, see Course.code @unique in schema.prisma) are the
// only fields guaranteed unique per course. `name`/`nombre` are display labels — two distinct
// courses (e.g. the same subject offered under different career codes) can share one, which
// produced duplicate React keys when the key fell back to name. Never fall back to array index:
// it is not derived from the data and silently reuses keys whenever the list is filtered/sorted.
function getCourseKey(course) {
    if (typeof course === 'string') return course;
    return course?.id || course?.code || course?.codigo || course?.nombre || course?.name || null;
}

const COURSE_COMPLEXITY_ORDER = {
    Introductory: 1,
    Foundational: 2,
    Challenging: 3,
};

function getCourseName(course) {
    return course?.nombre || course?.name || course?.codigo || '';
}

function getCourseComplexity(course) {
    return course?.complexity || null;
}

function getCourseCareer(course) {
    return course?.career?.name || null;
}

function sortCourses(courses, sortMode = 'availability') {
    return [...courses].sort((a, b) => {
        if (sortMode === 'name') {
            return getCourseName(a).localeCompare(getCourseName(b), 'es', { sensitivity: 'base' });
        }

        if (sortMode === 'complexity') {
            const complexityDiff =
                (COURSE_COMPLEXITY_ORDER[getCourseComplexity(a)] || 99) -
                (COURSE_COMPLEXITY_ORDER[getCourseComplexity(b)] || 99);
            if (complexityDiff !== 0) return complexityDiff;
        }

        const tutorCountDiff = getCourseTutorCount(b) - getCourseTutorCount(a);
        if (tutorCountDiff !== 0) return tutorCountDiff;

        return getCourseName(a).localeCompare(getCourseName(b), 'es', { sensitivity: 'base' });
    });
}

function filterCourses(courses, complexityFilter, careerFilter) {
    return courses.filter((course) => {
        const matchesComplexity =
            complexityFilter === 'all' || getCourseComplexity(course) === complexityFilter;
        const matchesCareer =
            careerFilter === 'all' || getCourseCareer(course) === careerFilter;

        return matchesComplexity && matchesCareer;
    });
}

/**
 * Agendar: el estudiante busca una materia y, al elegirla, ve directamente las
 * horas en que algún tutor la dicta (plan F8.5–F8.6). Ya no hay pestaña de
 * tutores ni lista de tutores por materia: a los estudiantes les importa más
 * agendar pronto que escoger tutor. El perfil de cada tutor sigue enlazado
 * desde la vista conjunta.
 */
function BuscarTutoresContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const pathname = usePathname();
    const { t } = useI18n();

    const { user, loading: authLoading } = useAuth();
    const isAdmin = Boolean(user?.isAdmin);

    const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
    const debouncedSearch = useDebounce(searchTerm, 300);
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [selectedCourse, setSelectedCourse] = useState(null);
    // Tutors of the open course, once its times load: the summary shows how many and their prices.
    const [courseTutors, setCourseTutors] = useState(null);
    const [showSuggestCourse, setShowSuggestCourse] = useState(false);
    const [courseComplexityFilter, setCourseComplexityFilter] = useState('all');
    const [courseCareerFilter, setCourseCareerFilter] = useState('all');
    const [courseSortMode, setCourseSortMode] = useState('availability');
    const [showCourseFilters, setShowCourseFilters] = useState(false);
    const currentSearchParams = searchParams.toString();

    // El catálogo completo se descarga una sola vez por visita: la búsqueda de
    // materias corre en el cliente, así que re-pedirlo en cada tecleo solo
    // añadía ~1-2 s de espera durante los que se seguían viendo los resultados
    // anteriores. Guardamos también el índice de Fuse, que es lo caro de armar.
    //
    // An admin also gets the test courses, so the download belongs to who asked:
    // when we learn the visitor is an admin, the public one is replaced.
    const catalogueRef = useRef({ isAdmin: null, promise: null });

    const getCatalogue = useCallback(() => {
        if (catalogueRef.current.isAdmin !== isAdmin) {
            const promise = TutorSearchService.getMaterias({ includeTest: isAdmin }).then((list) => {
                const courses = Array.isArray(list) ? list : [];
                return { courses, searcher: createCourseSearcher(courses) };
            });
            catalogueRef.current = { isAdmin, promise };
        }
        return catalogueRef.current.promise;
    }, [isAdmin]);

    const selectedCourseId = selectedCourse?.id || selectedCourse?.codigo || null;
    const selectedCourseName = getCourseName(selectedCourse);
    const selectedCourseLabel = selectedCourse?.label || selectedCourseName;

    // ?courseId= (link of the "Avísame" email, or a reload) opens that course's
    // times directly, once the catalogue is loaded. Read once: going back to
    // the list must not reopen it.
    const [arrivingCourseId, setArrivingCourseId] = useState(() => searchParams.get('courseId'));
    useEffect(() => {
        if (!arrivingCourseId || authLoading) return;
        let active = true;
        getCatalogue().then(({ courses }) => {
            if (!active) return;
            const course = courses.find((c) => c.id === arrivingCourseId || c.code === arrivingCourseId || c.codigo === arrivingCourseId);
            if (course) setSelectedCourse(course);
            setArrivingCourseId(null);
        });
        return () => { active = false; };
    }, [arrivingCourseId, authLoading, getCatalogue]);

    // The joint view replaces the list: start it from the top, not from
    // wherever the student had scrolled to in the catalogue.
    const openCourse = (course) => {
        setCourseTutors(null);
        setSelectedCourse(course);
        window.scrollTo({ top: 0 });
    };

    const loadDefaultResults = useCallback(async () => {
        try {
            setLoading(true);
            const { courses } = await getCatalogue();
            if (catalogueRef.current.isAdmin === isAdmin) setResults(sortCourses(courses));
        } catch (error) {
            console.error('Error cargando materias:', error);
            setResults([]);
        } finally {
            setLoading(false);
        }
    }, [getCatalogue, isAdmin]);

    const performSearch = useCallback(async () => {
        if (!debouncedSearch) {
            return;
        }

        try {
            setLoading(true);
            const { searcher } = await getCatalogue();
            if (catalogueRef.current.isAdmin === isAdmin) setResults(searcher.search(debouncedSearch) ?? []);
        } catch (error) {
            console.error('Error en búsqueda:', error);
            setResults([]);
        } finally {
            setLoading(false);
        }
    }, [debouncedSearch, getCatalogue, isAdmin]);

    // Búsqueda y resultados por defecto según el estado del buscador.
    // Depende solo del valor con debounce: con `searchTerm` en las deps cada
    // tecla relanzaba `performSearch` con el término anterior.
    useEffect(() => {
        if (debouncedSearch) {
            performSearch();
        } else {
            loadDefaultResults();
        }
    }, [debouncedSearch, loadDefaultResults, performSearch]);

    // Actualizar query params. Se sincroniza con el valor con debounce: cada
    // `router.replace` es una navegación del App Router (fetch del payload RSC),
    // y hacerlo por tecla multiplicaba las peticiones sin cambiar nada visible.
    useEffect(() => {
        const params = new URLSearchParams(currentSearchParams);

        if (debouncedSearch) {
            params.set('search', debouncedSearch);
        } else {
            params.delete('search');
        }

        // Ya no hay pestañas (plan F8.5): los enlaces viejos con ?tab= se limpian.
        params.delete('tab');

        // La materia abierta queda en la URL: recargar la vuelve a abrir.
        // Mientras se resuelve el ?courseId= de llegada no se toca.
        if (selectedCourseId) {
            params.set('courseId', selectedCourseId);
        } else if (!arrivingCourseId) {
            params.delete('courseId');
        }

        const nextQuery = params.toString();

        if (nextQuery === currentSearchParams) {
            return;
        }

        const nextUrl = nextQuery ? `${pathname}?${nextQuery}` : pathname;
        router.replace(nextUrl, { scroll: false });
    }, [debouncedSearch, selectedCourseId, arrivingCourseId, router, pathname, currentSearchParams]);

    const visibleCourseResults = useMemo(() => {
        const filtered = filterCourses(results, courseComplexityFilter, courseCareerFilter);

        // Con término de búsqueda respetamos el orden de relevancia de Fuse
        // (re-ordenar por disponibilidad hundía la coincidencia exacta bajo
        // materias irrelevantes con más tutores) y recortamos la lista.
        // Si el usuario eligió un orden explícito, ese manda.
        if (debouncedSearch) {
            const ranked = courseSortMode === 'availability'
                ? filtered
                : sortCourses(filtered, courseSortMode);
            return ranked.slice(0, MAX_SEARCH_RESULTS);
        }

        return sortCourses(filtered, courseSortMode);
    }, [
        courseCareerFilter,
        courseComplexityFilter,
        courseSortMode,
        debouncedSearch,
        results,
    ]);

    // How many batches are open, remembered per list: another search or filter
    // starts again from the first one.
    const listKey = [debouncedSearch, courseComplexityFilter, courseCareerFilter, courseSortMode].join('|');
    const [opened, setOpened] = useState({ key: '', batches: 1 });
    const batches = opened.key === listKey ? opened.batches : 1;
    const shownCourses = visibleCourseResults.slice(0, batches * COURSES_PER_BATCH);
    const hiddenCourseCount = visibleCourseResults.length - shownCourses.length;

    const courseCareerOptions = useMemo(() => {
        const labels = results
            .map(getCourseCareer)
            .filter(Boolean);
        return [...new Set(labels)].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    }, [results]);

    const activeCourseFilterCount =
        (courseComplexityFilter !== 'all' ? 1 : 0) +
        (courseCareerFilter !== 'all' ? 1 : 0) +
        (courseSortMode !== 'availability' ? 1 : 0);

    // Durante el debounce `loading` sigue en false: sin esto, los resultados
    // anteriores se quedan en pantalla como si fueran la respuesta al término
    // recién escrito.
    const isSearching = loading || searchTerm.trim() !== debouncedSearch;

    if (selectedCourse) {
        return (
            <div className="min-h-screen">
                <div className="course-availability-shell course-availability-shell--wide">
                    <div className="course-availability-shell__layout">
                        <aside
                            className="course-availability-shell__sidebar"
                            aria-label={t('availability.courseSummary.sectionTitle')}
                        >
                            <CourseAvailabilitySummary
                                courseId={selectedCourseId || undefined}
                                courseNameFallback={selectedCourseName || undefined}
                                tutors={courseTutors}
                            />
                        </aside>
                        <div className="course-availability-shell__panel course-availability-shell__panel--scroll">
                            <PageSectionHeader
                                sticky
                                backAction={{
                                    onClick: () => setSelectedCourse(null),
                                    ariaLabel: t('common.back'),
                                }}
                                title={selectedCourseLabel || t('search.calendar.jointTitle')}
                            />
                            <div className="course-availability-shell__main-body">
                                <CourseAvailability
                                    key={selectedCourseId}
                                    courseId={selectedCourseId}
                                    courseName={selectedCourseLabel}
                                    onTutorsLoaded={setCourseTutors}
                                />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen">
            <div className="page-container">
                <PageSectionHeader
                    title={t('search.header.title')}
                    subtitle={t('search.header.subtitle')}
                    actions={
                        <div className="flex flex-col items-start gap-1.5 md:items-end">
                            <p className="text-xs text-[var(--calico-body-muted)]">{t('courseSuggestion.hint')}</p>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setShowSuggestCourse(true)}
                            >
                                <Lightbulb size={16} aria-hidden="true" />
                                {t('courseSuggestion.open')}
                            </Button>
                        </div>
                    }
                />
                {/* Búsqueda */}
                <div className="search-wrapper">
                    <div className="search-filter-row">
                        <div className="search-container">
                            <Search className="search-icon" />
                            <Input
                                type="text"
                                placeholder={t('search.placeholders.search')}
                                aria-label={t('search.placeholders.search')}
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="search-input"
                            />
                        </div>

                        {!loading ? (
                            <Button
                                type="button"
                                variant={showCourseFilters || activeCourseFilterCount > 0 ? 'cta' : 'outline'}
                                className="course-filter-toggle"
                                aria-expanded={showCourseFilters}
                                onClick={() => setShowCourseFilters((value) => !value)}
                            >
                                <SlidersHorizontal size={16} aria-hidden />
                                {t('search.filters.toggle')}
                                {activeCourseFilterCount > 0 ? (
                                    <span className="course-filter-count">{activeCourseFilterCount}</span>
                                ) : null}
                            </Button>
                        ) : null}
                    </div>

                    {!loading && showCourseFilters ? (
                        <div className="course-filter-bar" aria-label={t('search.filters.label')}>
                            <div className="course-filter-group">
                                <span className="course-filter-label">{t('search.filters.complexity')}</span>
                                <div className="course-filter-options">
                                    {['all', 'Introductory', 'Foundational', 'Challenging'].map((value) => (
                                        <Button
                                            key={value}
                                            type="button"
                                            size="sm"
                                            variant={courseComplexityFilter === value ? 'cta' : 'outline'}
                                            aria-pressed={courseComplexityFilter === value}
                                            onClick={() => setCourseComplexityFilter(value)}
                                        >
                                            {value === 'all'
                                                ? t('search.filters.all')
                                                : t(`courseLevel.${value}`)}
                                        </Button>
                                    ))}
                                </div>
                            </div>

                            {courseCareerOptions.length > 0 ? (
                                <label className="course-filter-select">
                                    <span className="course-filter-label">{t('search.filters.career')}</span>
                                    <select
                                        value={courseCareerFilter}
                                        onChange={(event) => setCourseCareerFilter(event.target.value)}
                                    >
                                        <option value="all">{t('search.filters.all')}</option>
                                        {courseCareerOptions.map((career) => (
                                            <option key={career} value={career}>{career}</option>
                                        ))}
                                    </select>
                                </label>
                            ) : null}

                            <label className="course-filter-select">
                                <span className="course-filter-label">{t('search.filters.sort')}</span>
                                <select
                                    value={courseSortMode}
                                    onChange={(event) => setCourseSortMode(event.target.value)}
                                >
                                    <option value="availability">{t('search.filters.sortOptions.availability')}</option>
                                    <option value="name">{t('search.filters.sortOptions.name')}</option>
                                    <option value="complexity">{t('search.filters.sortOptions.complexity')}</option>
                                </select>
                            </label>

                            {activeCourseFilterCount > 0 ? (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                        setCourseComplexityFilter('all');
                                        setCourseCareerFilter('all');
                                        setCourseSortMode('availability');
                                    }}
                                >
                                    {t('search.filters.clear')}
                                </Button>
                            ) : null}
                        </div>
                    ) : null}
                </div>

                {/* Resultados */}
                {isSearching ? (
                    <div className="results-loading">
                        <YarnLoader label={t('search.states.searching')} />
                    </div>
                ) : visibleCourseResults.length === 0 ? (
                    <div className="results-empty">
                        <CalicoCat pose="gafas" />
                        <p className="empty-text">{searchTerm ? t('search.states.noResults') : t('search.states.start')}</p>
                    </div>
                ) : (
                    <>
                    <div className="course-cards-grid">
                        {shownCourses.map((course) => (
                            <CourseCard
                                key={getCourseKey(course)}
                                course={course}
                                tutorCount={getCourseTutorCount(course)}
                                onFindTutor={() => openCourse(course)}
                            />
                        ))}
                    </div>
                    {hiddenCourseCount > 0 && (
                        <div className="mt-6 flex justify-center">
                            <Button
                                type="button"
                                variant="outline"
                                size="lg"
                                onClick={() => setOpened({ key: listKey, batches: batches + 1 })}
                            >
                                {t('search.showMore', { count: Math.min(hiddenCourseCount, COURSES_PER_BATCH) })}
                            </Button>
                        </div>
                    )}
                    </>
                )}
            </div>
            <SuggestCourseModal
                open={showSuggestCourse}
                onClose={() => setShowSuggestCourse(false)}
            />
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
