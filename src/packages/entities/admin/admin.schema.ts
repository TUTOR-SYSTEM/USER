import { z } from 'zod';
import { managedPasswordSchema } from '../auth/password.schema';
import { userCodeSchema } from '../auth/user-code.schema';

/** `users.subjects` is one VarChar(255) holding the list joined with ', '. */
const subjectsSchema = z
  .array(z.string().trim().min(1, { message: 'Subject must not be empty' }))
  .max(20, { message: 'At most 20 subjects allowed' })
  .refine((list) => list.join(', ').length <= 255, {
    message: 'Subjects must be at most 255 characters in total',
  });

/**
 * Admin-managed accounts (TUTOR / STUDENT).
 *
 * The `role` is never taken from the request body — it is forced by the endpoint
 * (`/admin/*Tutor*` → TUTOR, `/admin/*Student*` → STUDENT). These schemas therefore
 * only cover the profile/credential fields the admin may set.
 */

/** Create a parent account — email OR phone is required (email omitted → placeholder address). */
export const createParentSchema = z
  .object({
    email: z.string().trim().email({ message: 'Invalid email address' }).max(254).optional(),
    firstName: z
      .string({ message: 'First name is required' })
      .trim()
      .min(2, { message: 'First name must be at least 2 characters' })
      .max(100, { message: 'First name must be at most 100 characters' }),
    lastName: z
      .string({ message: 'Last name is required' })
      .trim()
      .min(2, { message: 'Last name must be at least 2 characters' })
      .max(100, { message: 'Last name must be at most 100 characters' }),
    password: managedPasswordSchema.optional(),
    phone: z
      .string()
      .trim()
      .min(1)
      .max(20, { message: 'Phone must be at most 20 characters' })
      .optional(),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  })
  .strict()
  .refine((d) => !!d.email || !!d.phone, {
    message: 'Email or phone is required',
    path: ['phone'],
  });

/** Create a tutor or student account. */
export const createManagedUserSchema = z
  .object({
    email: z
      .string({ message: 'Email is required' })
      .trim()
      .min(1, { message: 'Email is required' })
      .email({ message: 'Invalid email address' })
      .max(254),
    username: z
      .string()
      .trim()
      .min(1, { message: 'Username must be at least 1 character' })
      .max(50, { message: 'Username must be at most 50 characters' })
      .optional(),
    firstName: z
      .string({ message: 'First name is required' })
      .trim()
      .min(2, { message: 'First name must be at least 2 characters' })
      .max(100, { message: 'First name must be at most 100 characters' }),
    lastName: z
      .string({ message: 'Last name is required' })
      .trim()
      .min(2, { message: 'Last name must be at least 2 characters' })
      .max(100, { message: 'Last name must be at most 100 characters' }),
    // Optional: omitted → a random password is generated.
    password: managedPasswordSchema.optional(),
    phone: z.string().trim().max(20, { message: 'Phone must be at most 20 characters' }).optional(),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
    dateOfBirth: z.coerce.date().optional(),
    school: z.string().max(255, { message: 'School must be at most 255 characters' }).optional(),
    subjects: subjectsSchema.optional(),
    description: z
      .string()
      .max(5000, { message: 'Description must be at most 5000 characters' })
      .optional(),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

/** Update a tutor or student account — every field optional, no password here. */
export const updateManagedUserSchema = z
  .object({
    email: z.string().trim().email({ message: 'Invalid email address' }).max(254).optional(),
    username: z.string().trim().min(1).max(50).optional(),
    firstName: z.string().trim().min(2).max(100).optional(),
    lastName: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().max(20).nullable().optional(),
    gender: z.enum(['MALE', 'FEMALE', 'OTHER']).nullable().optional(),
    dateOfBirth: z.coerce.date().nullable().optional(),
    school: z.string().max(255).nullable().optional(),
    subjects: subjectsSchema.nullable().optional(),
    description: z.string().max(5000).nullable().optional(),
    avatar: z
      .string()
      .url({ message: 'Avatar must be a url ...' })
      .regex(/\.(jpe?g|png|webp|gif)(\?.*)?$/i, {
        message: 'Avatar must be an image (jpg, png, webp, gif)',
      })
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

/**
 * Update a STUDENT account — superset of `updateManagedUserSchema` covering the
 * remaining `users` columns relevant to a student profile (address, parent/tutor
 * links, student code). Kept separate from the tutor update schema so widening it
 * never leaks student-only fields onto `/admin/updateTutor/:id`.
 */
export const updateManagedStudentSchema = updateManagedUserSchema.extend({
  userCode: userCodeSchema.optional(),
  address: z.string().nullable().optional(),
  district: z.string().max(30).nullable().optional(),
  province: z.string().max(30).nullable().optional(),
  parentId: z.string().uuid({ message: 'parentId must be uuid' }).nullable().optional(),
  tutorId: z.string().uuid({ message: 'tutorId must be uuid' }).nullable().optional(),
});

/** Paginated list query for `/admin/listTutors` and `/admin/listStudents`. */
export const listManagedUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().min(1).max(100).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

/** `PUT /admin/tutors/:id/password` — admin đặt mật khẩu mới cho gia sư. */
export const setManagedPasswordSchema = z
  .object({
    password: managedPasswordSchema,
  })
  .strict();
export type SetManagedPasswordDto = z.infer<typeof setManagedPasswordSchema>;
