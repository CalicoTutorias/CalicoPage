/**
 * Completing a session credits the tutor's profile stats, once and only when
 * the student paid.
 */

jest.mock('@/lib/repositories/session.repository', () => ({
  updateSession: jest.fn(),
  markCompletedIfAccepted: jest.fn(),
  findById: jest.fn(),
}));

jest.mock('@/lib/repositories/availability.repository', () => ({
  findAvailabilityByUserId: jest.fn(),
  findScheduleByUserId: jest.fn(),
}));

jest.mock('@/lib/repositories/payment.repository', () => ({
  findBySessionId: jest.fn(),
}));

jest.mock('@/lib/repositories/tutor-profile.repository', () => ({
  addEarnings: jest.fn(),
}));

jest.mock('@/lib/repositories/user.repository', () => ({
  findById: jest.fn(),
}));

jest.mock('@/lib/services/notification.service', () => ({
  notifySessionCompleted: jest.fn(),
  notifyRateStudents: jest.fn(),
}));

jest.mock('@/lib/repositories/student-review.repository', () => ({
  createPendingStudentReview: jest.fn().mockResolvedValue({}),
}));

jest.mock('@/lib/services/calico-calendar.service', () => ({
  cancelTutoringSessionEvent: jest.fn(),
  createTutoringSessionEvent: jest.fn(),
}));

jest.mock('@/lib/repositories/review.repository', () => ({
  createPendingReview: jest.fn(),
}));

jest.mock('@/lib/prisma', () => ({
  __esModule: true,
  default: {
    session: { update: jest.fn(() => Promise.resolve()) },
  },
}));

const sessionService = require('@/lib/services/session.service');
const sessionRepo = require('@/lib/repositories/session.repository');
const paymentRepo = require('@/lib/repositories/payment.repository');
const tutorProfileRepo = require('@/lib/repositories/tutor-profile.repository');

describe('Session completion & tutor statistics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('completeSession', () => {
    it('should increment tutor stats when completing a paid session', async () => {
      const sessionId = 'sess_123';
      const tutorId = 'tutor_456';
      const paymentAmount = 50000;

      const mockSession = {
        id: sessionId,
        tutorId,
        status: 'Accepted',
        participants: [],
      };

      const mockPayment = {
        id: 'pay_123',
        status: 'paid',
        amount: paymentAmount,
        sessionId,
      };

      const mockTutor = {
        id: tutorId,
        name: 'Tutor Name',
      };

      sessionRepo.findById.mockResolvedValue(mockSession);
      sessionRepo.markCompletedIfAccepted.mockResolvedValue(true);
      paymentRepo.findBySessionId.mockResolvedValue(mockPayment);
      tutorProfileRepo.addEarnings.mockResolvedValue({});

      const userRepo = require('@/lib/repositories/user.repository');
      userRepo.findById = jest.fn().mockResolvedValue(mockTutor);

      const reviewRepo = require('@/lib/repositories/review.repository');
      reviewRepo.createPendingReview = jest.fn().mockResolvedValue({});

      await sessionService.completeSession(sessionId, tutorId);

      // Verify stats were incremented
      expect(tutorProfileRepo.addEarnings).toHaveBeenCalledWith(tutorId, paymentAmount);

      // Verify session was updated, only if it was still Accepted
      expect(sessionRepo.markCompletedIfAccepted).toHaveBeenCalledWith(sessionId);
    });

    it('should NOT increment stats for a pending payment', async () => {
      const sessionId = 'sess_123';
      const tutorId = 'tutor_456';

      const mockSession = {
        id: sessionId,
        tutorId,
        status: 'Accepted',
        participants: [],
      };

      const mockPayment = {
        id: 'pay_123',
        status: 'pending', // Not paid yet
        amount: 50000,
        sessionId,
      };

      const mockTutor = {
        id: tutorId,
        name: 'Tutor Name',
      };

      sessionRepo.findById.mockResolvedValue(mockSession);
      sessionRepo.markCompletedIfAccepted.mockResolvedValue(true);
      paymentRepo.findBySessionId.mockResolvedValue(mockPayment);

      const userRepo = require('@/lib/repositories/user.repository');
      userRepo.findById = jest.fn().mockResolvedValue(mockTutor);

      const reviewRepo = require('@/lib/repositories/review.repository');
      reviewRepo.createPendingReview = jest.fn().mockResolvedValue({});

      await sessionService.completeSession(sessionId, tutorId);

      // Stats should NOT be incremented for pending payments
      expect(tutorProfileRepo.addEarnings).not.toHaveBeenCalled();
    });

    it('should reject completion if not the tutor', async () => {
      const sessionId = 'sess_123';
      const tutorId = 'tutor_456';
      const wrongUserId = 'wrong_user_789';

      const mockSession = {
        id: sessionId,
        tutorId,
        status: 'Accepted',
      };

      sessionRepo.findById.mockResolvedValue(mockSession);

      await expect(sessionService.completeSession(sessionId, wrongUserId))
        .rejects
        .toThrow('Solo el tutor asignado puede completar esta sesión');

      // Stats should NOT be modified
      expect(tutorProfileRepo.addEarnings).not.toHaveBeenCalled();
    });

    it('should reject completion if session is not Accepted', async () => {
      const sessionId = 'sess_123';
      const tutorId = 'tutor_456';

      const mockSession = {
        id: sessionId,
        tutorId,
        status: 'Pending', // Not accepted yet
      };

      sessionRepo.findById.mockResolvedValue(mockSession);

      await expect(sessionService.completeSession(sessionId, tutorId))
        .rejects
        .toThrow('No se puede completar una sesión con status "Pending"');

      // Stats should NOT be modified
      expect(tutorProfileRepo.addEarnings).not.toHaveBeenCalled();
    });
  });
});
