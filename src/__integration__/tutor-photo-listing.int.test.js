/**
 * Plan F9.3: a tutor without a profile photo is hidden from student searches,
 * against a real Postgres. The rule has a Prisma `where` (search), a raw SQL
 * pre-filter ("Avísame" counts) and the availability status verdict, which
 * tests with mocked repositories cannot check together. Uploading the first
 * photo lists the tutor again and notifies the students waiting on a course.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import { findTutorsByCourse } from '@/lib/repositories/user.repository';
import { findListingCandidatesForCourses } from '@/lib/repositories/course-notify.repository';
import { getTutorsByCourse } from '@/lib/services/user.service';
import { getAvailabilityStatusForTutors } from '@/lib/services/tutor-availability-status.service';
import { countListedTutorsForCourse } from '@/lib/services/tutor-listing.service';
import { subscribeStudentToCourse } from '@/lib/services/course-notify.service';
import { confirmProfilePicture } from '@/lib/services/profile-picture.service';
import * as emailService from '@/lib/services/email.service';
import { createCourse, createTutorWithAvailability, createUser, offerCourse } from './helpers/factory';

jest.mock('@/lib/services/email.service');

// S3 is never reached: the uploaded object "exists" and the URL is local.
jest.mock('@/lib/s3', () => ({
  generateUploadUrl: jest.fn(),
  uploadObject: jest.fn(),
  deleteObject: jest.fn().mockResolvedValue(undefined),
  headObject: jest.fn().mockResolvedValue({ contentType: 'image/webp', contentLength: 50_000 }),
  getPublicUrl: (key) => `https://int.local/${key}`,
  buildS3Client: () => ({ send: jest.fn().mockResolvedValue({}) }),
}));

/** An approved tutor with plenty of free hours who offers `course`. */
async function tutorOffering(course, { photo } = {}) {
  const tutor = await createTutorWithAvailability();
  if (photo !== undefined) {
    await prisma.user.update({ where: { id: tutor.id }, data: { profilePictureUrl: photo } });
  }
  await offerCourse(tutor, course);
  return tutor;
}

const ids = (rows) => rows.map((r) => r.id);

beforeEach(() => {
  jest.clearAllMocks();
  emailService.sendCourseAvailableNotificationEmail.mockResolvedValue({ success: true });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('a tutor without a profile photo', () => {
  it.each([
    ['null', null],
    ['an empty text', ''],
  ])('is not a search candidate with %s as photo', async (_label, photo) => {
    const course = await createCourse();
    const withPhoto = await tutorOffering(course);
    const withoutPhoto = await tutorOffering(course, { photo });

    expect(ids(await findTutorsByCourse(course.id))).toEqual([withPhoto.id]);
    expect((await findListingCandidatesForCourses([course.id])).map((p) => p.tutorId)).toEqual([withPhoto.id]);
    expect(ids((await getTutorsByCourse(course.id)).tutors)).toEqual([withPhoto.id]);
    expect(await countListedTutorsForCourse(course.id)).toBe(1);
  });

  it('is hidden by the status verdict too, with the photo as the only reason', async () => {
    const course = await createCourse();
    const tutor = await tutorOffering(course, { photo: null });

    const status = (await getAvailabilityStatusForTutors([tutor.id])).get(tutor.id);

    expect(status.hours).toBeGreaterThan(3);
    expect(status.isListed).toBe(false);
    expect(status.hasPhoto).toBe(false);
    expect(status.hiddenReasons).toEqual(['photo']);
  });

  it('reports both reasons when the schedule is missing too', async () => {
    const tutor = await createUser({ isTutorApproved: true, profilePictureUrl: null });

    const status = (await getAvailabilityStatusForTutors([tutor.id])).get(tutor.id);

    expect(status.isListed).toBe(false);
    expect(status.hiddenReasons).toEqual(['photo', 'availability']);
  });

  it('a photo with only spaces passes the database filter but not the verdict', async () => {
    const course = await createCourse();
    const tutor = await tutorOffering(course, { photo: '   ' });

    expect(ids(await findTutorsByCourse(course.id))).toEqual([tutor.id]);
    expect(ids((await getTutorsByCourse(course.id)).tutors)).toEqual([]);
    expect(await countListedTutorsForCourse(course.id)).toBe(0);
  });
});

describe('uploading the first photo', () => {
  it('lists the tutor again and notifies the students waiting on the course', async () => {
    const course = await createCourse();
    const tutor = await tutorOffering(course, { photo: null });
    const student = await createUser();

    // The only tutor is hidden, so the student can ask to be told.
    const subscribed = await subscribeStudentToCourse({ studentId: student.id, courseId: course.id });
    expect(subscribed.state).toBe('created');
    expect(subscribed.availableTutorCount).toBe(0);

    const key = `profile-pictures/${tutor.id}/${randomUUID()}.webp`;
    const { profilePictureUrl } = await confirmProfilePicture(tutor.id, key);

    expect(profilePictureUrl).toBe(`https://int.local/${key}`);
    expect(ids((await getTutorsByCourse(course.id)).tutors)).toEqual([tutor.id]);
    expect(emailService.sendCourseAvailableNotificationEmail).toHaveBeenCalledTimes(1);
    expect(emailService.sendCourseAvailableNotificationEmail).toHaveBeenCalledWith(
      student.email,
      expect.objectContaining({ courseId: course.id }),
    );

    const subscription = await prisma.courseNotifySubscription.findFirst({
      where: { studentId: student.id, courseId: course.id },
    });
    expect(subscription.notifiedAt).not.toBeNull();
  });

  it('changing an existing photo does not notify again', async () => {
    const course = await createCourse();
    const tutor = await tutorOffering(course);
    const student = await createUser();
    await prisma.courseNotifySubscription.create({
      data: { studentId: student.id, courseId: course.id, notificationEmail: student.email },
    });

    await confirmProfilePicture(tutor.id, `profile-pictures/${tutor.id}/${randomUUID()}.webp`);

    expect(emailService.sendCourseAvailableNotificationEmail).not.toHaveBeenCalled();
  });
});
