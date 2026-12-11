import { Router } from 'express';
import Patient from '../models/Patient.js';
import Doctor from '../models/Doctor.js';
import Appointment from '../models/Appointment.js';
import { asyncHandler, HttpError, escapeRegex, dateRange, paginate, pageMeta } from '../utils/helpers.js';
import { validate, validId, restrictTo, requireDoctorProfile } from '../middleware/index.js';
import { patientSchema, patientUpdateSchema, patientListQuery, recordOnlySchema, appointmentRequestSchema } from '../validators.js';

const router = Router();
const SORTS = { newest: { admittedAt: -1 }, oldest: { admittedAt: 1 }, name: { name: 1 } };

const doctorFilter = async (req) => {
  const doc = await Doctor.findOne({ user: req.user._id }).select('_id').lean();
  if (!doc) throw new HttpError(403, 'Please complete your doctor profile first');
  return { doctor: doc._id, doctorDoc: doc };
};

router.get('/meta', asyncHandler(async (req, res) => {
  const filter = req.user.role === 'doctor' ? { doctor: (await doctorFilter(req)).doctor } : {};
  res.json({ conditions: (await Patient.distinct('condition', filter)).sort() });
}));

router.get('/', validate(patientListQuery, 'query'), asyncHandler(async (req, res) => {
  const { page, limit, search, condition, doctor, gender, appointmentStatus, from, to, sort } = req.valid.query;
  const filter = {};
  if (req.user.role === 'doctor') filter.doctor = (await doctorFilter(req)).doctor;
  else if (doctor) filter.doctor = doctor;
  if (search) {
    const r = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: r }, { condition: r }, { phone: r }];
  }
  if (condition) filter.condition = condition;
  if (gender) filter.gender = gender;
  if (appointmentStatus) filter.appointmentStatus = appointmentStatus;
  const range = dateRange(from, to);
  if (range) filter.admittedAt = range;

  const [items, total] = await Promise.all([
    Patient.find(filter).populate('doctor', 'name specialization').sort(SORTS[sort]).skip(paginate(page, limit).skip).limit(limit).lean(),
    Patient.countDocuments(filter),
  ]);
  res.json({ data: items, meta: pageMeta(total, page, limit) });
}));


const withAppointmentStatus = (item) => ({ ...item, appointmentStatus: item.status });

router.get('/my/appointments', restrictTo('patient'), asyncHandler(async (req, res) => {
  const populate = 'name specialization hospital phone email';
  let items = await Appointment.find({ patient: req.user._id }).sort({ createdAt: -1 }).populate('doctor', populate).lean();
  if (!items.length) {
    const legacy = await Patient.find({ bookedBy: req.user._id }).sort({ createdAt: -1 }).populate('doctor', populate).lean();
    items = legacy.map((p) => ({ ...p, status: p.appointmentStatus || 'pending' }));
  }
  res.json({ data: items.map(withAppointmentStatus) });
}));

router.get('/my/appointment', restrictTo('patient'), asyncHandler(async (req, res) => {
  let item = await Appointment.findOne({ patient: req.user._id }).sort({ createdAt: -1 }).populate('doctor', 'name specialization hospital phone email').lean();
  if (!item) {
    const legacy = await Patient.findOne({ bookedBy: req.user._id }).sort({ createdAt: -1 }).populate('doctor', 'name specialization hospital phone email').lean();
    if (legacy) item = { ...legacy, status: legacy.appointmentStatus || 'pending' };
  }
  res.json({ data: item ? withAppointmentStatus(item) : null });
}));

router.post('/my/appointment', restrictTo('patient'), validate(appointmentRequestSchema), asyncHandler(async (req, res) => {
  const { doctorId, condition, notes } = req.valid.body;
  const doctor = await Doctor.findById(doctorId).lean();
  if (!doctor) throw new HttpError(404, 'Doctor not found');
  const existing = await Appointment.findOne({
    patient: req.user._id,
    doctor: doctor._id,
    status: { $in: ['pending', 'approved'] },
  });
  if (existing) throw new HttpError(409, 'You already have an active appointment request with this doctor');
  const user = req.user;
  const appointment = await Appointment.create({
    patient: user._id,
    doctor: doctor._id,
    patientName: user.name,
    patientEmail: user.email,
    patientPhone: user.phone || '',
    age: user.age,
    gender: user.gender || '',
    condition: condition || 'General consultation',
    notes: notes || '',
    status: 'pending',
  });

  await Patient.create({
    name: user.name,
    age: user.age ?? 0,
    gender: ['male','female','other'].includes(user.gender) ? user.gender : 'other',
    condition: condition || 'General consultation',
    phone: user.phone || '',
    notes: notes || '',
    doctor: doctor._id,
    bookedBy: user._id,
    appointmentStatus: 'pending',
  });

  const populated = await Appointment.findById(appointment._id).populate('doctor', 'name specialization hospital phone email').lean();
  res.status(201).json({ data: { ...populated, appointmentStatus: populated.status } });
}));

router.post('/', restrictTo('doctor'), requireDoctorProfile, validate(patientSchema), asyncHandler(async (req, res) => {
  const { record, ...rest } = req.valid.body;
  const patient = await Patient.create({
    ...rest,
    appointmentStatus: rest.appointmentStatus || 'approved',
    doctor: req.doctor._id,
    records: record ? [record] : [],
  });
  res.status(201).json({ data: patient });
}));

router.get('/:id', validId('id'), asyncHandler(async (req, res) => {
  const filter = { _id: req.params.id };
  if (req.user.role === 'doctor') filter.doctor = (await doctorFilter(req)).doctor;
  const patient = await Patient.findOne(filter).populate('doctor', 'name specialization').lean();
  if (!patient) throw new HttpError(404, 'Patient not found');
  res.json({ data: patient });
}));

router.put('/:id', validId('id'), validate(patientUpdateSchema), asyncHandler(async (req, res) => {
  const filter = { _id: req.params.id };
  if (req.user.role === 'doctor') {
    filter.doctor = (await doctorFilter(req)).doctor;
  } else if (req.user.role !== 'admin') {
    throw new HttpError(403, 'Not allowed');
  }
  const { record, ...rest } = req.valid.body;
  const update = { $set: rest };
  if (record) update.$push = { records: { $each: [record], $position: 0 } };
  const patient = await Patient.findOneAndUpdate(filter, update, { new: true, runValidators: true });
  if (!patient) throw new HttpError(404, 'Patient not found');
  res.json({ data: patient });
}));

router.patch('/:id/status', restrictTo('doctor'), validId('id'), asyncHandler(async (req, res) => {
  const { appointmentStatus } = req.body || {};
  if (!['pending', 'approved', 'rejected'].includes(appointmentStatus)) throw new HttpError(400, 'Invalid status');
  const filter = { _id: req.params.id, doctor: (await doctorFilter(req)).doctor };
  const patient = await Patient.findOneAndUpdate(filter, { appointmentStatus }, { new: true });
  if (!patient) throw new HttpError(404, 'Patient not found');
  if (patient.bookedBy) {
    await Appointment.findOneAndUpdate({ patient: patient.bookedBy, doctor: patient.doctor }, { status: appointmentStatus }, { sort: { createdAt: -1 } });
  }
  res.json({ data: patient });
}));


router.post('/:id/records', restrictTo('doctor'), validId('id'), requireDoctorProfile, validate(recordOnlySchema), asyncHandler(async (req, res) => {
  const patient = await Patient.findOneAndUpdate(
    { _id: req.params.id, doctor: req.doctor._id },
    { $push: { records: { $each: [req.valid.body], $position: 0 } } },
    { new: true, runValidators: true }
  );
  if (!patient) throw new HttpError(404, 'Patient not found');
  res.status(201).json({ data: patient });
}));

router.delete('/:id', restrictTo('admin'), validId('id'), asyncHandler(async (req, res) => {
  const patient = await Patient.findByIdAndDelete(req.params.id);
  if (!patient) throw new HttpError(404, 'Patient not found');
  res.json({ message: 'Patient deleted' });
}));

export default router;
