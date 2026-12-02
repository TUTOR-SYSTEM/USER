import { z } from 'zod';
import {
  createManagedUserSchema,
  createParentSchema,
  updateManagedUserSchema,
  updateManagedStudentSchema,
  listManagedUsersQuerySchema,
} from './admin.schema';

export type CreateManagedUserDto = z.infer<typeof createManagedUserSchema>;
export type CreateParentDto = z.infer<typeof createParentSchema>;
export type UpdateManagedUserDto = z.infer<typeof updateManagedUserSchema>;
export type UpdateManagedStudentDto = z.infer<typeof updateManagedStudentSchema>;
export type ListManagedUsersQueryDto = z.infer<typeof listManagedUsersQuerySchema>;
