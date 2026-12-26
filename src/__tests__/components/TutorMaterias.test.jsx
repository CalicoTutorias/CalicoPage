/**
 * Integration tests for TutorMaterias component
 * Tests: Course list display, filtering by status, add/remove course modal, loading/error/empty states
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TutorMaterias from '@/app/tutor/materias/page';
import * as authFetch from '@/app/services/authFetch';

// Mock dependencies
jest.mock('@/app/services/authFetch');
jest.mock('@/lib/i18n', () => ({
  useI18n: () => ({
    // Return key as string for testing, with the price when there is one
    t: (key, vars) => (vars?.price ? `${key} ${vars.price}` : key),
    locale: 'es',
    formatCurrency: (n) => `$${Number(n).toLocaleString('es-CO')}`,
  }),
}));

jest.mock('lucide-react', () => ({
  X: () => <div data-testid="icon-x" />,
  Plus: () => <div data-testid="icon-plus" />,
  Trash2: () => <div data-testid="icon-trash" />,
  Clock: () => <div data-testid="icon-clock" />,
  CheckCircle: () => <div data-testid="icon-check" />,
  XCircle: () => <div data-testid="icon-x-circle" />,
  Info: () => <div data-testid="icon-info" />,
  Edit2: () => <div data-testid="icon-edit2" />,
  Save: () => <div data-testid="icon-save" />,
  Lightbulb: () => <div data-testid="icon-lightbulb" />,
  PauseCircle: () => <div data-testid="icon-pause" />,
  PlayCircle: () => <div data-testid="icon-play" />,
  ArrowLeft: () => <div data-testid="icon-arrow-left" />,
  Search: () => <div data-testid="icon-search" />,
}));

describe('TutorMaterias Component', () => {
  const mockCourses = [
    {
      tutorId: 'user-123',
      courseId: 'course-1',
      status: 'Approved',
      experience: '5 years',
      workSampleUrl: 'https://example.com/sample1.pdf',
      pricePerHour: '55000',
      course: {
        id: 'course-1',
        name: 'Cálculo I',
        code: 'CALC101',
        basePrice: 50000,
      },
    },
    {
      tutorId: 'user-123',
      courseId: 'course-2',
      status: 'Pending',
      experience: '3 years',
      workSampleUrl: null,
      course: {
        id: 'course-2',
        name: 'Álgebra',
        code: 'ALG101',
        basePrice: 45000,
      },
    },
    {
      tutorId: 'user-123',
      courseId: 'course-3',
      status: 'Rejected',
      experience: '2 years',
      workSampleUrl: 'https://example.com/sample3.pdf',
      course: {
        id: 'course-3',
        name: 'Geometría',
        code: 'GEO101',
        basePrice: 40000,
      },
    },
  ];

  const mockAllCourses = [
    {
      id: 'course-4', name: 'Trigonometría', code: 'TRIG101', basePrice: 50000, complexity: 'Foundational',
      career: { id: 'career-mate', code: 'MATE', name: 'Matemáticas' }, approvedTutorCount: 3, availableTutorCount: 2,
    },
    {
      id: 'course-5', name: 'Análisis', code: 'ANAL101', basePrice: 55000, complexity: 'Challenging',
      career: { id: 'career-isis', code: 'ISIS', name: 'Ingeniería de Sistemas' }, approvedTutorCount: 1, availableTutorCount: 1,
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ─────────────────────────────────────────────────────────────────────
  // Loading State
  // ─────────────────────────────────────────────────────────────────────

  it('should show loading state while fetching courses', async () => {
    let resolvePromise;
    authFetch.authFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePromise = resolve;
        })
    );

    render(<TutorMaterias />);

    // Loading text should be visible initially
    expect(screen.getByText('tutorCourses.loading')).toBeInTheDocument();

    // Resolve the promises to clean up
    resolvePromise({ ok: true, data: { success: true, courses: [] } });
    resolvePromise({ ok: true, data: { success: true, courses: [] } });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Success State - Display Courses
  // ─────────────────────────────────────────────────────────────────────

  it('should display tutor courses after loading', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: mockCourses },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
      expect(screen.getByText('Álgebra')).toBeInTheDocument();
      expect(screen.getByText('Geometría')).toBeInTheDocument();
    });
  });

  it('should display correct status badge colors', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: mockCourses },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      const approvedBadge = screen.getByText('tutorCourses.status.approved');
      expect(approvedBadge.closest('span')).toHaveClass('bg-emerald-100', 'text-emerald-800');
    });
  });

  it('should display course code and pricing', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: mockCourses },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('CALC101')).toBeInTheDocument();
      // The tutor's own price; only the approved course shows one
      expect(screen.getByText('tutorCourses.price.perHour $55.000')).toBeInTheDocument();
      expect(screen.getAllByTestId('course-price')).toHaveLength(1);
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Filter by Status
  // ─────────────────────────────────────────────────────────────────────

  it('should filter courses by status tab - Approved', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: mockCourses },
    });

    render(<TutorMaterias />);

    // By default, "All" tab should be active, showing all courses
    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
      expect(screen.getByText('Álgebra')).toBeInTheDocument();
    });

    // Click Approved tab
    const approvedTab = screen.getByRole('button', { name: /tutorCourses\.tabs\.approved/i });
    fireEvent.click(approvedTab);

    // Should only show approved courses
    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
      expect(screen.queryByText('Álgebra')).not.toBeInTheDocument();
      expect(screen.queryByText('Geometría')).not.toBeInTheDocument();
    });
  });

  it('should filter courses by status tab - Pending', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: mockCourses },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
    });

    const pendingTab = screen.getByRole('button', { name: /tutorCourses\.tabs\.pending/i });
    fireEvent.click(pendingTab);

    await waitFor(() => {
      expect(screen.getByText('Álgebra')).toBeInTheDocument();
      expect(screen.queryByText('Cálculo I')).not.toBeInTheDocument();
      expect(screen.queryByText('Geometría')).not.toBeInTheDocument();
    });
  });

  it('should filter courses by status tab - Rejected', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: mockCourses },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
    });

    const rejectedTab = screen.getByRole('button', { name: /tutorCourses\.tabs\.rejected/i });
    fireEvent.click(rejectedTab);

    await waitFor(() => {
      expect(screen.getByText('Geometría')).toBeInTheDocument();
      expect(screen.queryByText('Cálculo I')).not.toBeInTheDocument();
      expect(screen.queryByText('Álgebra')).not.toBeInTheDocument();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Empty State
  // ─────────────────────────────────────────────────────────────────────

  it('should display empty state when no courses exist', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: [] },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('tutorCourses.noCourses')).toBeInTheDocument();
    });
  });

  it('should display empty state when tab has no matching courses', async () => {
    const filteredCourses = [mockCourses[0]]; // Only approved

    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: filteredCourses },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
    });

    const pendingTab = screen.getByRole('button', { name: /tutorCourses\.tabs\.pending/i });
    fireEvent.click(pendingTab);

    await waitFor(() => {
      expect(screen.getByText('tutorCourses.noPending')).toBeInTheDocument();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Error State
  // ─────────────────────────────────────────────────────────────────────

  it('should display empty state on API failure', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: false,
      data: { error: 'Failed to fetch courses' },
    });

    render(<TutorMaterias />);

    // When fetch fails, loading ends and since no courses were set, empty state shows
    await waitFor(() => {
      expect(screen.getByText('tutorCourses.noCourses')).toBeInTheDocument();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Add Course Modal
  // ─────────────────────────────────────────────────────────────────────

  it('should open add course modal when button clicked', async () => {
    authFetch.authFetch
      .mockResolvedValueOnce({
        ok: true,
        data: { success: true, courses: mockCourses },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { success: true, courses: mockAllCourses },
      });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
    });

    const addButton = screen.getByRole('button', { name: /tutorCourses\.request\.button/i });
    fireEvent.click(addButton);

    await waitFor(() => {
      expect(screen.getByText('tutorCourses.request.modalTitle')).toBeInTheDocument();
    });
  });

  it('should allow adding course with experience and work sample', async () => {
    authFetch.authFetch
      .mockResolvedValueOnce({
        ok: true,
        data: { success: true, courses: mockCourses },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { success: true, courses: mockAllCourses },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { success: true, courses: [...mockCourses] },
      })
      .mockResolvedValue({
        ok: true,
        data: { success: true, courses: [...mockCourses] },
      });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
    });

    // Open modal
    const addButton = screen.getByRole('button', { name: /tutorCourses\.request\.button/i });
    fireEvent.click(addButton);

    await waitFor(() => {
      expect(screen.getByText('tutorCourses.request.modalTitle')).toBeInTheDocument();
    });

    // Step 1: pick the course from the catalog, then continue.
    fireEvent.click(within(screen.getByText('Trigonometría').closest('label')).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'tutorCourses.request.catalog.continue' }));

    // Step 2: experience and work sample for the chosen course.
    const dialog = screen.getByRole('dialog');
    const experienceInput = within(dialog).getByLabelText('tutorCourses.request.experience');
    fireEvent.change(experienceInput, { target: { value: '5 years teaching trigonometry' } });

    const urlInput = within(dialog).getByLabelText('tutorCourses.request.workSample');
    fireEvent.change(urlInput, { target: { value: 'https://example.com/trig-sample.pdf' } });

    // Submit — use fireEvent.submit on the form to bypass jsdom 26's broken SubmitEvent
    const submitButton = screen.getByRole('button', { name: /tutorCourses\.request\.submit/i });
    fireEvent.submit(submitButton.closest('form'));

    await waitFor(() => {
      expect(authFetch.authFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/tutor/courses'),
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('course-4'),
        })
      );
    });
  });

  it('shows the catalog with career, level, price per hour and the tutor share, but not tutor counts', async () => {
    authFetch.authFetch
      .mockResolvedValueOnce({ ok: true, data: { success: true, courses: mockCourses } })
      .mockResolvedValueOnce({ ok: true, data: { success: true, courses: mockAllCourses } });

    render(<TutorMaterias />);
    await waitFor(() => expect(screen.getByText('Cálculo I')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /tutorCourses\.request\.button/i }));

    const row = screen.getByText('Trigonometría').closest('label');
    expect(within(row).getByText('TRIG101')).toBeInTheDocument();
    expect(within(row).getAllByText(/Matemáticas/).length).toBeGreaterThan(0);
    expect(within(row).getAllByText('$50.000').length).toBeGreaterThan(0);
    // Today's 80 % of 50.000 COP (fees.js).
    expect(within(row).getByText('$40.000')).toBeInTheDocument();
    // Tutor counts never reach the tutor view.
    expect(within(row).queryByText('3')).toBeNull();
    expect(within(row).queryByText('2')).toBeNull();

    // Filtering by career leaves only that career's courses.
    fireEvent.change(screen.getByLabelText('tutorCourses.request.catalog.careerFilter'), { target: { value: 'career-isis' } });
    expect(screen.queryByText('Trigonometría')).toBeNull();
    expect(screen.getByText('Análisis')).toBeInTheDocument();

    // Searching by code works too.
    fireEvent.change(screen.getByLabelText('tutorCourses.request.catalog.careerFilter'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('tutorCourses.request.catalog.searchPlaceholder'), { target: { value: 'trig' } });
    expect(screen.getByText('Trigonometría')).toBeInTheDocument();
    expect(screen.queryByText('Análisis')).toBeNull();
  });

  // ─────────────────────────────────────────────────────────────────────
  // Remove Course
  // ─────────────────────────────────────────────────────────────────────

  it('should remove course when delete button clicked', async () => {
    authFetch.authFetch
      .mockResolvedValueOnce({
        ok: true,
        data: { success: true, courses: mockCourses },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { success: true, courses: mockAllCourses },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { success: true },
      })
      .mockResolvedValue({
        ok: true,
        data: { success: true, courses: [mockCourses[0], mockCourses[2]] },
      });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
      expect(screen.getByText('Álgebra')).toBeInTheDocument();
    });

    // Find and click delete button for Álgebra course (pending/rejected have remove buttons)
    const algebraCard = screen.getByText('Álgebra').closest('.bg-white');
    const removeButtons = algebraCard.querySelectorAll('button');
    const deleteButton = removeButtons[removeButtons.length - 1]; // Last button is the remove button
    fireEvent.click(deleteButton);

    await waitFor(() => {
      expect(authFetch.authFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/tutor/courses/course-2'),
        expect.objectContaining({ method: 'DELETE' })
      );
    });

    // Course should be removed after refetch
    await waitFor(() => {
      expect(screen.queryByText('Álgebra')).not.toBeInTheDocument();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Pause / Resume
  // ─────────────────────────────────────────────────────────────────────

  describe('pausing a course', () => {
    const pausedCourse = { ...mockCourses[0], status: 'Paused' };

    /** The two lists load from the API; `change` answers the POST / DELETE on /pause. */
    function mockApi(courses, change) {
      authFetch.authFetch.mockImplementation(async (url) => {
        if (url.endsWith('/pause')) return change;
        return { ok: true, data: { success: true, courses: url === '/api/tutor/courses' ? courses : mockAllCourses } };
      });
    }

    const changed = (status) => ({ ok: true, status: 200, data: { success: true, tutorCourse: { status } } });
    const card = (name) => screen.getByText(name).closest('.grid > div');

    it('offers it only on approved courses', async () => {
      mockApi(mockCourses);
      render(<TutorMaterias />);
      await screen.findByText('Cálculo I');

      expect(within(card('Cálculo I')).getByRole('button', { name: 'tutorCourses.card.pauseAria' })).toBeInTheDocument();
      expect(within(card('Álgebra')).queryByRole('button', { name: 'tutorCourses.card.pauseAria' })).toBeNull();
      expect(within(card('Geometría')).queryByRole('button', { name: 'tutorCourses.card.pauseAria' })).toBeNull();
    });

    it('pauses it and shows what that means, without reloading the list', async () => {
      mockApi(mockCourses, changed('Paused'));
      render(<TutorMaterias />);
      await screen.findByText('Cálculo I');
      const loads = authFetch.authFetch.mock.calls.length;

      fireEvent.click(within(card('Cálculo I')).getByRole('button', { name: 'tutorCourses.card.pauseAria' }));

      expect(await within(card('Cálculo I')).findByText('tutorCourses.status.paused')).toBeInTheDocument();
      expect(within(card('Cálculo I')).getByText('tutorCourses.pausedInfo')).toBeInTheDocument();
      expect(authFetch.authFetch).toHaveBeenCalledWith('/api/tutor/courses/course-1/pause', { method: 'POST' });
      expect(authFetch.authFetch).toHaveBeenCalledTimes(loads + 1);
    });

    it('a paused course keeps its price and experience, can be resumed and cannot be removed', async () => {
      mockApi([pausedCourse], changed('Approved'));
      render(<TutorMaterias />);
      await screen.findByText('Cálculo I');

      expect(screen.getByText('tutorCourses.price.perHour $55.000')).toBeInTheDocument();
      expect(screen.getByText('5 years')).toBeInTheDocument();
      expect(screen.queryByText('tutorCourses.card.remove')).toBeNull();

      fireEvent.click(within(card('Cálculo I')).getByRole('button', { name: 'tutorCourses.card.resumeAria' }));

      expect(await within(card('Cálculo I')).findByText('tutorCourses.status.approved')).toBeInTheDocument();
      expect(authFetch.authFetch).toHaveBeenCalledWith('/api/tutor/courses/course-1/pause', { method: 'DELETE' });
    });

    it('a paused course counts as neither approved nor available to request', async () => {
      mockApi([pausedCourse, mockCourses[1]]);
      render(<TutorMaterias />);
      await screen.findByText('Cálculo I');

      fireEvent.click(screen.getByRole('button', { name: /tutorCourses\.tabs\.approved/ }));
      expect(screen.queryByText('Cálculo I')).toBeNull();
      expect(screen.getByText('tutorCourses.noApproved')).toBeInTheDocument();
    });

    it('a refusal shows on the card and changes nothing', async () => {
      mockApi(mockCourses, { ok: false, status: 409, data: { success: false, code: 'INVALID_STATE' } });
      render(<TutorMaterias />);
      await screen.findByText('Cálculo I');

      fireEvent.click(within(card('Cálculo I')).getByRole('button', { name: 'tutorCourses.card.pauseAria' }));

      expect(await within(card('Cálculo I')).findByRole('alert')).toHaveTextContent('tutorCourses.card.pauseError');
      expect(within(card('Cálculo I')).getByText('tutorCourses.status.approved')).toBeInTheDocument();
    });

    it('the Paused tab appears only with paused courses, and stays open after resuming the last one', async () => {
      mockApi(mockCourses);
      const { unmount } = render(<TutorMaterias />);
      await screen.findByText('Cálculo I');
      expect(screen.queryByRole('button', { name: /tutorCourses\.tabs\.paused/ })).toBeNull();
      unmount();

      mockApi([pausedCourse, mockCourses[1]], changed('Approved'));
      render(<TutorMaterias />);
      await screen.findByText('Cálculo I');
      fireEvent.click(screen.getByRole('button', { name: /tutorCourses\.tabs\.paused/ }));
      expect(screen.queryByText('Álgebra')).toBeNull();

      fireEvent.click(within(card('Cálculo I')).getByRole('button', { name: 'tutorCourses.card.resumeAria' }));

      expect(await screen.findByText('tutorCourses.noPaused')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /tutorCourses\.tabs\.paused/ })).toBeInTheDocument();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Status Indicators
  // ─────────────────────────────────────────────────────────────────────

  it('should display correct status icon and color for each status', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: mockCourses },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      // Approved should have checkmark icon - find the card by the course name and its parent grid container
      const approvedCard = screen.getByText('Cálculo I').closest('.grid > div');
      expect(within(approvedCard).getByTestId('icon-check')).toBeInTheDocument();

      // Pending should have clock icon
      const pendingCard = screen.getByText('Álgebra').closest('.grid > div');
      expect(within(pendingCard).getByTestId('icon-clock')).toBeInTheDocument();

      // Rejected should have x-circle icon
      const rejectedCard = screen.getByText('Geometría').closest('.grid > div');
      expect(within(rejectedCard).getByTestId('icon-x-circle')).toBeInTheDocument();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Accessibility
  // ─────────────────────────────────────────────────────────────────────

  it('should have proper tab roles for status filters', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: mockCourses },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
    });

    // All, Approved, Pending tabs are always shown; Rejected is shown when there are rejected courses
    const tabs = screen.getAllByRole('button', { name: /tutorCourses\.tabs\.(all|approved|pending|rejected)/i });
    
    expect(tabs.length).toBeGreaterThanOrEqual(3); // At least All, Approved, Pending
  });

  it('should display course information accessibly', async () => {
    authFetch.authFetch.mockResolvedValue({
      ok: true,
      data: { success: true, courses: [mockCourses[0]] },
    });

    render(<TutorMaterias />);

    await waitFor(() => {
      expect(screen.getByText('Cálculo I')).toBeInTheDocument();
      expect(screen.getByText('CALC101')).toBeInTheDocument();
      expect(screen.getByText(/5 years/i)).toBeInTheDocument();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // Price per hour (plan F3)
  // ─────────────────────────────────────────────────────────────────────

  describe('changing the price of a course', () => {
    const P = 'tutorCourses.price';
    function mockApi(answer) {
      authFetch.authFetch.mockImplementation(async (url) => {
        if (url.endsWith('/price')) return answer;
        return { ok: true, data: { success: true, courses: url === '/api/tutor/courses' ? [mockCourses[0]] : mockAllCourses } };
      });
    }
    const saved = (pricePerHour) => ({ ok: true, status: 200, data: { success: true, tutorCourse: { pricePerHour } } });
    async function openEditor() {
      render(<TutorMaterias />);
      fireEvent.click(await screen.findByRole('button', { name: `${P}.editAria` }));
      return screen.getByLabelText(`${P}.inputLabel`);
    }

    it('saves a price inside the range and shows it with what the tutor gets', async () => {
      mockApi(saved('60000'));
      const input = await openEditor();
      expect(input).toHaveValue('55000');
      fireEvent.change(input, { target: { value: '60.000' } });
      fireEvent.click(screen.getByRole('button', { name: `${P}.save` }));

      expect(await screen.findByText(`${P}.perHour $60.000`)).toBeInTheDocument();
      expect(screen.getByTestId('course-price')).toHaveTextContent(`${P}.youGet $48.000`);
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(authFetch.authFetch).toHaveBeenCalledWith('/api/tutor/courses/course-1/price', { method: 'PUT', body: '{"pricePerHour":60000}' });
    });

    it.each(['44999', '62501', '', 'abc'])('does not let them save %p', async (value) => {
      mockApi(saved('1'));
      const input = await openEditor();
      fireEvent.change(input, { target: { value } });
      expect(input).toBeInvalid();
      expect(screen.getByRole('button', { name: `${P}.save` })).toBeDisabled();
      fireEvent.submit(input.closest('form'));
      expect(authFetch.authFetch).not.toHaveBeenCalledWith(expect.stringContaining('/price'), expect.anything());
    });

    it('goes back to the recommended price', async () => {
      mockApi(saved(null));
      await openEditor();
      fireEvent.click(screen.getByRole('button', { name: `${P}.useRecommended $50.000` }));
      expect(await screen.findByText(`${P}.perHour $50.000`)).toBeInTheDocument();
      expect(screen.getByTestId('course-price')).toHaveTextContent(`${P}.isRecommended`);
      expect(authFetch.authFetch).toHaveBeenCalledWith(expect.stringContaining('/price'), { method: 'PUT', body: '{"pricePerHour":null}' });
    });

    it.each([['PRICE_OUT_OF_RANGE', 'rangeChanged'], ['X', 'saveError']])('refused with %s: says why and keeps what they typed', async (code, key) => {
      mockApi({ ok: false, status: 422, data: { success: false, code } });
      const input = await openEditor();
      fireEvent.click(screen.getByRole('button', { name: `${P}.save` }));
      expect(await screen.findByRole('alert')).toHaveTextContent(`${P}.${key}`);
      expect(input).toHaveValue('55000');
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // ?pedir=<courseId> (aviso "pide esta materia", plan F9.2)
  // ─────────────────────────────────────────────────────────────────────

  describe('?pedir= deep link', () => {
    const mockFetches = () => authFetch.authFetch.mockImplementation(async (url) => ({
      ok: true,
      data: { success: true, courses: url === '/api/tutor/courses' ? mockCourses : mockAllCourses },
    }));

    afterEach(() => window.history.replaceState({}, '', '/'));

    it('opens the request modal with that course already chosen and cleans the URL', async () => {
      window.history.pushState({}, '', '/tutor/materias?pedir=course-5');
      mockFetches();

      render(<TutorMaterias />);

      await waitFor(() => {
        expect(screen.getByText('tutorCourses.request.modalTitle')).toBeInTheDocument();
      });
      const checkbox = within(screen.getByText('Análisis').closest('label')).getByRole('checkbox');
      expect(checkbox).toBeChecked();
      // The catalog is searched down to that course.
      expect(screen.queryByText('Trigonometría')).not.toBeInTheDocument();
      expect(window.location.search).toBe('');
      expect(window.location.pathname).toBe('/tutor/materias');
    });

    it('does nothing for a course the tutor already has, but still cleans the URL', async () => {
      window.history.pushState({}, '', '/tutor/materias?pedir=course-1');
      mockFetches();

      render(<TutorMaterias />);

      await waitFor(() => expect(screen.getByText('Cálculo I')).toBeInTheDocument());
      await waitFor(() => expect(window.location.search).toBe(''));
      expect(screen.queryByText('tutorCourses.request.modalTitle')).not.toBeInTheDocument();
    });

    it('opens the normal empty catalog from the button after a deep link was closed', async () => {
      window.history.pushState({}, '', '/tutor/materias?pedir=course-5');
      mockFetches();

      render(<TutorMaterias />);
      await waitFor(() => {
        expect(screen.getByText('tutorCourses.request.modalTitle')).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTestId('icon-x').closest('button'));
      fireEvent.click(screen.getByRole('button', { name: /tutorCourses\.request\.button/i }));

      await waitFor(() => expect(screen.getByText('Trigonometría')).toBeInTheDocument());
      const checkbox = within(screen.getByText('Análisis').closest('label')).getByRole('checkbox');
      expect(checkbox).not.toBeChecked();
    });
  });
});
