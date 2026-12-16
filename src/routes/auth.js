import { Router } from 'express';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import Doctor from '../models/Doctor.js';
import { verifyIdToken, classifyVerifyError } from '../config/firebase.js';
import { asyncHandler, HttpError } from '../utils/helpers.js';
import { protect, validate, findOrCreateFirebaseUser } from '../middleware/index.js';
import { loginSchema, registerSchema, patientProfileSchema } from '../validators.js';

const router = Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, message: { message: 'Too many attempts. Try again in 15 minutes' } });

const cookieOpts = () => {
  const rawSameSite = (process.env.COOKIE_SAMESITE || 'lax').trim().toLowerCase();
  const sameSite = ['lax', 'strict', 'none'].includes(rawSameSite) ? rawSameSite : 'lax';
  return {
    httpOnly: true,
    secure: sameSite === 'none' || process.env.NODE_ENV === 'production',
    sameSite,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  };
};

const safeUser = (user) => ({ id: user._id, name: user.name, email: user.email, role: user.role, status: user.status || 'approved', phone: user.phone || '', age: user.age ?? '', gender: user.gender || '', address: user.address || '' });

const issueSession = (res, user) => {
  const token = jwt.sign(
    { id: user._id, role: user.role, status: user.status || 'approved' },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
  res.cookie('token', token, cookieOpts());
  return { user: safeUser(user) };
};

router.post('/register', limiter, validate(registerSchema), asyncHandler(async (req, res) => {
  const { name, email, password, role } = req.valid.body;
  const exists = await User.findOne({ email });
  if (exists) throw new HttpError(409, 'An account with this email already exists');
  const status = role === 'doctor' ? 'pending' : 'approved';
  const user = await User.create({ name, email, password, role, status });
  res.status(201).json(issueSession(res, user));
}));

router.post('/login', limiter, validate(loginSchema), asyncHandler(async (req, res) => {
  const { email, password } = req.valid.body;
  const user = await User.findOne({ email }).select('+password');
  if (!user || !user.password || !(await user.matches(password))) throw new HttpError(401, 'Incorrect email or password');
  if (user.role === 'doctor' && user.status === 'rejected') throw new HttpError(403, 'Your doctor account was not approved. Please contact the admin.');
  res.json(issueSession(res, user));
}));

router.post('/firebase', limiter, asyncHandler(async (req, res) => {
  const { idToken, role } = req.body || {};
  if (!idToken || typeof idToken !== 'string') throw new HttpError(400, 'idToken is required');
  const requestedRole = role === 'doctor' ? 'doctor' : 'patient';
  let decoded;
  try {
    decoded = await verifyIdToken(idToken);
  } catch (err) {
    const info = classifyVerifyError(err);
    console.error('Firebase ID token verification failed:', err?.code || err?.name || 'unknown', '-', err?.message || err);
    const error = new HttpError(info.status, info.message);
    error.appCode = info.code;
    throw error;
  }
  const user = await findOrCreateFirebaseUser(decoded, requestedRole);
  if (user.role === 'doctor' && user.status === 'rejected') throw new HttpError(403, 'Your doctor account was not approved. Please contact the admin.');
  res.json(issueSession(res, user));
}));

router.post('/logout', (req, res) => {
  res.clearCookie('token', { ...cookieOpts(), maxAge: undefined });
  res.json({ message: 'Signed out' });
});

router.get('/me', protect, (req, res) => {
  res.json({ user: safeUser(req.user) });
});

router.patch('/me', protect, validate(patientProfileSchema), asyncHandler(async (req, res) => {
  const allowed = (({ name, phone, age, gender, address }) => ({ name, phone, age, gender, address }))(req.valid.body);
  Object.keys(allowed).forEach((k) => allowed[k] === undefined && delete allowed[k]);
  const user = await User.findByIdAndUpdate(req.user._id, allowed, { new: true, runValidators: true });
  res.json({ user: safeUser(user) });
}));

router.get('/admin/doctors', protect, asyncHandler(async (req, res) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'Admin access required');
  const doctors = await User.find({ role: 'doctor' }).select('name email role status createdAt').sort({ createdAt: -1 }).lean();
  res.json({ data: doctors.map((d) => ({ ...d, id: d._id })) });
}));

router.patch('/admin/doctors/:id', protect, asyncHandler(async (req, res) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'Admin access required');
  const { status } = req.body || {};
  if (!['pending', 'approved', 'rejected'].includes(status)) throw new HttpError(400, 'Invalid status');
  const doctor = await User.findOneAndUpdate({ _id: req.params.id, role: 'doctor' }, { status }, { new: true }).select('name email role status createdAt');
  if (!doctor) throw new HttpError(404, 'Doctor not found');
  if (status === 'approved') {
    const existing = await Doctor.findOne({ $or: [{ user: doctor._id }, { email: doctor.email }] });
    if (!existing) {
      await Doctor.create({
        user: doctor._id,
        name: doctor.name,
        email: doctor.email,
        specialization: 'General Physician',
        hospital: 'Not specified',
        phone: 'Not provided',
      });
    } else if (!existing.user) {
      existing.user = doctor._id;
      await existing.save();
    }
  }
  res.json({ data: { id: doctor._id, name: doctor.name, email: doctor.email, role: doctor.role, status: doctor.status } });
}));

export default router;
