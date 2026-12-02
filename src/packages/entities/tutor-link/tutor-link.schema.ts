import { z } from 'zod';

/**
 * Payloads of the tutor-service → user-service link RPCs (report TS-23). The tutor id is never in
 * the payload: it is read from the class row, so a caller can only link students to the tutor who
 * owns the class.
 */
export const linkStudentsToTutorSchema = z.object({
  classId: z.string().uuid({ message: 'classId must be uuid' }),
  studentIds: z
    .array(z.string().uuid({ message: 'studentId must be uuid' }))
    .min(1, 'studentIds required')
    .max(500, 'Too many students'),
});

export const releaseStudentParentSchema = z.object({
  classId: z.string().uuid({ message: 'classId must be uuid' }),
  studentId: z.string().uuid({ message: 'studentId must be uuid' }),
});

export type LinkStudentsToTutorDto = z.infer<typeof linkStudentsToTutorSchema>;
export type ReleaseStudentParentDto = z.infer<typeof releaseStudentParentSchema>;
