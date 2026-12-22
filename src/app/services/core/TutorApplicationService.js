import { authFetch } from '../authFetch';

class TutorApplicationServiceClass {
  /**
   * Upload the grades (presign -> PUT to S3). They are kept once the
   * application that names `s3Key` is sent.
   * @param {File} file
   * @returns {Promise<{ success: boolean, s3Key?: string, code?: string }>}
   */
  async uploadGrades(file) {
    const { ok, data } = await authFetch('/api/tutor-applications/grades/presigned-url', {
      method: 'POST',
      body: JSON.stringify({ mimeType: file.type, fileSize: file.size }),
    });
    if (!ok || !data?.success) return { success: false, code: data?.code ?? 'GRADES_UPLOAD_FAILED' };
    try {
      const res = await fetch(data.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': data.contentType, 'x-amz-tagging': 'status=unconfirmed' },
        body: file,
      });
      return res.ok ? { success: true, s3Key: data.s3Key } : { success: false, code: 'GRADES_UPLOAD_FAILED' };
    } catch {
      return { success: false, code: 'GRADES_UPLOAD_FAILED' };
    }
  }

  /**
   * Submit a new tutor application.
   * @param {{ reasonsToTeach: string, courses: {courseId: string, experience?: string, workSampleUrl?: string}[], gradesS3Key: string, monitoringExperience?: string, contactInfo: { phone: string, preferredMethod: string, llave: string } }} payload
   * @returns {Promise<{ success: boolean, application?: object, error?: string }>}
   */
  async submit(payload) {
    const { ok, status, data } = await authFetch('/api/tutor-applications', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return { ok, status, ...data };
  }
}

export const TutorApplicationService = new TutorApplicationServiceClass();
