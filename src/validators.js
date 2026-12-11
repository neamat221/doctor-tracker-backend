import { z } from 'zod';
import { listQuery } from './utils/helpers.js';

export { listQuery };

const phone = z.string().trim().regex(/^[+()\d\s-]{7,20}$/, 'Enter a valid phone number');

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  role: z.enum(['patient', 'doctor'], { errorMap: () => ({ message: 'Choose Patient or Doctor' }) }),
});

export const doctorSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  specialization: z.string().trim().min(2, 'Specialization is required').max(100),
  hospital: z.string().trim().min(2, 'Hospital is required').max(150),
  phone,
  email: z.string().trim().email('Enter a valid email'),
});

const recordSchema = z.object({
  diagnosis: z.string().trim().min(2, 'Diagnosis is required').max(200),
  prescription: z.string().trim().max(2000).optional(),
  notes: z.string().trim().max(2000).optional(),
  visitAt: z.coerce.date().optional(),
});

export const patientSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  age: z.coerce.number().int().min(0, 'Age must be 0 or more').max(130, 'Age looks too high'),
  gender: z.enum(['male', 'female', 'other']),
  condition: z.string().trim().min(2, 'Condition is required').max(100),
  phone: z.union([phone, z.literal('')]).optional(),
  notes: z.string().trim().max(1000).optional(),
  admittedAt: z.coerce.date().optional(),
  appointmentStatus: z.enum(['pending', 'approved']).optional(),
  record: recordSchema.optional(),
});

export const patientUpdateSchema = patientSchema.partial().refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' });

export const recordOnlySchema = recordSchema;

export const doctorListQuery = listQuery.extend({
  specialization: z.string().optional(),
  hospital: z.string().optional(),
});

export const patientListQuery = listQuery.extend({
  condition: z.string().optional(),
  doctor: z.string().optional(),
  gender: z.enum(['male', 'female', 'other']).optional(),
  appointmentStatus: z.enum(['pending', 'approved', 'rejected']).optional(),
});

export const patientProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  phone: z.union([phone, z.literal('')]).optional(),
  age: z.coerce.number().int().min(0).max(130).optional(),
  gender: z.enum(['male', 'female', 'other', '']).optional(),
  address: z.string().trim().max(200).optional(),
});

export const appointmentRequestSchema = z.object({
  doctorId: z.string().min(1, 'Select a doctor'),
  condition: z.string().trim().min(2).max(100).optional(),
  notes: z.string().trim().max(1000).optional(),
});
